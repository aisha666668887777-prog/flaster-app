import express from 'express';
import {
  createJeeblyDeliveryTask,
  getJeeblyTracking,
  updateJeeblyWebhookStatus,
} from './jeeblyService.ts';
import type { JeeblyDeliveryStatus } from './jeeblyService.ts';
import {
  adminDb,
  requireMerchantOrAdminAuth,
  resolveCallerIdentity,
  timingSafeStringEqual,
  type ResolvedCaller,
} from './adminAuth.ts';
import { getServerOrder } from './orderService.ts';

const router = express.Router();

// Delivery is disabled: all orders are collected and paid directly at the restaurant
router.use((_req, res) => {
  return res.status(410).json({
    success: false,
    enabled: false,
    deliveryEnabled: false,
    error: 'Delivery is not enabled. All orders are collected and paid directly at the restaurant.',
  });
});

function isAdminRole(role: ResolvedCaller['role']): boolean {
  return role === 'super_admin' || role === 'ops_admin' || role === 'founder_admin';
}

async function resolveOrderOwnership(orderId: string): Promise<{
  merchantId?: string;
  customerId?: string;
  customerEmail?: string;
} | null> {
  const cached = getServerOrder(orderId);
  if (cached) {
    return {
      merchantId: cached.merchantId,
      customerId: cached.customerId,
      customerEmail: (cached as { customerEmail?: string }).customerEmail,
    };
  }
  try {
    if (adminDb && typeof adminDb.collection === 'function') {
      const snap = await adminDb.collection('orders').doc(orderId).get();
      if (snap.exists) {
        const data = (snap.data() || {}) as Record<string, unknown>;
        return {
          merchantId: typeof data.merchantId === 'string' ? data.merchantId : undefined,
          customerId: typeof data.customerId === 'string' ? data.customerId : undefined,
          customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
        };
      }
    }
  } catch {
    // Firestore Admin unavailable; fall back to tracking record metadata
  }
  return null;
}

/**
 * 1. POST /api/delivery/dispatch
 * Protected: Admin or the owning Merchant ONLY.
 * Logs a Direct Restaurant Self-Delivery task (0 AED platform delivery fee)
 */
router.post('/dispatch', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: ResolvedCaller }).caller;
    if (!caller || !caller.authenticated) {
      return res.status(401).json({ success: false, error: 'Unauthorized: Login required' });
    }

    const {
      orderId,
      merchantId,
      merchantName,
      merchantPhone,
      pickupNeighborhood = 'الشريشة - رأس الخيمة',
      customerId,
      customerEmail,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryNeighborhood = 'الشريشة / رأس الخيمة',
      itemsCount = 1,
      declaredValueFils = 2800,
    } = req.body || {};

    if (!orderId || !merchantId || !customerName || !customerPhone || !deliveryAddress) {
      return res.status(400).json({
        success: false,
        error: 'بيانات طلب التوصيل غير مكتملة (orderId, merchantId, customerName, deliveryAddress مطلوبة)',
      });
    }

    const cleanOrderId = String(orderId).trim();
    const cleanMerchantId = String(merchantId).trim();
    const orderOwnership = await resolveOrderOwnership(cleanOrderId);

    if (caller.role === 'merchant') {
      if (!caller.merchantId || caller.merchantId !== cleanMerchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: You can only dispatch deliveries for your own store.',
        });
      }
      if (orderOwnership?.merchantId && orderOwnership.merchantId !== caller.merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: This order belongs to a different restaurant.',
        });
      }
    }

    const taskResult = await createJeeblyDeliveryTask({
      orderId: cleanOrderId,
      merchantId: cleanMerchantId,
      merchantName: merchantName || 'متجر معتمد - رأس الخيمة',
      merchantPhone: merchantPhone || '+971 7 233 4455',
      pickupAddress: {
        street: 'شارع الحصن',
        neighborhood: pickupNeighborhood,
        emirate: 'Ras Al Khaimah',
      },
      customerId: orderOwnership?.customerId || (typeof customerId === 'string' ? customerId.trim() : undefined),
      customerEmail:
        orderOwnership?.customerEmail ||
        (typeof customerEmail === 'string' ? customerEmail.trim().toLowerCase() : undefined),
      customerName,
      customerPhone,
      deliveryAddress: {
        addressText: deliveryAddress,
        neighborhood: deliveryNeighborhood,
        emirate: 'Ras Al Khaimah',
      },
      packageDetails: {
        itemsCount: typeof itemsCount === 'number' && Number.isInteger(itemsCount) && itemsCount > 0 ? itemsCount : 1,
        isPerishableFood: true,
        requiresThermalBag: true,
        declaredValueFils: typeof declaredValueFils === 'number' && Number.isInteger(declaredValueFils) ? declaredValueFils : 0,
      },
      deliveryFeeFils: 0,
    });

    return res.status(201).json(taskResult);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 2. GET /api/delivery/tracking/:orderId
 * Protected: Order's Customer, Owning Merchant, or Admin ONLY.
 */
