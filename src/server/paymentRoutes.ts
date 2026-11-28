import express from 'express';
import {
  processPaymentIntent,
  getPaymentTransaction,
  getPaymentGatewayConfig,
  createHostedPaymentIntent,
  verifyHostedPaymentIntent,
  confirmSandboxPayment,
  handleZiinaWebhook,
  registerZiinaWebhook,
  handleStripeWebhook,
  createSubscriptionCheckoutIntent,
  verifyAndActivateSubscriptionIntent,
  verifySubscriptionReturnIntent,
  cancelMerchantRecurringSubscription,
} from './paymentService.ts';
import {
  activateMerchantSubscription,
  getAllMerchantPartners,
  getMerchantContactForAlert,
  getPlatformSettings,
  markMerchantSubscriptionExpired,
  setMerchantAutoRenew,
} from './financeService.ts';
import {
  isWhatsAppCloudConfigured,
  sendAdminTestWhatsAppMessage,
  sendMerchantSubscriptionExpiryWhatsAppAlert,
} from './whatsappService.ts';
import { getServerOrder } from './orderService.ts';
import { requireAdminAuth, requireMerchantOrAdminAuth } from './adminAuth.ts';
import type { RequestWithRawBody } from './app.ts';
import type { SubscriptionTierId } from '../config/platformConfig.ts';

const expiryAlertDedup = new Set<string>();

const router = express.Router();

/**
 * 1. GET /api/payments/gateway-status
 * Returns gateway readiness (Ziina UAE / Stripe UAE / Sandbox mode)
 */
router.get('/gateway-status', (_req, res) => {
  const config = getPaymentGatewayConfig();
  return res.json({ success: true, gateway: config });
});

/**
 * 2. POST /api/payments/create-intent
 * Creates a real Ziina v2 or Stripe Checkout payment intent (or sandbox intent when unconfigured).
 * Enforces integer UAE Fils and validates against order total when orderId is provided.
 */
router.post('/create-intent', async (req, res) => {
  try {
    const { amountFils, paymentMethod, message, originUrl, customerEmail, orderId } = req.body || {};

    if (typeof amountFils !== 'number' || !Number.isInteger(amountFils) || amountFils <= 0) {
      return res.status(400).json({
        success: false,
        error: 'المبلغ المطلوب بالدفع يجب أن يكون عدداً صحيحاً بالفلس (amountFils مطلوب).',
      });
    }

    let authoritativeAmountFils = amountFils;
    if (typeof orderId === 'string' && orderId.trim()) {
      const serverOrder = getServerOrder(orderId.trim());
      if (!serverOrder) {
        return res.status(404).json({
          success: false,
          error: 'الطلب المرتبط غير موجود على الخادم.',
        });
      }
      authoritativeAmountFils = serverOrder.totalFils;
    }

    const method = paymentMethod === 'credit_card' ? 'credit_card' : 'apple_pay';
    const requestOrigin =
      (typeof originUrl === 'string' && originUrl.startsWith('http') ? originUrl : '') ||
      (typeof req.headers.origin === 'string' && req.headers.origin.startsWith('http')
        ? req.headers.origin
        : '') ||
      process.env.APP_URL ||
      'https://flaster.ae';

    const result = await createHostedPaymentIntent({
      amountFils: authoritativeAmountFils,
      paymentMethod: method,
      message: typeof message === 'string' && message.trim() ? message : 'Flaster UAE Rescue Order',
      originUrl: requestOrigin,
      customerEmail: typeof customerEmail === 'string' ? customerEmail : undefined,
      orderId: typeof orderId === 'string' && orderId.trim() ? orderId.trim() : undefined,
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(502).json({ success: false, error: msg });
  }
});

/**
 * 3. GET /api/payments/verify-intent/:intentId
 * Verifies a hosted payment intent directly with Ziina / Stripe
 */
router.get('/verify-intent/:intentId', async (req, res) => {
  try {
    const { intentId } = req.params;
    if (!intentId || intentId.length > 160) {
      return res.status(400).json({ success: false, paid: false, error: 'Invalid intentId' });
    }
    const verification = await verifyHostedPaymentIntent(intentId);
    if (!verification.success) {
      return res.status(404).json(verification);
    }
    return res.status(200).json(verification);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, paid: false, error: msg });
  }
});

/**
 * 4. POST /api/payments/sandbox-confirm
 * Completes a sandbox test payment ONLY when no live gateway token is configured.
 */
