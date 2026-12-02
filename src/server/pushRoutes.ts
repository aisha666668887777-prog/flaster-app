import express from 'express';
import { requireAdminAuth, requireMerchantOrAdminAuth } from './adminAuth.ts';
import {
  getMerchantPushSummary,
  getMerchantsNotificationHealth,
  getOrderNotificationLogs,
  getWebPushConfigStatus,
  removeMerchantPushSubscription,
  saveMerchantPushSubscription,
  sendRestaurantNewOrderNotification,
} from './pushNotificationService.ts';
import {
  getAllMerchantPartners,
  getMerchantContactForAlert,
  updateMerchantNotificationEmail,
} from './financeService.ts';

const router = express.Router();

/**
 * 1. GET /api/push/vapid-public-key
 * Public non-secret endpoint returning the VAPID public key so the restaurant browser
 * can call `registration.pushManager.subscribe({ applicationServerKey })`.
 */
router.get('/vapid-public-key', (_req, res) => {
  const status = getWebPushConfigStatus();
  return res.status(200).json({
    success: true,
    ...status,
  });
});

/**
 * 2. GET /api/push/status/:merchantId (Owning Merchant or Admin)
 * Shows clearly whether push notifications are enabled, subscribed device count,
 * fallback notification email, and server readiness.
 */
router.get('/status/:merchantId', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const requestedMerchantId = req.params.merchantId;

    if (caller?.role === 'merchant') {
      if (!caller.merchantId || caller.merchantId !== requestedMerchantId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك عرض إعدادات إشعارات مطعم آخر',
        });
      }
    }

    const effectiveMerchantId =
      caller?.role === 'merchant' ? caller.merchantId! : requestedMerchantId;

    const [summary, contact] = await Promise.all([
      getMerchantPushSummary(effectiveMerchantId),
      getMerchantContactForAlert(effectiveMerchantId),
    ]);
    const config = getWebPushConfigStatus();

    return res.status(200).json({
      success: true,
      merchantId: effectiveMerchantId,
      configured: config.configured,
      publicKey: config.publicKey,
      missingVars: config.missingVars,
      enabled: summary.enabled,
      subscriptionCount: summary.subscriptionCount,
      endpoints: summary.endpoints,
      devices: summary.devices,
      notificationEmail: contact?.notificationEmail || '',
      emailFallbackConfigured: config.emailFallbackConfigured,
      emailProvider: config.emailProvider,
      recentLogs: getOrderNotificationLogs(effectiveMerchantId).slice(0, 10),
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load push status',
    });
  }
});

/**
 * 3. POST /api/push/subscribe (Owning Merchant or Admin)
 * Stores a browser PushSubscription in the database for the restaurant.
 */
router.post('/subscribe', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId, subscription, deviceLabel } = req.body || {};

    if (caller?.role === 'merchant') {
      if (!caller.merchantId || (bodyMerchantId && bodyMerchantId !== caller.merchantId)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تفعيل الإشعارات لمطعم آخر',
        });
      }
    }

    const effectiveMerchantId =
      caller?.role === 'merchant' ? caller.merchantId! : String(bodyMerchantId || '').trim();

    if (!effectiveMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const result = await saveMerchantPushSubscription({
      merchantId: effectiveMerchantId,
      subscription,
      deviceLabel: typeof deviceLabel === 'string' ? deviceLabel : undefined,
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json({
      success: true,
      merchantId: effectiveMerchantId,
      enabled: result.subscriptionCount > 0,
      subscriptionId: result.subscriptionId,
      subscriptionCount: result.subscriptionCount,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save push subscription',
    });
  }
});

/**
 * 4. POST /api/push/unsubscribe (Owning Merchant or Admin)
 * Removes a browser PushSubscription from the database.
 */