router.get('/tracking/:orderId', async (req, res) => {
  const caller = await resolveCallerIdentity(req);
  if (!caller.authenticated) {
    return res.status(caller.tokenStatusCode || 401).json({
      success: false,
      error: caller.tokenError || 'Unauthorized: Login required to view delivery tracking.',
    });
  }

  const { orderId } = req.params;
  const tracking = getJeeblyTracking(orderId);
  const orderOwnership = await resolveOrderOwnership(orderId);

  if (!tracking) {
    return res.status(404).json({
      success: false,
      error: 'لا توجد شحنة توصيل مسجلة لهذا الطلب حالياً',
    });
  }

  const ownerMerchantId = orderOwnership?.merchantId || tracking.merchantId;
  const ownerCustomerId = orderOwnership?.customerId || tracking.customerId;
  const ownerCustomerEmail = (orderOwnership?.customerEmail || tracking.customerEmail || '').toLowerCase();

  let authorized = false;
  if (isAdminRole(caller.role)) {
    authorized = true;
  } else if (caller.role === 'merchant') {
    authorized = Boolean(caller.merchantId && ownerMerchantId && caller.merchantId === ownerMerchantId);
  } else {
    const callerUid = (caller.uid || '').trim();
    const callerEmail = (caller.email || '').trim().toLowerCase();
    authorized = Boolean(
      (callerUid && ownerCustomerId && callerUid === ownerCustomerId) ||
        (callerEmail && ownerCustomerEmail && callerEmail === ownerCustomerEmail) ||
        (callerEmail && ownerCustomerId && callerEmail === ownerCustomerId.toLowerCase())
    );
  }

  if (!authorized) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: You do not have permission to view tracking for this order.',
    });
  }

  return res.json({ success: true, tracking });
});

/**
 * 3. POST /api/delivery/jeebly/webhook
 * Mandatory JEEBLY_WEBHOOK_SECRET check (fail-closed if unset) with timingSafeStringEqual
 */
router.post('/jeebly/webhook', (req, res) => {
  try {
    const { orderId, status, driver, token } = req.body || {};

    const expectedToken = (process.env.JEEBLY_WEBHOOK_SECRET || '').trim();
    if (!expectedToken) {
      return res.status(503).json({
        success: false,
        error: 'JEEBLY_WEBHOOK_SECRET is not configured on server',
      });
    }

    const headerToken = req.headers['x-webhook-secret'];
    const providedToken =
      typeof token === 'string'
        ? token
        : Array.isArray(headerToken)
          ? headerToken[0]
          : headerToken || '';

    if (!providedToken || !timingSafeStringEqual(providedToken, expectedToken)) {
      return res.status(401).json({ success: false, error: 'غير مصرح بالوصول إلى Webhook' });
    }

    if (!orderId || !status) {
      return res.status(400).json({ success: false, error: 'orderId و status مطلوبة' });
    }

    const updated = updateJeeblyWebhookStatus(orderId, status as JeeblyDeliveryStatus, driver);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'الطلب غير موجود في نظام التوصيل' });
    }

    return res.json({
      success: true,
      message: `تم تحديث حالة توصيل الطلب بنجاح إلى: ${status}`,
      tracking: updated,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

export default router;