router.post('/sandbox-confirm', (req, res) => {
  const { intentId, amountFils, paymentMethod, cardLast4 } = req.body || {};
  if (typeof amountFils !== 'number' || !Number.isInteger(amountFils) || amountFils < 200) {
    return res.status(400).json({
      success: false,
      error: 'amountFils must be a positive integer >= 200 fils',
    });
  }

  const result = confirmSandboxPayment({
    intentId: typeof intentId === 'string' ? intentId : undefined,
    amountFils,
    paymentMethod: paymentMethod === 'credit_card' ? 'credit_card' : 'apple_pay',
    cardLast4: typeof cardLast4 === 'string' ? cardLast4.slice(-4) : undefined,
  });

  if (!result.success) {
    return res.status(result.forbidden ? 403 : 400).json(result);
  }

  return res.status(200).json(result);
});

/**
 * 5. POST /api/payments/ziina-webhook
 * Receives payment_intent.status.updated events from Ziina.
 * Signature verification against raw request body is MANDATORY.
 */
router.post('/ziina-webhook', async (req, res) => {
  try {
    const signatureHeader = req.headers['x-hmac-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    const rawBody = (req as RequestWithRawBody).rawBody ?? JSON.stringify(req.body || {});
    const result = await handleZiinaWebhook(rawBody, signature, req.body || {});

    if (!result.valid) {
      return res
        .status(result.missingSecret ? 503 : 401)
        .json({ success: false, error: result.error || 'Invalid Ziina webhook HMAC signature' });
    }
    return res.status(200).json({ success: true, ...result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 5b. POST /api/payments/ziina-register-webhook (Admin Only)
 * Automatically registers https://flaster.ae/api/ziina/webhook with Ziina API v2
 */
router.post('/ziina-register-webhook', requireAdminAuth, async (req, res) => {
  try {
    const customBaseUrl =
      typeof req.body?.baseUrl === 'string' && req.body.baseUrl.startsWith('https://')
        ? req.body.baseUrl
        : undefined;
    const result = await registerZiinaWebhook(customBaseUrl);
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 6. POST /api/payments/stripe-webhook
 * Receives Stripe webhook events (checkout.session.completed, payment_intent.succeeded, etc.).
 * Stripe-Signature HMAC-SHA256 verification against rawBody is MANDATORY.
 */
router.post('/stripe-webhook', async (req, res) => {
  try {
    const signatureHeader = req.headers['stripe-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    const rawBody = (req as RequestWithRawBody).rawBody ?? JSON.stringify(req.body || {});
    const result = await handleStripeWebhook(rawBody, signature, req.body || {});

    if (!result.valid) {
      return res
        .status(result.missingSecret ? 503 : 401)
        .json({ success: false, error: result.error || 'Invalid Stripe webhook signature' });
    }
    return res.status(200).json({ success: true, ...result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 7. POST /api/payments/charge
 * Processes idempotent payment ledger entry for Apple Pay, Card, or Cash on Pickup.
 * Strictly validates integer Fils and authoritative order amount when order exists.
 */
router.post('/charge', async (req, res) => {
  try {
    const { idempotencyKey, orderId, amountFils, paymentMethod, customerInfo, merchantId } = req.body || {};

    if (
      !idempotencyKey ||
      !orderId ||
      typeof amountFils !== 'number' ||
      !Number.isInteger(amountFils) ||
      amountFils < 0 ||
      !paymentMethod
    ) {
      return res.status(400).json({
        success: false,
        error: 'بيانات الدفع غير مكتملة أو المبلغ غير صحيح (amountFils يجب أن يكون عدداً صحيحاً بالفلس)',
      });
    }

    const serverOrder = getServerOrder(String(orderId));
    const authoritativeFils = serverOrder ? serverOrder.totalFils : amountFils;

    const result = await processPaymentIntent({
      idempotencyKey: String(idempotencyKey),
      orderId: String(orderId),
      amountFils: authoritativeFils,
      currency: 'AED',
      paymentMethod:
        paymentMethod === 'pickup_cash' || paymentMethod === 'credit_card'
          ? paymentMethod
          : 'apple_pay',
      customerInfo: customerInfo || { name: 'عميل معتمد', phone: '+971 50 123 4567' },
      merchantId: serverOrder?.merchantId || merchantId,
    });

    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 8. GET /api/payments/verify/:transactionId (Merchant or Admin)
 * Verifies transaction integrity and enforces per-merchant isolation.
 */
router.get('/verify/:transactionId', requireMerchantOrAdminAuth, (req, res) => {
  const { transactionId } = req.params;
  const txn = getPaymentTransaction(transactionId);

  if (!txn) {
    return res.status(404).json({ success: false, error: 'المعاملة المالية غير موجودة' });
  }

  const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
  if (caller?.role === 'merchant') {
    const serverOrder = txn.orderId ? getServerOrder(txn.orderId) : undefined;
    if (!caller.merchantId || (serverOrder && serverOrder.merchantId !== caller.merchantId)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: لا يمكنك التحقق من معاملة مالية تخص مطعماً آخر',
      });
    }
  }

  return res.json({ success: true, transaction: txn });
});

/**
 * 9. POST /api/payments/subscription-checkout (Merchant or Admin)
 * Starts a verified in-app plan switch / upgrade (Normal / Pro / Max).
 * Authoritative price is ALWAYS resolved on the server from Firestore settings — never trusted from client!
 */
router.post('/subscription-checkout', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: 'admin' | 'merchant'; merchantId?: string; email?: string } }).caller;
    const { tier, merchantId: bodyMerchantId, autoRenew, originUrl } = req.body || {};

    if (tier !== 'normal' && tier !== 'pro' && tier !== 'max') {
      return res.status(400).json({
        success: false,
        error: 'يرجى اختيار باقة صالحة (Normal أو Pro أو Max).',
      });
    }

    const requestedMerchantId = typeof bodyMerchantId === 'string' ? bodyMerchantId.trim() : '';
    let resolvedMerchantId = requestedMerchantId;

    if (caller?.role === 'merchant') {
      if (!caller.merchantId) {
        return res.status(403).json({ success: false, error: 'حساب المتجر غير مرتبط بمتجر فعّال.' });
      }
      if (requestedMerchantId && requestedMerchantId !== caller.merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تغيير باقة متجر آخر.',
        });
      }
      resolvedMerchantId = caller.merchantId;
    }

    if (!resolvedMerchantId) {
      return res.status(400).json({
        success: false,
        error: 'يرجى تحديد المتجر المطلوب تغيير باقته.',
      });
    }

    const settings = getPlatformSettings();
    const planConfig = settings.subscriptionPlans?.[tier as SubscriptionTierId];
    if (!planConfig || typeof planConfig.priceAed !== 'number' || !Number.isFinite(planConfig.priceAed) || planConfig.priceAed < 0) {
      return res.status(400).json({
        success: false,
        error: 'سعر هذه الباقة غير محدد حالياً في إعدادات الإدارة. يرجى ضبط أسعار الباقات من لوحة الإدارة أولاً.',
      });
    }

    const cleanAutoRenew = typeof autoRenew === 'boolean' ? autoRenew : true;
    const amountAed = Number(planConfig.priceAed.toFixed(2));
    const amountFils = Math.round(amountAed * 100);

    // If Admin configured a 0 AED (free) tier, activate immediately on server
    if (amountFils === 0) {
      const activated = await activateMerchantSubscription({
        merchantId: resolvedMerchantId,
        tier,
        paymentId: `FREE-PLAN-${Date.now()}`,
        amountAed: 0,
        provider: 'admin',
        autoRenew: cleanAutoRenew,
      });
      if (!activated.success || !activated.merchant) {
        return res.status(500).json({ success: false, error: activated.error || 'تعذر تفعيل الباقة.' });
      }
      return res.status(200).json({
        success: true,
        autoActivated: true,
        amountAed: 0,
        tier,
        merchant: activated.merchant,
      });
    }

    const matchedPartner = getAllMerchantPartners().find((m) => m.id === resolvedMerchantId);
    const merchantName = matchedPartner?.name || matchedPartner?.nameAr || resolvedMerchantId;
    const requestOrigin =
      (typeof originUrl === 'string' && originUrl.startsWith('http') ? originUrl : '') ||
      (typeof req.headers.origin === 'string' && req.headers.origin.startsWith('http')
        ? req.headers.origin
        : '') ||
      process.env.APP_URL ||
      'https://flaster.ae';

    const checkout = await createSubscriptionCheckoutIntent({
      merchantId: resolvedMerchantId,
      merchantName,
      tier,
      amountFils,
      autoRenew: cleanAutoRenew,
      originUrl: requestOrigin,
      customerEmail: caller?.email,
    });

    if (!checkout.success) {
      return res.status(400).json(checkout);
    }

    return res.status(200).json({
      ...checkout,
      autoActivated: false,
      amountAed,
      amountFils,
      tier,
      merchantId: resolvedMerchantId,
      autoRenew: cleanAutoRenew,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(502).json({ success: false, error: msg });
  }
});

/**
 * 10. POST /api/payments/subscription-confirm (Merchant or Admin)
 * Verifies payment completion with Ziina/Stripe (or sandbox when unconfigured) and activates the tier.
 */
router.post('/subscription-confirm', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: 'admin' | 'merchant'; merchantId?: string } }).caller;
    const { intentId, merchantId: bodyMerchantId, tier } = req.body || {};

    if (typeof intentId !== 'string' || !intentId.trim()) {
      return res.status(400).json({ success: false, paid: false, error: 'intentId مطلوب للتحقق.' });
    }

    const resolvedMerchantId =
      caller?.role === 'merchant'
        ? caller.merchantId
        : typeof bodyMerchantId === 'string' && bodyMerchantId.trim()
          ? bodyMerchantId.trim()
          : undefined;

    const fallbackTier: SubscriptionTierId | undefined =
      tier === 'normal' || tier === 'pro' || tier === 'max' ? tier : undefined;

    const result = await verifyAndActivateSubscriptionIntent({
      intentId: intentId.trim(),
      merchantId: resolvedMerchantId,
      callerRole: caller?.role === 'merchant' ? 'merchant' : 'admin',
      fallbackTier,
    });

    if (!result.success) {
      return res.status(result.forbidden ? 403 : 400).json(result);
    }

    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, paid: false, error: msg });
  }
});

/**
 * 11. POST /api/payments/subscription-autorenew (Merchant or Admin)
 * Toggles monthly auto-renewal preference for a partner store.
 */
router.post('/subscription-autorenew', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: 'admin' | 'merchant'; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId, autoRenew } = req.body || {};

    if (typeof autoRenew !== 'boolean') {
      return res.status(400).json({ success: false, error: 'autoRenew must be a boolean' });
    }

    const requestedMerchantId = typeof bodyMerchantId === 'string' ? bodyMerchantId.trim() : '';
    let resolvedMerchantId = requestedMerchantId;

    if (caller?.role === 'merchant') {
      if (!caller.merchantId) {
        return res.status(403).json({ success: false, error: 'حساب المتجر غير مرتبط بمتجر فعّال.' });
      }
      if (requestedMerchantId && requestedMerchantId !== caller.merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تعديل إعدادات متجر آخر.',
        });
      }
      resolvedMerchantId = caller.merchantId;
    }

    if (!resolvedMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const updated = await setMerchantAutoRenew({
      merchantId: resolvedMerchantId,
      autoRenew,
    });

    if (!updated.success) {
      return res.status(400).json(updated);
    }

    return res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 12. GET /api/payments/subscription-return-verify/:intentId
 * Verifies a live Ziina/Stripe subscription checkout return using strictly server-bound intent metadata.
 */
router.get('/subscription-return-verify/:intentId', async (req, res) => {
  try {
    const { intentId } = req.params;
    if (!intentId || intentId.length > 160) {
      return res.status(400).json({ success: false, paid: false, error: 'Invalid intentId' });
    }
    const result = await verifySubscriptionReturnIntent(intentId);
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, paid: false, error: msg });
  }
});

/**
 * 13. POST /api/payments/subscription-cancel (Merchant or Admin)
 * Stops automatic monthly renewal for the authenticated store (and cancels Stripe recurring billing at period end).
 */
router.post('/subscription-cancel', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: 'admin' | 'merchant'; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId } = req.body || {};

    const requestedMerchantId = typeof bodyMerchantId === 'string' ? bodyMerchantId.trim() : '';
    let resolvedMerchantId = requestedMerchantId;

    if (caller?.role === 'merchant') {
      if (!caller.merchantId) {
        return res.status(403).json({ success: false, error: 'حساب المتجر غير مرتبط بمتجر فعّال.' });
      }
      if (requestedMerchantId && requestedMerchantId !== caller.merchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك إلغاء اشتراك متجر آخر.',
        });
      }
      resolvedMerchantId = caller.merchantId;
    }

    if (!resolvedMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const result = await cancelMerchantRecurringSubscription({ merchantId: resolvedMerchantId });
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.status(200).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 14. POST /api/payments/whatsapp-test (Admin Only)
 * Sends a real verification WhatsApp message via Meta Cloud API to test store auto-alerts.
 */
router.post('/whatsapp-test', requireAdminAuth, async (req, res) => {
  try {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    if (!phone || phone.length > 32) {
      return res.status(400).json({
        success: false,
        configured: isWhatsAppCloudConfigured(),
        error: 'يرجى إدخال رقم واتساب صحيح للتجربة (مثال: 0501234567 أو +971501234567).',
      });
    }
    const result = await sendAdminTestWhatsAppMessage(phone);
    if (!result.sent) {
      return res.status(result.configured ? 400 : 200).json({
        success: false,
        ...result,
        error: result.reason,
      });
    }
    return res.status(200).json({
      success: true,
      ...result,
      message: 'تم إرسال رسالة الواتساب التجريبية بنجاح! تأكدي من وصولها على الهاتف الآن.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 15. POST /api/payments/subscription-check-expiry (Merchant or Admin)
 * Checks if the store's 30-day monthly period has expired; marks status expired and sends a one-time WhatsApp reminder.
 */
router.post('/subscription-check-expiry', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: 'admin' | 'merchant'; merchantId?: string } }).caller;
    const requestedMerchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
    let resolvedMerchantId = requestedMerchantId;

    if (caller?.role === 'merchant') {
      if (!caller.merchantId) {
        return res.status(403).json({ success: false, error: 'Unauthorized merchant context' });
      }
      if (requestedMerchantId && requestedMerchantId !== caller.merchantId) {
        return res.status(403).json({ success: false, error: 'Forbidden' });
      }
      resolvedMerchantId = caller.merchantId;
    }

    if (!resolvedMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const partner = getAllMerchantPartners().find((m) => m.id === resolvedMerchantId);
    if (!partner || !partner.subscriptionTier || partner.subscriptionTier === 'custom' || !partner.subscriptionRenewsAt) {
      return res.status(200).json({ success: true, hasSubscription: false, expired: false, expiringSoon: false });
    }

    const expiresMs = Date.parse(partner.subscriptionRenewsAt);
    if (!Number.isFinite(expiresMs)) {
      return res.status(200).json({ success: true, hasSubscription: true, expired: false, expiringSoon: false });
    }

    const diffMs = expiresMs - Date.now();
    const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    const expired = diffMs <= 0;
    const expiringSoon = !expired && daysRemaining <= 3;

    let updatedMerchant = partner;
    if (expired && partner.subscriptionStatus !== 'expired') {
      const marked = await markMerchantSubscriptionExpired(resolvedMerchantId);
      if (marked) updatedMerchant = marked;
    }

    if (expired || expiringSoon) {
      const dedupKey = `${resolvedMerchantId}:${partner.subscriptionRenewsAt}:${expired ? 'expired' : 'soon'}`;
      if (!expiryAlertDedup.has(dedupKey)) {
        expiryAlertDedup.add(dedupKey);
        const contact = await getMerchantContactForAlert(resolvedMerchantId);
        if (contact?.phone) {
          void sendMerchantSubscriptionExpiryWhatsAppAlert({
            merchantPhone: contact.phone,
            merchantNameAr: contact.nameAr || partner.nameAr || partner.name,
            tierName: partner.subscriptionTier,
            expired,
            daysRemaining,
          });
        }
      }
    }

    return res.status(200).json({
      success: true,
      hasSubscription: true,
      expired,
      expiringSoon,
      daysRemaining,
      merchant: updatedMerchant,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * 16. POST /api/payments/subscription-send-expiry-alerts (Admin Only)
 * Scans all partner stores whose monthly subscription has expired or expires within 3 days and sends WhatsApp alerts.
 */
router.post('/subscription-send-expiry-alerts', requireAdminAuth, async (_req, res) => {
  try {
    const partners = getAllMerchantPartners();
    let checked = 0;
    let notified = 0;
    let expiredCount = 0;

    for (const partner of partners) {
      if (!partner.subscriptionTier || partner.subscriptionTier === 'custom' || !partner.subscriptionRenewsAt) {
        continue;
      }
      checked += 1;
      const expiresMs = Date.parse(partner.subscriptionRenewsAt);
      if (!Number.isFinite(expiresMs)) continue;

      const diffMs = expiresMs - Date.now();
      const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
      const expired = diffMs <= 0;
      const expiringSoon = !expired && daysRemaining <= 3;

      if (expired) {
        expiredCount += 1;
        await markMerchantSubscriptionExpired(partner.id);
      }

      if (expired || expiringSoon) {
        const contact = await getMerchantContactForAlert(partner.id);
        if (contact?.phone) {
          const result = await sendMerchantSubscriptionExpiryWhatsAppAlert({
            merchantPhone: contact.phone,
            merchantNameAr: contact.nameAr || partner.nameAr || partner.name,
            tierName: partner.subscriptionTier,
            expired,
            daysRemaining,
          });
          if (result.sent) notified += 1;
        }
      }
    }

    return res.status(200).json({
      success: true,
      configured: isWhatsAppCloudConfigured(),
      checked,
      expiredCount,
      notified,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

export default router;
