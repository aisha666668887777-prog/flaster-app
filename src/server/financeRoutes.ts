import express from 'express';
import {
  getPlatformFinancialSummary,
  getMerchantSettlementStatement,
  calculateOrderFinancials,
  updateMerchantCommissionRate,
  updateMerchantSubscriptionTier,
  updateMerchantOpenStatus,
  updateMerchantDeliverySettings,
  getCommissionAuditLogs,
  getPlatformSettings,
  updatePlatformSettings,
  getAllMerchantPartners,
  getMerchantPartnerById,
  migrateLegacyMerchantPrivateFieldsOnServer,
  getTransactionLedgerSynced,
  getMonthlyInvoicesSynced,
  upsertMonthlyInvoiceRecord,
} from './financeService.ts';
import { requireAdminAuth, requireMerchantOrAdminAuth } from './adminAuth.ts';

const router = express.Router();

/**
 * 1. GET /api/finance/summary (Admin only)
 */
router.get('/summary', requireAdminAuth, (_req, res) => {
  const summary = getPlatformFinancialSummary();
  return res.json({ success: true, summary });
});

/**
 * 2. GET /api/finance/settlements/me (Merchant or Admin)
 * Reads merchantId strictly from the verified portal token.
 */
router.get('/settlements/me', requireMerchantOrAdminAuth, (req, res) => {
  const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
  if (!caller?.merchantId) {
    return res.status(400).json({
      success: false,
      error: 'merchantId is required in session token',
    });
  }
  const statement = getMerchantSettlementStatement(caller.merchantId);
  return res.json({ success: true, statement });
});

/**
 * 2b. GET /api/finance/settlements/merchants/:merchantId (Merchant or Admin)
 * Strictly enforces that a merchant can ONLY view their own settlement statement (403 otherwise).
 */
router.get('/settlements/merchants/:merchantId', requireMerchantOrAdminAuth, (req, res) => {
  const { merchantId } = req.params;
  const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
  if (caller?.role === 'merchant') {
    if (!caller.merchantId || caller.merchantId !== merchantId) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: لا يمكنك الاطلاع على التقارير المالية لمطعم آخر',
      });
    }
  }
  const statement = getMerchantSettlementStatement(
    caller?.role === 'merchant' ? caller.merchantId! : merchantId
  );
  return res.json({ success: true, statement });
});

/**
 * 3. POST /api/finance/calculate-breakdown
 * For merchants, always reads merchantId from the verified token and rejects mismatched merchantId (403).
 */
router.post('/calculate-breakdown', requireMerchantOrAdminAuth, (req, res) => {
  const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
  const {
    orderId,
    merchantId: bodyMerchantId,
    subtotalFils,
    deliveryFeeFils,
    commissionRatePercent,
    paymentMethod,
  } = req.body || {};

  if (caller?.role === 'merchant') {
    if (!caller.merchantId || (bodyMerchantId && bodyMerchantId !== caller.merchantId)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: لا يمكن للمتجر إجراء حساب مالي لمطعم آخر',
      });
    }
  }

  const authoritativeMerchantId =
    caller?.role === 'merchant' ? caller.merchantId : bodyMerchantId;

  if (
    !orderId ||
    !authoritativeMerchantId ||
    typeof subtotalFils !== 'number' ||
    !Number.isInteger(subtotalFils) ||
    subtotalFils < 0
  ) {
    return res.status(400).json({
      success: false,
      error: 'بيانات الحساب غير مكتملة أو المبلغ بالفلس غير صحيح',
    });
  }

  const breakdown = calculateOrderFinancials({
    orderId,
    merchantId: authoritativeMerchantId,
    subtotalFils,
    deliveryFeeFils: typeof deliveryFeeFils === 'number' && Number.isInteger(deliveryFeeFils) ? deliveryFeeFils : 0,
    commissionRatePercent: caller?.role === 'merchant' ? undefined : commissionRatePercent,
    paymentMethod,
  });

  return res.json({ success: true, breakdown });
});

