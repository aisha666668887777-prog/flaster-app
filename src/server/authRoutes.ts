import express from 'express';
import crypto from 'crypto';
import {
  verifyAuthToken,
  assignSuperAdminClaim,
  issuePortalSessionToken,
  timingSafeStringEqual,
  requireAdminAuth,
  createMerchantAccount,
  resetMerchantSecret,
  setMerchantAccountDisabled,
  deleteMerchantAccount,
  listMerchantAccountsPublic,
  authenticateMerchantLogin,
} from './adminAuth.ts';
import { registerMerchantPartner, removeMerchantPartner } from './financeService.ts';
import { getOpsDashboardData } from './opsService.ts';
import { getEmailServiceStatus } from './emailService.ts';
import {
  confirmEmailVerification,
  startEmailVerification,
} from './emailVerificationService.ts';
import { getWebPushConfigStatus } from './pushNotificationService.ts';

const router = express.Router();

// Server-side brute-force rate-limit & lockout tracker (Admin PIN)
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const pinAttemptsByIp = new Map<string, { failedCount: number; lockedUntil: number }>();

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

export function resetAuthRateLimitsForTest(): void {
  pinAttemptsByIp.clear();
}

/**
 * Verify Admin Portal PIN strictly server-side with lockout.
 * Unified Merchant PIN has been REMOVED: merchants must authenticate via /api/auth/merchant-login
 * with their dedicated per-restaurant username and 8-digit secret code.
 */
