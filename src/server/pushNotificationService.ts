/**
 * Restaurant Web Push (PWA) Notification Service + Email Fallback
 *
 * - 100% Free W3C Web Push (VAPID) — zero Meta/WhatsApp fees.
 * - Reads VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT from server process.env.
 * - Stores each restaurant's PushSubscription records in Firestore `merchant_push_subscriptions`
 *   (with in-memory cache so it stays fast and resilient).
 * - When a new order is created, sends push notifications with vibration/sound metadata to all
 *   subscribed devices for that restaurant.
 * - Automatically falls back to sending an email to the restaurant's `notificationEmail`
 *   if no push devices are subscribed, VAPID is not configured, or push delivery fails.
 * - Logs every notification attempt (sent / failed / skipped) for the Admin & Merchant dashboards.
 */

import crypto from 'crypto';
import * as webpush from 'web-push';
import { adminDb } from './adminAuth.ts';
import { getEmailServiceStatus, sendMerchantNewOrderFallbackEmail } from './emailService.ts';
import { recordOpsLog } from './opsService.ts';
import type { OrderNotificationLog } from '../types/index.ts';

export interface StoredPushSubscription {
  id: string;
  merchantId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
}

const MAX_LOGS = 200;
const subscriptionsByMerchant = new Map<string, Map<string, StoredPushSubscription>>();
const notificationLogs: OrderNotificationLog[] = [];

let vapidInitializedForKey = '';

function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:support@flaster.ae').trim();
  const configured = Boolean(publicKey.length >= 20 && privateKey.length >= 20);
  return { publicKey, privateKey, subject, configured };
}

function ensureVapidConfigured(): boolean {
  const cfg = getVapidConfig();
  if (!cfg.configured) return false;
  const sig = `${cfg.subject}|${cfg.publicKey}`;
  if (vapidInitializedForKey !== sig) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidInitializedForKey = sig;
  }
  return true;
}

export function getWebPushConfigStatus() {
  const cfg = getVapidConfig();
  const email = getEmailServiceStatus();
  return {
    configured: cfg.configured,
    publicKey: cfg.configured ? cfg.publicKey : '',
    missingVars: [
      ...(!cfg.publicKey ? ['VAPID_PUBLIC_KEY'] : []),
      ...(!cfg.privateKey ? ['VAPID_PRIVATE_KEY'] : []),
    ],
    emailFallbackConfigured: email.configured,
    emailProvider: email.provider,
  };
}

/**
 * Validates that a browser PushSubscription endpoint is a real public HTTPS push service URL
 * (blocks HTTP, loopback, and private network addresses).
 */
export function validatePushSubscriptionInput(raw: unknown): {
  valid: boolean;
  subscription?: { endpoint: string; keys: { p256dh: string; auth: string } };
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Missing push subscription object' };
  }
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  const keys = obj.keys && typeof obj.keys === 'object' ? (obj.keys as Record<string, unknown>) : null;
  const p256dh = keys && typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = keys && typeof keys.auth === 'string' ? keys.auth.trim() : '';

  if (!endpoint || endpoint.length > 2000) {
    return { valid: false, error: 'Invalid push subscription endpoint' };
  }

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return { valid: false, error: 'Malformed push endpoint URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Push endpoint must use HTTPS' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { valid: false, error: 'Push endpoint host is not allowed' };
  }

  if (p256dh.length < 16 || p256dh.length > 300 || auth.length < 8 || auth.length > 200) {
    return { valid: false, error: 'Invalid Web Push encryption keys (p256dh/auth)' };
  }

  return {
    valid: true,
    subscription: {
      endpoint,
      keys: { p256dh, auth },
    },
  };
}

function buildSubscriptionId(merchantId: string, endpoint: string): string {
  const hash = crypto.createHash('sha256').update(`${merchantId}:${endpoint}`).digest('hex').slice(0, 24);
  return `push_${merchantId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}_${hash}`;
}

