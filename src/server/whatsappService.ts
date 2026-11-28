/**
 * Flaster UAE • Automatic WhatsApp Order Alert Service for Partner Stores
 * Sends instant WhatsApp order notifications via Meta WhatsApp Cloud API
 * whenever a new customer order is placed — ensuring stores receive immediate
 * alerts on their phones even when the website browser tab is closed.
 */

import { recordOpsLog } from './opsService.ts';

const APP_URL = process.env.APP_URL || 'https://flaster.ae';

export interface MerchantWhatsAppOrderAlertParams {
  merchantPhone: string;
  merchantNameAr: string;
  orderId: string;
  orderCode: string;
  pickupCode?: string;
  itemTitleAr: string;
  quantity: number;
  totalAed: number;
  paymentMethod: string;
  customerName?: string;
  customerPhone?: string;
  pickupWindow?: string;
}

/**
 * Normalizes a UAE / international phone string into pure international digits
 * suitable for Meta WhatsApp Cloud API (e.g. "050 123 4567" -> "971501234567").
 */
export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) return `971${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('5')) return `971${digits}`;
  return digits;
}

export function isWhatsAppCloudConfigured(): boolean {
  const token = (process.env.META_WHATSAPP_TOKEN || process.env.WHATSAPP_API_TOKEN || '').trim();
  const phoneId = (process.env.META_WHATSAPP_PHONE_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  return Boolean(token && phoneId);
}

/**
 * Sends an automatic WhatsApp alert message to the partner store's registered WhatsApp number.
 * Never throws so order creation is never blocked if WhatsApp credentials are not yet configured.
 */
export async function sendMerchantOrderWhatsAppAlert(
  params: MerchantWhatsAppOrderAlertParams
): Promise<{ sent: boolean; reason?: string }> {
  const toDigits = normalizeWhatsAppDigits(params.merchantPhone);
  if (!toDigits || toDigits.length < 9) {
    recordOpsLog({
      level: 'warn',
      category: 'order',
      message: `Skipped merchant WhatsApp alert for order ${params.orderCode}: missing/invalid store phone`,
      statusCode: 200,
    });
    return { sent: false, reason: 'missing_merchant_phone' };
  }

  const whatsappToken = (process.env.META_WHATSAPP_TOKEN || process.env.WHATSAPP_API_TOKEN || '').trim();
  const whatsappPhoneId = (process.env.META_WHATSAPP_PHONE_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();

  if (!whatsappToken || !whatsappPhoneId) {
    recordOpsLog({
      level: 'info',
      category: 'order',
      message: `Merchant WhatsApp alert queued/logged (Meta credentials not configured) for order ${params.orderCode} -> ${toDigits}`,
      statusCode: 200,
    });
    return { sent: false, reason: 'meta_whatsapp_not_configured' };
  }

  const paymentLabelAr =
    params.paymentMethod === 'pickup_cash'
      ? 'نقداً عند الاستلام (كاش)'
      : 'مدفوع إلكترونياً عبر المنصة';

  const messageBody =
    `🚨 *طلب جديد من منصة فلاستر (Flaster)*\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🏪 *المتجر:* ${params.merchantNameAr}\n` +
    `🔖 *رقم الطلب:* ${params.orderCode}\n` +
    (params.pickupCode ? `🔐 *كود الاستلام:* ${params.pickupCode}\n` : '') +
    `📦 *المنتج / العرض:* ${params.itemTitleAr} (×${params.quantity})\n` +
    `💰 *الإجمالي:* ${Number(params.totalAed || 0).toFixed(2)} د.إ\n` +
    `💳 *الدفع:* ${paymentLabelAr}\n` +
    (params.pickupWindow ? `⏰ *موعد الاستلام:* ${params.pickupWindow}\n` : '') +
    `👤 *الزبون:* ${params.customerName || 'عميل فلاستر'}\n` +
    (params.customerPhone ? `📞 *رقم الزبون:* ${params.customerPhone}\n` : '') +
    `━━━━━━━━━━━━━━━━━━\n` +
    `يرجى تجهيز الطلب وتسليمه عند إبراز كود الاستلام.\n` +
    `🔗 بوابة الشركاء: ${APP_URL}`;

  try {
    const response = await fetch(`https://graph.facebook.com/v19.0/${whatsappPhoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: messageBody,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      recordOpsLog({
        level: 'warn',
        category: 'order',
        message: `Meta WhatsApp alert failed (${response.status}) for order ${params.orderCode}: ${errText.slice(0, 160)}`,
        statusCode: response.status,
      });
      return { sent: false, reason: `http_${response.status}` };
    }

    recordOpsLog({
      level: 'info',
      category: 'order',
      message: `Automatic WhatsApp order alert sent to partner (${toDigits}) for order ${params.orderCode}`,
      statusCode: 200,
    });
    return { sent: true };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    recordOpsLog({
      level: 'warn',
      category: 'order',
      message: `WhatsApp alert network error for order ${params.orderCode}: ${errMsg.slice(0, 160)}`,
      statusCode: 500,
    });
    return { sent: false, reason: 'network_error' };
  }
}

