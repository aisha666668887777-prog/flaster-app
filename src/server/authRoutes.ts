import express from 'express';
import {
  verifyAuthToken,
  assignSuperAdminClaim,
  requireAdminAuth,
  requireMerchantOrAdminAuth,
  createMerchantAccount,
  resetMerchantSecret,
  changeMerchantPin,
  setMerchantAccountDisabled,
  deleteMerchantAccount,
  listMerchantAccountsPublic,
  getMerchantAccountPublicById,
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

export function resetAuthRateLimitsForTest(): void {
  // No-op: PORTAL_ACCESS_PIN emergency login has been removed completely.
}

/**
 * Per-Restaurant Login Endpoint (Username + 8-digit Secret Code)
 * - Verifies strictly on the server using scrypt + per-merchant salt + crypto.timingSafeEqual.
 * - Independent lockout per restaurant: 5 failed attempts = 15-minute lockout for that restaurant only.
 * - Generic error message that never reveals whether username exists.
 * - Issues HMAC-SHA256 portalToken containing authoritative merchantId and short expiration.
 */
router.post('/merchant-login', async (req, res) => {
  try {
    const { username, secretCode, rememberDevice } = req.body || {};
    const result = await authenticateMerchantLogin(
      typeof username === 'string' ? username : '',
      typeof secretCode === 'string' ? secretCode : '',
      rememberDevice !== false
    );
    return res.status(result.statusCode).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: msg });
  }
});

/**
 * Validates a saved 90-day merchant portal session token on app launch so restaurants stay signed in.
 */
router.get('/merchant-session', requireMerchantOrAdminAuth, (req, res) => {
  const caller = (req as express.Request & {
    caller?: { role: string; merchantId?: string; username?: string };
  }).caller;
  if (!caller?.merchantId) {
    return res.status(401).json({ success: false, error: 'No active merchant session' });
  }
  const account = getMerchantAccountPublicById(caller.merchantId);
  if (!account || account.disabled) {
    return res.status(401).json({ success: false, error: 'Merchant account is disabled or unavailable' });
  }
  return res.status(200).json({
    success: true,
    merchant: account,
  });
});

/**
 * Allows an authenticated restaurant owner to change their own 6-digit PIN inside the portal.
 */
router.post('/merchant-change-pin', requireMerchantOrAdminAuth, async (req, res) => {
  try {
    const caller = (req as express.Request & {
      caller?: { role: string; merchantId?: string };
    }).caller;
    if (caller?.role !== 'merchant' || !caller.merchantId) {
      return res.status(403).json({
        success: false,
        error: 'هذا الإجراء مخصص لصاحب المطعم المسجل فقط.',
      });
    }
    const { currentPin, newPin } = req.body || {};
    const result = await changeMerchantPin({
      merchantId: caller.merchantId,
      currentPin: typeof currentPin === 'string' ? currentPin : '',
      newPin: typeof newPin === 'string' ? newPin : '',
    });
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
    const cleanNotificationEmail =
      typeof notificationEmail === 'string' ? notificationEmail.trim().toLowerCase() : '';
    if (!cleanNotificationEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanNotificationEmail)) {
      return res.status(400).json({
        success: false,
        error: 'A valid restaurant alert email address is required when adding a restaurant.',
      });
    }

    const created = await createMerchantAccount({
      merchantId: typeof merchantId === 'string' ? merchantId : undefined,
      name: typeof name === 'string' && name.trim() ? name : String(nameAr || ''),
      nameAr: typeof nameAr === 'string' && nameAr.trim() ? nameAr : String(name || ''),
      phone: typeof phone === 'string' ? phone : '',
    });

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