function recordNotificationLog(entry: Omit<OrderNotificationLog, 'id' | 'createdAt'>): OrderNotificationLog {
  const log: OrderNotificationLog = {
    id: `NLOG-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  };
  notificationLogs.unshift(log);
  if (notificationLogs.length > MAX_LOGS) {
    notificationLogs.length = MAX_LOGS;
  }

  void adminDb
    .collection('order_notification_logs')
    .doc(log.id)
    .set(log)
    .catch(() => {
      // Non-fatal if Firestore Admin IAM is unavailable
    });

  return log;
}

export function getOrderNotificationLogs(merchantId?: string): OrderNotificationLog[] {
  if (merchantId) {
    return notificationLogs.filter((l) => l.merchantId === merchantId).slice(0, 40);
  }
  return notificationLogs.slice(0, 100);
}

// Best-effort hydration of existing subscriptions from Firestore on server boot
void (async () => {
  try {
    const snap = await adminDb.collection('merchant_push_subscriptions').get();
    snap.forEach((docSnap: any) => {
      const data = docSnap.data() as Partial<StoredPushSubscription>;
      if (data?.merchantId && data?.endpoint && data?.keys?.p256dh && data?.keys?.auth) {
        const subId = data.id || docSnap.id;
        let map = subscriptionsByMerchant.get(data.merchantId);
        if (!map) {
          map = new Map();
          subscriptionsByMerchant.set(data.merchantId, map);
        }
        map.set(subId, {
          id: subId,
          merchantId: data.merchantId,
          endpoint: data.endpoint,
          keys: {
            p256dh: data.keys.p256dh,
            auth: data.keys.auth,
          },
          deviceLabel: data.deviceLabel || 'Browser Device',
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      }
    });
  } catch {
    // Firestore Admin unavailable locally; memory cache remains active
  }
})();

async function loadMerchantSubscriptions(merchantId: string): Promise<StoredPushSubscription[]> {
  const memMap = subscriptionsByMerchant.get(merchantId);
  if (memMap && memMap.size > 0) {
    return Array.from(memMap.values());
  }

  try {
    const snap = await adminDb
      .collection('merchant_push_subscriptions')
      .where('merchantId', '==', merchantId)
      .get();
    const list: StoredPushSubscription[] = [];
    snap.forEach((docSnap: any) => {
      const data = docSnap.data() as Partial<StoredPushSubscription>;
      if (data?.endpoint && data?.keys?.p256dh && data?.keys?.auth) {
        const item: StoredPushSubscription = {
          id: data.id || docSnap.id,
          merchantId,
          endpoint: data.endpoint,
          keys: { p256dh: data.keys.p256dh, auth: data.keys.auth },
          deviceLabel: data.deviceLabel || 'Browser Device',
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
        list.push(item);
        let map = subscriptionsByMerchant.get(merchantId);
        if (!map) {
          map = new Map();
          subscriptionsByMerchant.set(merchantId, map);
        }
        map.set(item.id, item);
      }
    });
    return list;
  } catch {
    return [];
  }
}

async function syncMerchantPushCountToFirestore(merchantId: string, count: number): Promise<void> {
  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        pushEnabled: count > 0,
        pushSubscriptionCount: count,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal
  }
}

export async function saveMerchantPushSubscription(params: {
  merchantId: string;
  subscription: unknown;
  deviceLabel?: string;
}): Promise<{
  success: boolean;
  subscriptionId?: string;
  subscriptionCount: number;
  error?: string;
}> {
  const check = validatePushSubscriptionInput(params.subscription);
  if (!check.valid || !check.subscription) {
    return {
      success: false,
      subscriptionCount: (subscriptionsByMerchant.get(params.merchantId)?.size || 0),
      error: check.error || 'Invalid push subscription',
    };
  }

  const nowIso = new Date().toISOString();
  const subId = buildSubscriptionId(params.merchantId, check.subscription.endpoint);
  const record: StoredPushSubscription = {
    id: subId,
    merchantId: params.merchantId,
    endpoint: check.subscription.endpoint,
    keys: check.subscription.keys,
    deviceLabel: String(params.deviceLabel || 'Browser Device').trim().slice(0, 100),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let map = subscriptionsByMerchant.get(params.merchantId);
  if (!map) {
    map = new Map();
    subscriptionsByMerchant.set(params.merchantId, map);
  }
  map.set(subId, record);

  try {
    await adminDb.collection('merchant_push_subscriptions').doc(subId).set(record, { merge: true });
  } catch {
    // Kept in server memory even when Firestore Admin IAM is unavailable
  }

  await syncMerchantPushCountToFirestore(params.merchantId, map.size);

  return {
    success: true,
    subscriptionId: subId,
    subscriptionCount: map.size,
  };
}

export async function removeMerchantPushSubscription(params: {
  merchantId: string;
  endpoint: string;
}): Promise<{ success: boolean; subscriptionCount: number }> {
  const subId = buildSubscriptionId(params.merchantId, params.endpoint.trim());
  const map = subscriptionsByMerchant.get(params.merchantId);
  if (map) {
    map.delete(subId);
  }
  try {
    await adminDb.collection('merchant_push_subscriptions').doc(subId).delete();
  } catch {
    // Non-fatal
  }
  const remaining = map ? map.size : 0;
  await syncMerchantPushCountToFirestore(params.merchantId, remaining);
  return { success: true, subscriptionCount: remaining };
}

export async function getMerchantPushSummary(merchantId: string): Promise<{
  enabled: boolean;
  subscriptionCount: number;
  endpoints: string[];
  devices: Array<{ id: string; deviceLabel: string; updatedAt: string }>;
}> {
  const subs = await loadMerchantSubscriptions(merchantId);
  return {
    enabled: subs.length > 0,
    subscriptionCount: subs.length,
    endpoints: subs.map((s) => s.endpoint),
    devices: subs.map((s) => ({
      id: s.id,
      deviceLabel: s.deviceLabel,
      updatedAt: s.updatedAt,
    })),
  };
}

export async function getMerchantsNotificationHealth(
  merchants: Array<{ id: string; name?: string; nameAr?: string; notificationEmail?: string }>
): Promise<
  Array<{
    merchantId: string;
    merchantName: string;
    pushEnabled: boolean;
    pushCount: number;
    hasEmail: boolean;
    emailConfigured: boolean;
    notificationsOff: boolean;
    warning: string;
  }>
> {
  const pushCfg = getWebPushConfigStatus();
  return Promise.all(
    merchants.map(async (m) => {
      const subs = await loadMerchantSubscriptions(m.id);
      const pushCount = subs.length;
      const pushEnabled = pushCfg.configured && pushCount > 0;
      const hasEmail = Boolean((m.notificationEmail || '').trim());
      const emailReady = hasEmail && pushCfg.emailFallbackConfigured;
      const notificationsOff = !pushEnabled && !emailReady;
      const warning = !pushCfg.configured
        ? 'Server VAPID keys missing'
        : pushCount === 0 && !emailReady
          ? hasEmail
            ? 'No push device & server email not configured'
            : 'Notifications OFF: no push device & no fallback email'
          : pushCount === 0
            ? 'Web Push OFF (email fallback only)'
            : '';
      return {
        merchantId: m.id,
        merchantName: m.nameAr || m.name || m.id,
        pushEnabled,
        pushCount,
        hasEmail,
        emailConfigured: pushCfg.emailFallbackConfigured,
        notificationsOff,
        warning,
      };
    })
  );
}

function extractCustomerFirstName(fullName?: string): string {
  const clean = String(fullName || '').trim();
  if (!clean) return 'عميل';
  return clean.split(/\s+/)[0].slice(0, 40);
}

/**
 * Sends a server-side Web Push notification (with sound & vibration instructions)
 * to all subscribed devices for the restaurant. Automatically falls back to sending
 * an email to the restaurant if push is unavailable, not subscribed, or fails.
 */
export async function sendRestaurantNewOrderNotification(params: {
  merchantId: string;
  merchantName: string;
  notificationEmail?: string;
  orderId: string;
  orderCode: string;
  customerName?: string;
  isTest?: boolean;
}): Promise<{
  pushSentCount: number;
  pushFailedCount: number;
  emailFallbackSent: boolean;
  summary: string;
}> {
  const appBaseUrl = (process.env.APP_URL || 'https://flaster.ae').replace(/\/+$/, '');
  const dashboardUrl = `${appBaseUrl}/merchant-orders`;
  const customerFirstName = extractCustomerFirstName(params.customerName);

  const subscriptions = await loadMerchantSubscriptions(params.merchantId);
  const vapidReady = ensureVapidConfigured();

  let pushSentCount = 0;
  let pushFailedCount = 0;
  let lastPushError = '';

  if (!vapidReady) {
    lastPushError = 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not configured on server';
    recordNotificationLog({
      orderId: params.orderId,
      orderCode: params.orderCode,
      merchantId: params.merchantId,
      merchantName: params.merchantName,
      channel: 'web_push',
      status: 'skipped',
      reason: lastPushError,
    });
  } else if (subscriptions.length === 0) {
    lastPushError = 'No subscribed restaurant devices for Web Push';
    recordNotificationLog({
      orderId: params.orderId,
      orderCode: params.orderCode,
      merchantId: params.merchantId,
      merchantName: params.merchantName,
      channel: 'web_push',
      status: 'skipped',
      reason: lastPushError,
    });
  } else {
    const payload = JSON.stringify({
      title: params.isTest
        ? `🔔 اختبار إشعارات ${params.merchantName}`
        : `🔔 طلب جديد #${params.orderCode}`,
      body: params.isTest
        ? 'تم تفعيل إشعارات الطلبات الفورية بنجاح! ستصلك تنبيهات الطلبات هنا حتى عند إغلاق المتصفح.'
        : `طلب جديد من ${customerFirstName} — اضغط لفتح لوحة الطلبات وقبول الحجز الآن.`,
      orderId: params.orderId,
      orderCode: params.orderCode,
      merchantId: params.merchantId,
      url: '/merchant-orders',
      tag: params.isTest ? `flaster-test-${Date.now()}` : `flaster-order-${params.orderCode}`,
      vibrate: [300, 120, 300, 120, 450],
      requireInteraction: true,
      silent: false,
      timestamp: Date.now(),
    });

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            payload,
            {
              TTL: 60 * 15, // 15 minutes
              urgency: 'high',
            }
          );
          pushSentCount += 1;
        } catch (err: unknown) {
          pushFailedCount += 1;
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : undefined;
          const msg = err instanceof Error ? err.message : 'Push delivery failed';
          lastPushError = statusCode ? `HTTP ${statusCode}: ${msg}` : msg;

          // Clean up expired or revoked browser subscriptions automatically
          if (statusCode === 404 || statusCode === 410) {
            await removeMerchantPushSubscription({
              merchantId: params.merchantId,
              endpoint: sub.endpoint,
            });
          }
        }
      })
    );

    if (pushSentCount > 0) {
      recordNotificationLog({
        orderId: params.orderId,
        orderCode: params.orderCode,
        merchantId: params.merchantId,
        merchantName: params.merchantName,
        channel: 'web_push',
        status: 'sent',
        reason: `Delivered to ${pushSentCount} device(s)${pushFailedCount > 0 ? ` (${pushFailedCount} expired/failed)` : ''}`,
      });
      recordOpsLog({
        level: 'info',
        category: 'order',
        message: `Web Push sent to ${params.merchantId} (${pushSentCount} device(s))`,
      });
    } else {
      recordNotificationLog({
        orderId: params.orderId,
        orderCode: params.orderCode,
        merchantId: params.merchantId,
        merchantName: params.merchantName,
        channel: 'web_push',
        status: 'failed',
        reason: lastPushError.slice(0, 240),
      });
    }
  }

  // Automatic Email Fallback whenever Web Push did not reach any device
  let emailFallbackSent = false;
  if (pushSentCount === 0) {
    const recipient = (params.notificationEmail || '').trim();
    if (!recipient) {
      // Log as FAILED (not skipped) so Admin dashboard accurately reflects that ZERO notifications reached this restaurant
      recordNotificationLog({
        orderId: params.orderId,
        orderCode: params.orderCode,
        merchantId: params.merchantId,
        merchantName: params.merchantName,
        channel: 'email_fallback',
        status: 'failed',
        reason: `No notification reached restaurant: ${lastPushError} & no restaurant notification email configured.`,
      });
    } else {
      const emailRes = await sendMerchantNewOrderFallbackEmail({
        toEmail: recipient,
        merchantName: params.merchantName,
        orderCode: params.orderCode,
        customerFirstName,
        dashboardUrl,
        isTest: params.isTest,
      });
      emailFallbackSent = emailRes.sent;
      recordNotificationLog({
        orderId: params.orderId,
        orderCode: params.orderCode,
        merchantId: params.merchantId,
        merchantName: params.merchantName,
        channel: 'email_fallback',
        recipient,
        status: emailRes.sent ? 'sent' : 'failed',
        reason: emailRes.sent
          ? 'Sent as fallback (no active Web Push delivery)'
          : `No notification reached restaurant (${lastPushError}; email fallback failed: ${emailRes.reason})`,
      });
    }
  }

  const summary =
    pushSentCount > 0
      ? `Web Push delivered to ${pushSentCount} device(s).`
      : emailFallbackSent
        ? `Web Push unavailable (${lastPushError}); fallback email sent to restaurant.`
        : `Web Push not delivered (${lastPushError}) and fallback email not sent.`;

  return {
    pushSentCount,
    pushFailedCount,
    emailFallbackSent,
    summary,
  };
}
