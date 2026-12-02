import nodemailer from 'nodemailer';
import { recordOpsLog } from './opsService.ts';

const RESEND_API_ENDPOINT = 'https://api.resend.com/emails';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Throttle & group admin alerts to prevent inbox flooding:
// At most 1 email per error type every 30 minutes, with duplicate occurrence counts summarized.
interface AlertThrottleBucket {
  lastSentAt: number;
  suppressedCount: number;
  firstSuppressedAt?: number;
}
const alertThrottleBuckets = new Map<string, AlertThrottleBucket>();
const ALERT_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const RESEND_DOMAIN_UNVERIFIED_COOLDOWN_MS = 5 * 60 * 1000;
let lastResendDomainUnverifiedAt = 0;

function isResendTestSender(fromAddress: string): boolean {
  return /@resend\.dev\b/i.test(fromAddress);
}

function isUnverifiedDomainResendError(statusCode: number, bodyText: string): boolean {
  if (statusCode !== 403 && statusCode !== 422 && statusCode !== 400) return false;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes('domain is not verified') ||
    lower.includes('not verified') ||
    lower.includes('verify a domain') ||
    lower.includes('only send testing emails to your own email') ||
    lower.includes('resend.dev')
  );
}

function getResendConfig() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromAddress = (process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || '').trim();
  const explicitlyUnverified =
    (process.env.RESEND_DOMAIN_VERIFIED || '').trim().toLowerCase() === 'false';
  const recentlyRejectedForDomain =
    lastResendDomainUnverifiedAt > 0 &&
    Date.now() - lastResendDomainUnverifiedAt < RESEND_DOMAIN_UNVERIFIED_COOLDOWN_MS;
  const isTestSenderOnly = Boolean(fromAddress && isResendTestSender(fromAddress));
  const credentialsPresent = Boolean(apiKey && fromAddress);
  const domainVerified = credentialsPresent && !explicitlyUnverified && !recentlyRejectedForDomain;

  return {
    apiKey,
    fromAddress,
    credentialsPresent,
    explicitlyUnverified,
    recentlyRejectedForDomain,
    isTestSenderOnly,
    domainVerified,
    ready: domainVerified,
  };
}

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const fromAddress = (process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || user).trim();
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    user,
    pass,
    fromAddress,
    secure,
    ready: Boolean(host && user && pass && fromAddress),
  };
}

export function getEmailServiceStatus() {
  const resend = getResendConfig();
  const smtp = getSmtpConfig();
  const adminAlertEmail = (process.env.ADMIN_ALERT_EMAIL || '').trim();

  const provider: 'Resend' | 'SMTP' | 'unconfigured' = resend.ready
    ? 'Resend'
    : smtp.ready
      ? 'SMTP'
      : 'unconfigured';

  const configured = provider !== 'unconfigured';
  const domainVerified = provider === 'SMTP' ? true : resend.domainVerified;

  let reason: string | undefined;
  if (!configured) {
    reason =
      resend.credentialsPresent && !resend.domainVerified
        ? 'Email delivery is not configured yet (sender domain is not verified in Resend).'
        : 'Email delivery is not configured yet.';
  } else if (provider === 'Resend' && resend.isTestSenderOnly) {
    reason =
      'Resend test sender (onboarding@resend.dev) can only send to the Resend account owner email, not to customers.';
  }

  return {
    configured,
    provider,
    domainVerified,
    isTestSenderOnly: provider === 'Resend' && resend.isTestSenderOnly,
    reason,
    hasAdminAlertEmail: Boolean(adminAlertEmail && EMAIL_REGEX.test(adminAlertEmail)),
  };
}