router.post('/verify-portal-pin', (req, res) => {
  const { pin, portalType } = req.body || {};

  if (portalType === 'merchant') {
    return res.status(403).json({
      success: false,
      error:
        'تم إلغاء الرمز الموحد للمطاعم. يرجى تسجيل الدخول باستخدام اسم المستخدم والرمز السري الخاص بمطعمك.',
    });
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const attemptRecord = pinAttemptsByIp.get(ip);

  if (attemptRecord && attemptRecord.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((attemptRecord.lockedUntil - now) / 1000);
    return res.status(429).json({
      success: false,
      locked: true,
      retryAfterSeconds,
      error: `تم تجاوز عدد محاولات الدخول. يرجى الانتظار ${Math.ceil(retryAfterSeconds / 60)} دقيقة.`,
    });
  }

  const expectedPin = (process.env.PORTAL_ACCESS_PIN || '').trim();
  if (!expectedPin) {
    return res.status(503).json({
      success: false,
      notConfigured: true,
      error:
        'رمز دخول الأدمن الاحتياطي غير مضبوط في متغيرات البيئة (PORTAL_ACCESS_PIN). يرجى تسجيل الدخول عبر حساب Google للمشرف.',
    });
  }

  const provided = typeof pin === 'string' ? pin.trim() : '';

  if (!provided || provided.length > 64) {
    return res.status(400).json({ success: false, error: 'PIN is required' });
  }

  const valid = timingSafeStringEqual(provided, expectedPin);

  if (!valid) {
    const prevCount =
      attemptRecord && attemptRecord.lockedUntil <= now && attemptRecord.failedCount >= MAX_PIN_ATTEMPTS
        ? 0
        : attemptRecord?.failedCount || 0;
    const nextCount = prevCount + 1;
    const lockedUntil = nextCount >= MAX_PIN_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0;
    pinAttemptsByIp.set(ip, { failedCount: nextCount, lockedUntil });

    if (lockedUntil > 0) {
      return res.status(429).json({
        success: false,
        locked: true,
        retryAfterSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
        error: 'تم قفل محاولات الدخول مؤقتاً لمدة 15 دقيقة بسبب تكرار المحاولات الخاطئة.',
      });
    }

    return res.status(401).json({
      success: false,
      attemptsRemaining: MAX_PIN_ATTEMPTS - nextCount,
      error: 'Invalid admin portal access PIN',
    });
  }

  // Successful Admin PIN login resets brute-force counter and issues signed admin token
  pinAttemptsByIp.delete(ip);
  const portalToken = issuePortalSessionToken('admin');

  return res.status(200).json({
    success: true,
    portalToken,
    scope: 'admin',
  });
});

/**
 * Per-Restaurant Login Endpoint (Username + 8-digit Secret Code)
 * - Verifies strictly on the server using scrypt + per-merchant salt + crypto.timingSafeEqual.
 * - Independent lockout per restaurant: 5 failed attempts = 15-minute lockout for that restaurant only.
 * - Generic error message that never reveals whether username exists.
 * - Issues HMAC-SHA256 portalToken containing authoritative merchantId and short expiration.
 */
router.post('/merchant-login', async (req, res) => {
  try {
    const { username, secretCode } = req.body || {};
    const result = await authenticateMerchantLogin(
      typeof username === 'string' ? username : '',
      typeof secretCode === 'string' ? secretCode : ''
    );
    return res.status(result.statusCode).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * Admin-only: List all restaurant accounts (public info only; never returns secretHash or salt)
 */
router.get('/merchants', requireAdminAuth, (_req, res) => {
  const accounts = listMerchantAccountsPublic();
  return res.status(200).json({
    success: true,
    accounts,
  });
});

/**
 * Admin-only: Create a new restaurant account with unique username & random 8-digit secret code
 * Secret code is returned ONCE to the Admin and never stored in plaintext.
 */
router.post('/merchants/create', requireAdminAuth, async (req, res) => {
  try {
    const {
      merchantId,
      name,
      nameAr,
      phone,
      notificationEmail,
      category,
      neighborhood,
      neighborhoodAr,
    } = req.body || {};
    const created = await createMerchantAccount({
      merchantId: typeof merchantId === 'string' ? merchantId : undefined,
      name: typeof name === 'string' && name.trim() ? name : String(nameAr || ''),
      nameAr: typeof nameAr === 'string' && nameAr.trim() ? nameAr : String(name || ''),
      phone: typeof phone === 'string' ? phone : '',
    });

    const cleanNotificationEmail =
      typeof notificationEmail === 'string' && notificationEmail.includes('@')
        ? notificationEmail.trim().toLowerCase()
        : undefined;

    const partner = registerMerchantPartner({
      id: created.account.merchantId,
      username: created.account.username,
      name: created.account.name,
      nameAr: created.account.nameAr,
      phone: created.account.phone,
      notificationEmail: cleanNotificationEmail,
      pushEnabled: false,
      pushSubscriptionCount: 0,
      disabled: false,
      category: category || 'restaurants_cafeterias',
      neighborhood: neighborhood || 'Ras Al Khaimah',
      neighborhoodAr: neighborhoodAr || 'رأس الخيمة',
      commissionPercent: 15,
      isVerified: true,
      totalSalesAed: 0,
      activeListingsCount: 0,
      rating: 5.0,
    });

    return res.status(201).json({
      success: true,
      account: created.account,
      partner,
      oneTimeSecretCode: created.oneTimeSecretCode,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(400).json({ success: false, error: msg });
  }
});

/**
 * Admin-only: Reset a restaurant's 8-digit secret code (returns new code ONCE, revokes active tokens)
 */
router.post('/merchants/:merchantId/reset-secret', requireAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const result = await resetMerchantSecret(merchantId);
    return res.status(200).json({
      success: true,
      account: result.account,
      oneTimeSecretCode: result.oneTimeSecretCode,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('MERCHANT_NOT_FOUND') ? 404 : 400;
    return res.status(status).json({ success: false, error: msg });
  }
});

/**
 * Admin-only: Suspend or Reactivate a restaurant account (immediately invalidates active sessions when disabled)
 */
router.post('/merchants/:merchantId/status', requireAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    const { disabled } = req.body || {};
    const account = await setMerchantAccountDisabled(merchantId, Boolean(disabled));
    registerMerchantPartner({
      id: account.merchantId,
      username: account.username,
      name: account.name,
      nameAr: account.nameAr,
      phone: account.phone,
      disabled: account.disabled,
      category: 'restaurants_cafeterias',
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      commissionPercent: 15,
      isVerified: !account.disabled,
      totalSalesAed: 0,
      activeListingsCount: 0,
      rating: 4.9,
    });
    return res.status(200).json({
      success: true,
      account,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('MERCHANT_NOT_FOUND') ? 404 : 400;
    return res.status(status).json({ success: false, error: msg });
  }
});

/**
 * Admin-only: Permanently delete a restaurant account from server memory and Firestore
 */
router.delete('/merchants/:merchantId', requireAdminAuth, async (req, res) => {
  try {
    const { merchantId } = req.params;
    await deleteMerchantAccount(merchantId);
    removeMerchantPartner(merchantId);
    return res.status(200).json({
      success: true,
      deletedMerchantId: merchantId,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * Endpoint to verify any Firebase ID Token with revocation check
 */
router.post('/verify-token', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ valid: false, error: 'Missing Authorization header' });
  }

  const result = await verifyAuthToken(authHeader, true);
  if (!result.valid) {
    return res.status(401).json(result);
  }

  return res.status(200).json(result);
});

/**
 * Protected Admin Endpoint: Only accessible by users with super_admin role
 */
router.get('/admin-protected-resource', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const result = await verifyAuthToken(authHeader, true);
  if (!result.valid) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or revoked token', details: result.error });
  }

  if (result.role !== 'super_admin') {
    return res.status(403).json({
      error: 'Forbidden: Super Admin privilege required',
      currentRole: result.role,
      uid: result.uid,
    });
  }

  return res.status(200).json({
    success: true,
    message: 'مرحباً بكِ في البوابة الإدارية العليا لـ فلاستر Flaster',
    adminUid: result.uid,
    role: result.role,
    verifiedAt: new Date().toISOString(),
  });
});

/**
 * Protected Endpoint: Assign Admin Role (Only accessible by authenticated super_admin)
 */
router.post('/assign-admin', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const caller = await verifyAuthToken(authHeader, true);
  if (!caller.valid || !caller.uid) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or revoked token', details: caller.error });
  }

  if (caller.role !== 'super_admin') {
    return res.status(403).json({
      error: 'Forbidden: Only an existing Super Admin can assign administrative privileges',
      callerRole: caller.role,
    });
  }

  const { targetUid } = req.body || {};
  if (!targetUid || typeof targetUid !== 'string') {
    return res.status(400).json({ error: 'Bad Request: targetUid is required' });
  }

  try {
    const result = await assignSuperAdminClaim(targetUid, caller.uid);
    return res.status(200).json({
      success: true,
      message: 'Admin role assigned successfully',
      result,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
});

/**
 * Feature 1: Public non-secret Email & Web Push Configuration Status
 * Lets the UI show honest "not configured" messages instead of pretending features work.
 */
router.get('/verification-config-status', (_req, res) => {
  const emailStatus = getEmailServiceStatus();
  const pushStatus = getWebPushConfigStatus();
  return res.status(200).json({
    success: true,
    config: {
      emailConfigured: emailStatus.configured,
      emailProvider: emailStatus.provider,
      domainVerified: emailStatus.domainVerified,
      isTestSenderOnly: emailStatus.isTestSenderOnly,
      emailNotice: emailStatus.reason,
      webPushConfigured: pushStatus.configured,
    },
  });
});

/**
 * Feature 1: Start Customer Identity Verification via Email (6-digit code + single-use magic link)
 * - Requires customer phone number (stored as NOT VERIFIED) and email address.
 * - Expiry: 10 minutes, single use, rate limit: max 5 attempts per email per hour.
 * - Never exposes the code or magic link token in the API response.
 */
router.post('/email-verify/start', async (req, res) => {
  const { email, phone } = req.body || {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ success: false, error: 'Email is required' });
  }
  if (!phone || typeof phone !== 'string') {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }
  const requestOrigin =
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const result = await startEmailVerification({
    email,
    phone,
    requestOrigin,
  });
  return res.status(result.statusCode).json(result);
});

/**
 * Feature 1: Confirm Email Verification via 6-digit code OR single-use magic link token
 */
router.post('/email-verify/confirm', async (req, res) => {
  const { email, code, token } = req.body || {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ success: false, error: 'Email is required' });
  }
  const result = await confirmEmailVerification({
    email,
    code: typeof code === 'string' ? code : undefined,
    token: typeof token === 'string' ? token : undefined,
  });
  return res.status(result.statusCode).json(result);
});

/**
 * Admin-Only Operational Readiness, Security Logs & Service Status
 */
router.get('/ops-status', requireAdminAuth, (_req, res) => {
  return res.status(200).json({
    success: true,
    ops: getOpsDashboardData(),
  });
});

export default router;