export interface MerchantSubscriptionExpiryAlertParams {
  merchantPhone: string;
  merchantNameAr: string;
  tierName: string;
  expired: boolean;
  daysRemaining?: number;
}

/**
 * Sends an automatic WhatsApp reminder to a partner store when their 30-day
 * subscription ends (or is about to end), prompting them to renew via Ziina.
 */
export async function sendMerchantSubscriptionExpiryWhatsAppAlert(
  params: MerchantSubscriptionExpiryAlertParams
): Promise<{ sent: boolean; reason?: string }> {
  const toDigits = normalizeWhatsAppDigits(params.merchantPhone);
  if (!toDigits || toDigits.length < 9) {
    return { sent: false, reason: 'missing_merchant_phone' };
  }

  const whatsappToken = (process.env.META_WHATSAPP_TOKEN || process.env.WHATSAPP_API_TOKEN || '').trim();
  const whatsappPhoneId = (process.env.META_WHATSAPP_PHONE_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();

  if (!whatsappToken || !whatsappPhoneId) {
    return { sent: false, reason: 'meta_whatsapp_not_configured' };
  }

  const tierLabel = params.tierName.toUpperCase();
  const messageBody = params.expired
    ? `⏰ *تنبيه انتهاء اشتراكك الشهري — منصة فلاستر (Flaster)*\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `مرحباً *${params.merchantNameAr}*،\n` +
      `انتهت الفترة الشهرية لاشتراكك في باقة *${tierLabel}*.\n\n` +
      `اشترك معنا مرة ثانية الآن بضغطة زر عبر *زينا (Ziina)* من بوابة الشركاء لتستمر مزايا متجرك ونسبة العمولة المخفضة.\n` +
      `🔗 بوابة الشركاء: ${APP_URL}`
    : `🔔 *تذكير بقرب انتهاء اشتراكك الشهري — منصة فلاستر (Flaster)*\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `مرحباً *${params.merchantNameAr}*،\n` +
      `متبقي *${Math.max(1, params.daysRemaining || 1)} أيام* على انتهاء اشتراكك في باقة *${tierLabel}*.\n\n` +
      `يمكنك التجديد أو التبديل إلى أي باقة (Normal / Pro / Max) عبر *زينا (Ziina)* من بوابة الشركاء.\n` +
      `🔗 بوابة الشركاء: ${APP_URL}`;

  try {
    const response = await fetch(`https://graph.facebook.com/v19.0/${whatsappPhoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: { preview_url: false, body: messageBody },
      }),
    });

    if (!response.ok) {
      return { sent: false, reason: `http_${response.status}` };
    }

    recordOpsLog({
      level: 'info',
      category: 'order',
      message: `Sent subscription ${params.expired ? 'expired' : 'reminder'} WhatsApp alert to ${toDigits} (${tierLabel})`,
      statusCode: 200,
    });
    return { sent: true };
  } catch {
    return { sent: false, reason: 'network_error' };
  }
}

/**
 * Admin-only connection test: sends a real WhatsApp verification message via Meta Cloud API.
 */
export async function sendAdminTestWhatsAppMessage(
  rawPhone: string
): Promise<{ sent: boolean; configured: boolean; reason?: string; toDigits?: string }> {
  const configured = isWhatsAppCloudConfigured();
  const toDigits = normalizeWhatsAppDigits(rawPhone);
  if (!toDigits || toDigits.length < 9) {
    return { sent: false, configured, reason: 'رقم الهاتف غير صالح. أدخلي الرقم بصيغة 9715XXXXXXXX أو 05XXXXXXXX.' };
  }
  if (!configured) {
    return {
      sent: false,
      configured: false,
      toDigits,
      reason: 'مفاتيح META_WHATSAPP_TOKEN و META_WHATSAPP_PHONE_ID غير مضافة بعد في Render Environment.',
    };
  }

  const whatsappToken = (process.env.META_WHATSAPP_TOKEN || process.env.WHATSAPP_API_TOKEN || '').trim();
  const whatsappPhoneId = (process.env.META_WHATSAPP_PHONE_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();

  try {
    const response = await fetch(`https://graph.facebook.com/v19.0/${whatsappPhoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: {
          preview_url: false,
          body:
            `✅ *تم ربط إشعارات الواتساب التلقائية لمنصة فلاستر (Flaster) بنجاح!*\n` +
            `ستصل للمتاجر رسائل الطلبات الجديدة وتنبيهات انتهاء الاشتراك الشهري تلقائياً فور حدوثها.\n` +
            `🔗 ${APP_URL}`,
        },
      }),
    });

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        sent: false,
        configured: true,
        toDigits,
        reason: errData.error?.message || `Meta Graph API returned HTTP ${response.status}`,
      };
    }

    return { sent: true, configured: true, toDigits };
  } catch (err: unknown) {
    return {
      sent: false,
      configured: true,
      toDigits,
      reason: err instanceof Error ? err.message : 'Network error connecting to Meta Graph API',
    };
  }
}