async function sendViaSmtp(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string; notConfigured?: boolean; domainNotVerified?: boolean }> {
  const smtp = getSmtpConfig();
  if (!smtp.ready) {
    return { sent: false, notConfigured: true, reason: 'Email delivery is not configured yet.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });

    await transporter.sendMail({
      from: smtp.fromAddress,
      to: params.to.trim(),
      subject: params.subject.slice(0, 160),
      html: params.html,
    });

    recordOpsLog({
      level: 'info',
      category: 'email',
      message: 'Transactional email delivered via SMTP',
      statusCode: 200,
    });
    return { sent: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'SMTP error';
    recordOpsLog({
      level: 'error',
      category: 'email',
      message: `SMTP delivery failed: ${msg.slice(0, 140)}`,
    });
    return { sent: false, reason: msg.slice(0, 180) };
  }
}

async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string; notConfigured?: boolean; domainNotVerified?: boolean }> {
  const recipient = params.to.trim();
  if (!EMAIL_REGEX.test(recipient)) {
    return { sent: false, reason: 'Invalid recipient email address' };
  }

  const resend = getResendConfig();
  const smtp = getSmtpConfig();

  if (resend.ready) {
    try {
      const response = await fetch(RESEND_API_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resend.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resend.fromAddress,
          to: [recipient],
          subject: params.subject.slice(0, 160),
          html: params.html,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const domainUnverified = isUnverifiedDomainResendError(response.status, errBody);

        if (domainUnverified) {
          lastResendDomainUnverifiedAt = Date.now();
          recordOpsLog({
            level: 'warn',
            category: 'email',
            message: 'Resend sender domain is not verified yet; email delivery disabled safely',
            statusCode: response.status,
          });
          if (smtp.ready) {
            return sendViaSmtp(params);
          }
          return {
            sent: false,
            notConfigured: true,
            domainNotVerified: true,
            reason: 'Email delivery is not configured yet (sender domain is not verified).',
          };
        }

        recordOpsLog({
          level: 'warn',
          category: 'email',
          message: `Resend returned status ${response.status}`,
          statusCode: response.status,
        });
        return {
          sent: false,
          reason: `Resend HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`,
        };
      }

      lastResendDomainUnverifiedAt = 0;
      recordOpsLog({
        level: 'info',
        category: 'email',
        message: 'Transactional email delivered via Resend',
        statusCode: 200,
      });
      return { sent: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      recordOpsLog({
        level: 'error',
        category: 'email',
        message: `Resend delivery failed: ${msg.slice(0, 120)}`,
      });
      if (smtp.ready) {
        return sendViaSmtp(params);
      }
      return { sent: false, reason: msg.slice(0, 180) };
    }
  }

  if (smtp.ready) {
    return sendViaSmtp(params);
  }

  return {
    sent: false,
    notConfigured: true,
    domainNotVerified: resend.credentialsPresent && !resend.domainVerified,
    reason: 'Email delivery is not configured yet.',
  };
}

export async function sendOrderConfirmationEmail(params: {
  toEmail?: string;
  customerName: string;
  orderId: string;
  merchantName: string;
  totalAed: number;
  pickupCode: string;
  paymentMethod: string;
}): Promise<{ sent: boolean; reason?: string; notConfigured?: boolean }> {
  try {
    if (!params.toEmail || !EMAIL_REGEX.test(params.toEmail.trim())) {
      return { sent: false, reason: 'No valid recipient email' };
    }

    const safeName = escapeHtml(params.customerName || 'عميل فلاستر');
    const safeOrderId = escapeHtml(params.orderId);
    const safeMerchant = escapeHtml(params.merchantName || 'مطعم شريك');
    const safePickupCode = escapeHtml(params.pickupCode);
    const safeTotal = escapeHtml(params.totalAed.toFixed(2));
    const safePayment = 'الدفع عند المطعم عند الاستلام (Pay at Restaurant)';

    const html = `
    <div dir="rtl" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: #DC2626; color: #ffffff; padding: 20px 24px;">
        <h1 style="margin: 0; font-size: 20px;">فلاستر • تأكيد الحجز</h1>
        <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Flaster UAE — Order Confirmation</p>
      </div>
      <div style="padding: 24px; color: #0f172a; line-height: 1.7; font-size: 14px;">
        <p style="margin-top: 0;">مرحباً <strong>${safeName}</strong>،</p>
        <p>تم تأكيد حجزك بنجاح من <strong>${safeMerchant}</strong>. يرجى إبراز رمز الاستلام التالي عند الوصول إلى الفرع:</p>
        <div style="background: #f8fafc; border: 2px dashed #dc2626; border-radius: 12px; padding: 16px; text-align: center; margin: 18px 0;">
          <div style="font-size: 12px; color: #64748b;">رمز الاستلام (Pickup Code)</div>
          <div style="font-size: 28px; font-weight: 800; letter-spacing: 4px; color: #0f172a; margin-top: 4px;">${safePickupCode}</div>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px;">
          <tr><td style="padding: 6px 0; color: #64748b;">رقم الطلب:</td><td style="padding: 6px 0; font-weight: 700; text-align: left;">${safeOrderId}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">الإجمالي:</td><td style="padding: 6px 0; font-weight: 700; text-align: left;">${safeTotal} د.إ</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">طريقة الدفع:</td><td style="padding: 6px 0; font-weight: 700; text-align: left;">${safePayment}</td></tr>
        </table>
      </div>
    </div>
  `;

    return await sendEmail({
      to: params.toEmail,
      subject: `تأكيد طلبك من فلاستر #${params.orderId}`,
      html,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unexpected email error';
    return { sent: false, reason: msg.slice(0, 160) };
  }
}

export interface AdminAlertMetadata {
  method?: string;
  route?: string;
  statusCode?: number;
  timestamp?: string;
}

export async function sendAdminAlertEmail(
  alertKey: string,
  subject: string,
  details: string,
  meta?: AdminAlertMetadata
): Promise<void> {
  try {
    const adminEmail = (process.env.ADMIN_ALERT_EMAIL || '').trim();
    if (!adminEmail || !EMAIL_REGEX.test(adminEmail)) return;

    const now = Date.now();
    const bucket = alertThrottleBuckets.get(alertKey);

    if (bucket && now - bucket.lastSentAt < ALERT_COOLDOWN_MS) {
      bucket.suppressedCount += 1;
      if (!bucket.firstSuppressedAt) {
        bucket.firstSuppressedAt = now;
      }
      alertThrottleBuckets.set(alertKey, bucket);
      return;
    }

    const totalCount = 1 + (bucket?.suppressedCount || 0);
    const previousWindowStart = bucket?.firstSuppressedAt
      ? new Date(bucket.firstSuppressedAt).toISOString()
      : null;

    alertThrottleBuckets.set(alertKey, {
      lastSentAt: now,
      suppressedCount: 0,
      firstSuppressedAt: undefined,
    });

    const timestampIso = meta?.timestamp || new Date(now).toISOString();
    const uaeTime = new Date(now).toLocaleString('en-GB', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    const routeDisplay = meta?.route
      ? `${meta.method ? `${meta.method} ` : ''}${meta.route}`
      : alertKey;
    const statusDisplay = typeof meta?.statusCode === 'number' ? String(meta.statusCode) : '500';
    const countSummary =
      totalCount > 1 && previousWindowStart
        ? `${totalCount} occurrences (including ${totalCount - 1} grouped since ${previousWindowStart})`
        : '1 occurrence';

    const safeSubject = escapeHtml(subject);
    const safeDetails = escapeHtml(details);
    const safeRoute = escapeHtml(routeDisplay);
    const safeStatus = escapeHtml(statusDisplay);
    const safeTime = escapeHtml(`${uaeTime} UAE (${timestampIso})`);
    const safeCount = escapeHtml(countSummary);

    await sendEmail({
      to: adminEmail,
      subject: `[Flaster Alert] HTTP ${statusDisplay} — ${routeDisplay}${totalCount > 1 ? ` (×${totalCount})` : ''}`,
      html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #fecaca; border-radius: 12px; background: #fff5f5; color: #0f172a;">
        <h2 style="margin-top: 0; color: #b91c1c; font-size: 18px;">Flaster Server Error Alert</h2>
        <p style="font-weight: 700; margin-bottom: 12px;">${safeSubject}</p>
        <table style="width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #fee2e2; border-radius: 8px; font-size: 13px; margin-bottom: 14px;">
          <tr>
            <td style="padding: 8px 12px; color: #64748b; border-bottom: 1px solid #f1f5f9; width: 130px;"><strong>Route</strong></td>
            <td style="padding: 8px 12px; font-family: monospace; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${safeRoute}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b; border-bottom: 1px solid #f1f5f9;"><strong>Status Code</strong></td>
            <td style="padding: 8px 12px; font-weight: 700; color: #b91c1c; border-bottom: 1px solid #f1f5f9;">HTTP ${safeStatus}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b; border-bottom: 1px solid #f1f5f9;"><strong>Time</strong></td>
            <td style="padding: 8px 12px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${safeTime}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748b;"><strong>Count</strong></td>
            <td style="padding: 8px 12px; font-weight: 700; color: #0f172a;">${safeCount}</td>
          </tr>
        </table>
        <p style="font-size: 13px; color: #334155; margin: 0 0 10px;">${safeDetails}</p>
        <p style="font-size: 11px; color: #64748b; margin: 0;">Duplicate alerts for this route are grouped and limited to at most 1 email every 30 minutes.</p>
      </div>
    `,
    });
  } catch {
    // Non-fatal alert email
  }
}

/**
 * Customer sign-up verification email: includes BOTH a 6-digit single-use code
 * and a one-click Magic Link, expiring in 10 minutes.
 */
export async function sendEmailVerificationMessage(params: {
  toEmail: string;
  code: string;
  magicLinkUrl: string;
}): Promise<{ sent: boolean; reason?: string; notConfigured?: boolean; domainNotVerified?: boolean }> {
  const safeCode = escapeHtml(params.code);
  const safeUrl = escapeHtml(params.magicLinkUrl);
  return sendEmail({
    to: params.toEmail,
    subject: `رمز التحقق من حسابك في فلاستر: ${params.code} | Flaster Verification Code`,
    html: `
      <div dir="rtl" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: #9E1B28; color: #ffffff; padding: 20px 24px;">
          <h1 style="margin: 0; font-size: 18px;">فلاستر • توثيق البريد الإلكتروني</h1>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Flaster UAE — Email Sign-Up Verification</p>
        </div>
        <div style="padding: 24px; color: #0f172a; line-height: 1.7; font-size: 14px;">
          <p style="margin-top: 0;">أدخل رمز التحقق التالي في تطبيق فلاستر، أو اضغط على زر التوثيق المباشر بالأسفل:</p>
          <div style="background: #f8fafc; border: 2px dashed #16a34a; border-radius: 12px; padding: 16px; text-align: center; margin: 18px 0;">
            <div style="font-size: 12px; color: #64748b; margin-bottom: 4px;">رمز التحقق (6 أرقام) / 6-Digit Code</div>
            <div style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #0f172a;">${safeCode}</div>
          </div>
          <div style="text-align: center; margin: 20px 0;">
            <a href="${safeUrl}" style="display: inline-block; background: #16a34a; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 10px; font-size: 14px;">
              توثيق الحساب بضغطة واحدة • Verify My Email
            </a>
          </div>
          <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">
            صالح لمدة 10 دقائق ويُستخدم لمرة واحدة فقط. إذا لم تطلب هذا الرمز، يمكنك تجاهل هذه الرسالة.<br/>
            Expires in 10 minutes. Single use only.
          </p>
        </div>
      </div>
    `,
  });
}

/**
 * Fallback restaurant new-order notification email (sent automatically when Web Push
 * is unavailable, has no subscribed devices, or fails). Never includes sensitive customer phone numbers.
 */
export async function sendMerchantNewOrderFallbackEmail(params: {
  toEmail: string;
  merchantName: string;
  orderCode: string;
  customerFirstName: string;
  dashboardUrl: string;
  isTest?: boolean;
}): Promise<{ sent: boolean; reason?: string; notConfigured?: boolean; domainNotVerified?: boolean }> {
  const safeMerchant = escapeHtml(params.merchantName || 'مطعم شريك');
  const safeOrderCode = escapeHtml(params.orderCode);
  const safeCustomer = escapeHtml(params.customerFirstName || 'عميل');
  const safeDashboard = escapeHtml(params.dashboardUrl);

  const subject = params.isTest
    ? `[اختبار] تنبيه طلبات فلاستر — ${params.merchantName}`
    : `طلب جديد #${params.orderCode} في فلاستر | New Order #${params.orderCode}`;

  return sendEmail({
    to: params.toEmail,
    subject,
    html: `
      <div dir="rtl" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: #DC2626; color: #ffffff; padding: 20px 24px;">
          <h1 style="margin: 0; font-size: 19px;">${params.isTest ? 'رسالة اختبار إشعارات الطلبات' : '🔔 وصل طلب جديد لمتجرك!'}</h1>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Flaster Partner Order Alert — ${safeMerchant}</p>
        </div>
        <div style="padding: 24px; color: #0f172a; line-height: 1.7; font-size: 14px;">
          <p style="margin-top: 0;">
            ${
              params.isTest
                ? `هذه رسالة تجريبية للتأكد من عمل بريد التنبيهات الاحتياطي لمطعم <strong>${safeMerchant}</strong>.`
                : `تم حجز طلب جديد رقم <strong>#${safeOrderCode}</strong> من العميل <strong>${safeCustomer}</strong>.`
            }
          </p>
          <p style="font-size: 13px; color: #475569;">
            يرجى فتح لوحة طلبات المطعم لقبول الطلب وتجهيزه فوراً:
          </p>
          <div style="text-align: center; margin: 20px 0;">
            <a href="${safeDashboard}" style="display: inline-block; background: #0f172a; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 10px; font-size: 14px;">
              فتح لوحة الطلبات الآن • Open Orders Dashboard
            </a>
          </div>
          <p style="font-size: 11px; color: #64748b; margin-bottom: 0;">
            تم إرسال هذا البريد كإشعار احتياطي لإشعارات المتصفح (Web Push). لتلقي تنبيهات فورية بصوت واهتزاز على هاتفك، فعّل إشعارات الطلبات من لوحة المطعم.
          </p>
        </div>
      </div>
    `,
  });
}

// Backward-compatible alias for any callers importing the previous function name
export async function sendEmailVerificationCodeEmail(params: {
  toEmail: string;
  code: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const baseUrl = (process.env.APP_URL || 'https://flaster.ae').replace(/\/+$/, '');
  return sendEmailVerificationMessage({
    toEmail: params.toEmail,
    code: params.code,
    magicLinkUrl: `${baseUrl}/`,
  });
}