router.post('/unsubscribe', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId, endpoint } = req.body || {};

    if (caller?.role === 'merchant') {
      if (!caller.merchantId || (bodyMerchantId && bodyMerchantId !== caller.merchantId)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تعديل إشعارات مطعم آخر',
        });
      }
    }

    const effectiveMerchantId =
      caller?.role === 'merchant' ? caller.merchantId! : String(bodyMerchantId || '').trim();

    if (!effectiveMerchantId || typeof endpoint !== 'string' || !endpoint.trim()) {
      return res.status(400).json({ success: false, error: 'merchantId and endpoint are required' });
    }

    const result = await removeMerchantPushSubscription({
      merchantId: effectiveMerchantId,
      endpoint,
    });

    return res.status(200).json({
      success: true,
      merchantId: effectiveMerchantId,
      enabled: result.subscriptionCount > 0,
      subscriptionCount: result.subscriptionCount,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to remove push subscription',
    });
  }
});

/**
 * 5. POST /api/push/email-settings (Owning Merchant or Admin)
 * Saves the restaurant's fallback notification email address.
 */
router.post('/email-settings', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId, notificationEmail } = req.body || {};

    if (caller?.role === 'merchant') {
      if (!caller.merchantId || (bodyMerchantId && bodyMerchantId !== caller.merchantId)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك تعديل بريد الإشعارات لمطعم آخر',
        });
      }
    }

    const effectiveMerchantId =
      caller?.role === 'merchant' ? caller.merchantId! : String(bodyMerchantId || '').trim();

    if (!effectiveMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const result = await updateMerchantNotificationEmail({
      merchantId: effectiveMerchantId,
      notificationEmail: typeof notificationEmail === 'string' ? notificationEmail : '',
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json(result);
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to update notification email',
    });
  }
});

/**
 * 6. POST /api/push/test (Owning Merchant or Admin)
 * Sends a real test push notification (and tests fallback email if no push device exists).
 */
router.post('/test', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & { caller?: { role: string; merchantId?: string } }).caller;
    const { merchantId: bodyMerchantId } = req.body || {};

    if (caller?.role === 'merchant') {
      if (!caller.merchantId || (bodyMerchantId && bodyMerchantId !== caller.merchantId)) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: لا يمكنك إرسال إشعار تجريبي لمطعم آخر',
        });
      }
    }

    const effectiveMerchantId =
      caller?.role === 'merchant' ? caller.merchantId! : String(bodyMerchantId || '').trim();

    if (!effectiveMerchantId) {
      return res.status(400).json({ success: false, error: 'merchantId is required' });
    }

    const contact = await getMerchantContactForAlert(effectiveMerchantId);
    const result = await sendRestaurantNewOrderNotification({
      merchantId: effectiveMerchantId,
      merchantName: contact?.nameAr || contact?.name || effectiveMerchantId,
      notificationEmail: contact?.notificationEmail,
      orderId: `TEST-${Date.now()}`,
      orderCode: 'TEST-101',
      customerName: 'عميل تجريبي',
      isTest: true,
    });

    const delivered = result.pushSentCount > 0 || result.emailFallbackSent;
    return res.status(delivered ? 200 : 400).json({
      success: delivered,
      sentCount: result.pushSentCount,
      ...result,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to send test notification',
    });
  }
});

/**
 * 7. GET /api/push/logs (Admin only)
 * Returns Web Push + Email Fallback delivery logs and server readiness flags.
 */
router.get('/logs', requireAdminAuth, (_req, res) => {
  return res.status(200).json({
    success: true,
    config: getWebPushConfigStatus(),
    logs: getOrderNotificationLogs(),
  });
});

/**
 * 8. GET /api/push/merchant-health (Admin only)
 * Shows per-restaurant notification status so Admin can see which restaurants have notifications OFF.
 */
router.get('/merchant-health', requireAdminAuth, async (_req, res) => {
  try {
    const merchants = getAllMerchantPartners();
    const health = await getMerchantsNotificationHealth(merchants);
    return res.status(200).json({
      success: true,
      health,
      offCount: health.filter((h) => h.notificationsOff).length,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load merchant notification health',
    });
  }
});

export default router;