/**
 * 4. POST /api/finance/commissions/update (Admin only)
 * Validates 0–50% range (never negative) and logs who, when, oldValue, newValue.
 */
router.post('/commissions/update', requireAdminAuth, async (req, res) => {
  try {
    const { merchantId, newCommissionPercent, newRate, changedBy } = req.body || {};
    const caller = (req as express.Request & { caller?: { email?: string; uid?: string } }).caller;
    const rawRate = newCommissionPercent !== undefined ? newCommissionPercent : newRate;
    const result = await updateMerchantCommissionRate({
      merchantId,
      newCommissionPercent: Number(rawRate),
      changedBy: caller?.email || caller?.uid || String(changedBy || 'admin'),
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 5. GET /api/finance/commissions/logs (Admin only)
 */
router.get('/commissions/logs', requireAdminAuth, (_req, res) => {
  return res.json({
    success: true,
    logs: getCommissionAuditLogs(),
    merchants: getAllMerchantPartners(),
  });
});

/**
 * 6. GET /api/finance/settings (Public read-only non-secret platform info)
 */
router.get('/settings', (_req, res) => {
  return res.json({
    success: true,
    settings: getPlatformSettings(),
  });
});

/**
 * 7. POST /api/finance/settings (Admin only)
 */
router.post('/settings', requireAdminAuth, async (req, res) => {
  try {
    const {
      supportPhoneE164,
      defaultCommissionPercent,
      welcomeBonusPoints,
      pointsPerAed,
      businessName,
      businessNameEn,
      businessNameAr,
      subscriptionPlans,
      updatedBy,
    } = req.body || {};
    const caller = (req as express.Request & { caller?: { email?: string; uid?: string } }).caller;
    const result = await updatePlatformSettings(
      {
        supportPhoneE164,
        defaultCommissionPercent:
          defaultCommissionPercent !== undefined ? Number(defaultCommissionPercent) : undefined,
        ...(welcomeBonusPoints !== undefined ? { welcomeBonusPoints: Number(welcomeBonusPoints) } : {}),
        ...(pointsPerAed !== undefined ? { pointsPerAed: Number(pointsPerAed) } : {}),
        businessName,
        businessNameEn,
        businessNameAr,
        subscriptionPlans,
      },
      caller?.email || caller?.uid || updatedBy || 'admin'
    );

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 8. POST /api/finance/merchants/:merchantId/tier (Admin only)
 */
router.post('/merchants/:merchantId/tier', requireAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const { tier } = req.body || {};
    const caller = (req as express.Request & { caller?: { email?: string; uid?: string } }).caller;
    const result = await updateMerchantSubscriptionTier({
      merchantId,
      tier,
      changedBy: caller?.email || caller?.uid || 'admin',
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 9. POST /api/finance/merchants/:merchantId/open-status (Owning Merchant or Admin)
 */
router.post('/merchants/:merchantId/open-status', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const { isOpen } = req.body || {};
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    if (caller?.role === 'merchant') {
      if (!caller.merchantId || caller.merchantId !== merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تغيير حالة الفتح والإغلاق لمطعم آخر',
        });
      }
    }
    if (typeof isOpen !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: 'isOpen boolean is required',
      });
    }
    const result = await updateMerchantOpenStatus({
      merchantId: caller?.role === 'merchant' ? caller.merchantId! : merchantId,
      isOpen,
    });
    return res.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 10. POST /api/finance/merchants/:merchantId/delivery-settings (Owning Merchant or Admin)
 * Configures optional restaurant-own delivery (NO Jeebly, NO platform online payment).
 * Delivery is handled directly by the restaurant; customer pays restaurant on delivery.
 */
router.post('/merchants/:merchantId/delivery-settings', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    if (caller?.role === 'merchant') {
      if (!caller.merchantId || caller.merchantId !== merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تعديل إعدادات التوصيل لمطعم آخر',
        });
      }
    }
    const { offersDelivery, deliveryFeeFils, minDeliveryOrderFils, acceptsCardAtRestaurant } =
      req.body || {};
    const result = await updateMerchantDeliverySettings({
      merchantId: caller?.role === 'merchant' ? caller.merchantId! : merchantId,
      offersDelivery: Boolean(offersDelivery),
      deliveryFeeFils: typeof deliveryFeeFils === 'number' ? deliveryFeeFils : 0,
      minDeliveryOrderFils: typeof minDeliveryOrderFils === 'number' ? minDeliveryOrderFils : 0,
      acceptsCardAtRestaurant: acceptsCardAtRestaurant !== false,
    });
    return res.status(result.success ? 200 : 400).json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 10b. Legacy /delivery-status route (410 Gone — use /delivery-settings instead)
 */
router.post('/merchants/:merchantId/delivery-status', (_req, res) => {
  return res.status(410).json({
    success: false,
    enabled: false,
    error: 'Legacy Jeebly delivery toggle is removed. Use /delivery-settings for restaurant-own delivery.',
  });
});

/**
 * 11. GET /api/finance/merchants/:merchantId/private-profile (Owning Merchant or Admin ONLY)
 * Returns the merged public + private business/financial profile for a single restaurant.
 */
router.get('/merchants/:merchantId/private-profile', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    if (caller?.role === 'merchant') {
      if (!caller.merchantId || caller.merchantId !== merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك الوصول إلى البيانات الخاصة لمطعم آخر',
        });
      }
    }
    const effectiveId = caller?.role === 'merchant' ? caller.merchantId! : merchantId;
    const merchant = await getMerchantPartnerById(effectiveId);
    if (!merchant) {
      return res.status(404).json({ success: false, error: 'Merchant not found' });
    }
    return res.json({ success: true, merchant });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 12. POST /api/finance/admin/migrate-merchants-privacy (Admin only)
 * Copies any legacy private fields from /merchants into /merchants_private and strips them from /merchants.
 */
router.post('/admin/migrate-merchants-privacy', requireAdminAuth, async (_req, res) => {
  try {
    const report = await migrateLegacyMerchantPrivateFieldsOnServer();
    return res.json({ success: true, report });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 13. GET /api/finance/ledger (Admin or Owning Merchant)
 * Reads persisted transaction_ledger records from Firestore.
 */
router.get('/ledger', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const merchantFilter =
      caller?.role === 'merchant'
        ? caller.merchantId
        : typeof req.query.merchantId === 'string' && req.query.merchantId.trim()
          ? req.query.merchantId.trim()
          : undefined;
    const entries = await getTransactionLedgerSynced(merchantFilter);
    return res.json({ success: true, entries });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 14. GET /api/finance/monthly-invoices (Admin or Owning Merchant)
 */
router.get('/monthly-invoices', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const merchantFilter =
      caller?.role === 'merchant'
        ? caller.merchantId
        : typeof req.query.merchantId === 'string' && req.query.merchantId.trim()
          ? req.query.merchantId.trim()
          : undefined;
    const invoices = await getMonthlyInvoicesSynced(merchantFilter);
    return res.json({ success: true, invoices });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

/**
 * 15. POST /api/finance/monthly-invoices (Admin only)
 * Marks a restaurant's monthly commission invoice as pending / invoiced / paid with date & note.
 */
router.post('/monthly-invoices', requireAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { email?: string; uid?: string } }).caller;
    const body = req.body || {};
    const result = await upsertMonthlyInvoiceRecord({
      month: body.month,
      merchantId: body.merchantId,
      merchantName: body.merchantName,
      status: body.status,
      ordersCount: body.ordersCount,
      grossSalesFils: body.grossSalesFils,
      commissionRatePercent: body.commissionRatePercent,
      grossCommissionFils: body.grossCommissionFils,
      pointsDiscountFils: body.pointsDiscountFils,
      netAmountDueFils: body.netAmountDueFils,
      invoicedAt: body.invoicedAt,
      paidAt: body.paidAt,
      note: body.note,
      updatedBy: caller?.email || caller?.uid || 'admin',
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: errorMsg });
  }
});

export default router;

