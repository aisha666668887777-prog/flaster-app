/**
 * Customer Email Verification Service (6-Digit Code + Single-Use Magic Link)
 *
 * Security & Product Requirements:
 * - Zero WhatsApp / Meta dependencies.
 * - Customer enters Email + required Phone Number at sign-up.
 * - Phone number is stored normalized and explicitly marked `phoneVerified: false`.
 * - Server creates a cryptographically random 6-digit code AND a single-use magic link token:
 *     - Strictly 10-minute expiry
 *     - Strictly single use (immediately marked `used: true` upon confirmation)
 *     - Rate limited: max 5 send attempts per email per hour
 *     - Max 5 incorrect code guesses per verification record
 * - Never reveals the 6-digit code or magic link token in any API response.
 * - Never pretends to send emails if no email provider (Resend or SMTP) is configured.
 */

import crypto from 'crypto';
import { adminDb, timingSafeStringEqual } from './adminAuth.ts';
import { getEmailServiceStatus, sendEmailVerificationMessage } from './emailService.ts';
import { recordOpsLog } from './opsService.ts';

const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS_PER_HOUR = 5;
const MAX_FAILED_GUESSES = 5;
const VERIFICATION_PROOF_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface EmailVerificationRecord {
  id: string;
  email: string;
  phone: string;
  codeHash: string;
  magicTokenHash: string;
  expiresAt: number;
  used: boolean;
  failedAttempts: number;
  createdAt: number;
}

const recordsByEmail = new Map<string, EmailVerificationRecord[]>();
const attemptTimestampsByEmail = new Map<string, number[]>();
const verifiedEmails = new Map<string, { verifiedAt: string; phone: string }>();

const EPHEMERAL_PROOF_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = (process.env.PORTAL_SESSION_SECRET || '').trim();
  return configured.length >= 16 ? configured : EPHEMERAL_PROOF_SECRET;
}

function hashSecretValue(raw: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(raw).digest('hex');
}

/**
 * Normalizes a customer phone number for storage (UAE local numbers normalized to +971...).
 * Note: Customer phone numbers are stored as NOT VERIFIED (`phoneVerified: false`).
 */
export function normalizeCustomerPhone(raw: string): { valid: boolean; formatted: string; digits: string } {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return { valid: false, formatted: '', digits: '' };
  let normalized = digits;
  if (normalized.startsWith('00')) {
    normalized = normalized.slice(2);
  } else if (normalized.startsWith('0') && normalized.length === 10) {
    normalized = `971${normalized.slice(1)}`;
  } else if (normalized.startsWith('5') && normalized.length === 9) {
    normalized = `971${normalized}`;
  }
  if (normalized.length < 8 || normalized.length > 15) {
    return { valid: false, formatted: '', digits: normalized };
  }
  return { valid: true, formatted: `+${normalized}`, digits: normalized };
}

function issueEmailVerificationProof(email: string, phone: string): string {
  const payloadObj = {
    email: email.trim().toLowerCase(),
    phone,
    phoneVerified: false,
    emailVerified: true,
    exp: Date.now() + VERIFICATION_PROOF_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyEmailVerificationProof(token: string | undefined): {
  valid: boolean;
  email?: string;
  phone?: string;
} {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false };
  }
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return { valid: false };

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      email?: string;
      phone?: string;
      emailVerified?: boolean;
      exp?: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp || !parsed.emailVerified || !parsed.email) {
      return { valid: false };
    }
    return {
      valid: true,
      email: parsed.email,
      phone: parsed.phone,
    };
  } catch {
    return { valid: false };
  }
}

function resolveSafeBaseUrl(requestOrigin?: string): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
    try {
      const parsed = new URL(requestOrigin);
      return parsed.origin;
    } catch {
      // fall through
    }
  }
  return 'https://flaster.ae';
}

export async function startEmailVerification(params: {
  email: string;
  phone: string;
  requestOrigin?: string;
}): Promise<{
  success: boolean;
  statusCode: number;
  notConfigured?: boolean;
  domainNotVerified?: boolean;
  expiresAt?: string;
  phoneNormalized?: string;
  phoneVerified?: false;
  attemptsRemainingThisHour?: number;
  error?: string;
}> {
  const email = String(params.email || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    return {
      success: false,
      statusCode: 400,
      error: 'يرجى إدخال بريد إلكتروني صحيح. Please enter a valid email address.',
    };
  }

  const phoneCheck = normalizeCustomerPhone(params.phone);
  if (!phoneCheck.valid) {
    return {
      success: false,
      statusCode: 400,
      error:
        'رقم الهاتف مطلوب لتوصيل أو تنسيق الطلب (مثال: 50 123 4567). A valid phone number is required.',
    };
  }

  const emailStatus = getEmailServiceStatus();
  if (!emailStatus.configured || !emailStatus.domainVerified) {
    return {
      success: false,
      statusCode: 503,
      notConfigured: true,
      domainNotVerified: !emailStatus.domainVerified,
      error:
        'Email delivery is not configured yet. Please use Google Sign-In below for now. | خدمة إرسال البريد الإلكتروني غير مُعدّة بعد. يمكنك تسجيل الدخول فوراً عبر Google أدناه.',
    };
  }

  // Enforce strict rate limit: max 5 attempts per email per hour
  const now = Date.now();
  const recentAttempts = (attemptTimestampsByEmail.get(email) || []).filter(
    (ts) => now - ts < ONE_HOUR_MS
  );
  if (recentAttempts.length >= MAX_ATTEMPTS_PER_HOUR) {
    recordOpsLog({
      level: 'warn',
      category: 'rate_limit',
      message: 'Email verification rate limit reached (5/hour)',
      statusCode: 429,
    });
    return {
      success: false,
      statusCode: 429,
      error:
        'تم بلوغ الحد الأقصى (5 محاولات في الساعة) لهذا البريد الإلكتروني. يرجى المحاولة بعد ساعة. Rate limit reached (max 5 attempts per hour).',
    };
  }

  // Generate cryptographically random 6-digit code + single-use magic link token
  const code = String(crypto.randomInt(100000, 1000000));
  const magicToken = crypto.randomBytes(32).toString('hex');
  const baseUrl = resolveSafeBaseUrl(params.requestOrigin);
  const magicLinkUrl = `${baseUrl}/?verifyEmailToken=${encodeURIComponent(
    magicToken
  )}&email=${encodeURIComponent(email)}`;

  const sendRes = await sendEmailVerificationMessage({
    toEmail: email,
    code,
    magicLinkUrl,
  });

  if (!sendRes.sent) {
    if (sendRes.notConfigured || sendRes.domainNotVerified) {
      return {
        success: false,
        statusCode: 503,
        notConfigured: true,
        domainNotVerified: Boolean(sendRes.domainNotVerified),
        error:
          'Email delivery is not configured yet. Please use Google Sign-In below for now. | خدمة إرسال البريد الإلكتروني غير مُعدّة بعد. يمكنك تسجيل الدخول فوراً عبر Google أدناه.',
      };
    }
    return {
      success: false,
      statusCode: 502,
      error: `تعذر إرسال رسالة التوثيق بالبريد الإلكتروني: ${sendRes.reason || 'Unknown error'}`,
    };
  }

  recentAttempts.push(now);
  attemptTimestampsByEmail.set(email, recentAttempts);

  const expiresAt = now + CODE_TTL_MS;
  const recordId = `EV-${crypto.randomBytes(12).toString('hex')}`;
  const record: EmailVerificationRecord = {
    id: recordId,
    email,
    phone: phoneCheck.formatted,
    codeHash: hashSecretValue(`${email}:${code}`),
    magicTokenHash: hashSecretValue(`${email}:${magicToken}`),
    expiresAt,
    used: false,
    failedAttempts: 0,
    createdAt: now,
  };

  // Keep only unexpired unused records for this email
  const existing = (recordsByEmail.get(email) || []).filter(
    (r) => !r.used && r.expiresAt > now
  );
  existing.unshift(record);
  recordsByEmail.set(email, existing.slice(0, 5));

  // Best-effort Firestore audit persistence (strictly server-only collection; stores hashes only, never plaintext code)
  try {
    await adminDb.collection('email_verifications').doc(recordId).set({
      id: recordId,
      email,
      phone: phoneCheck.formatted,
      phoneVerified: false,
      codeHash: record.codeHash,
      magicTokenHash: record.magicTokenHash,
      used: false,
      expiresAt: new Date(expiresAt).toISOString(),
      createdAt: new Date(now).toISOString(),
    });
  } catch {
    // Memory store remains authoritative if Firestore Admin IAM is unavailable
  }

  // Strictly NEVER return the code or magicToken in the API response
  return {
    success: true,
    statusCode: 200,
    expiresAt: new Date(expiresAt).toISOString(),
    phoneNormalized: phoneCheck.formatted,
    phoneVerified: false,
    attemptsRemainingThisHour: Math.max(0, MAX_ATTEMPTS_PER_HOUR - recentAttempts.length),
  };
}

export async function confirmEmailVerification(params: {
  email: string;
  code?: string;
  token?: string;
}): Promise<{
  success: boolean;
  statusCode: number;
  verifiedEmail?: string;
  phone?: string;
  phoneVerified?: false;
  verifiedAt?: string;
  verificationProof?: string;
  error?: string;
}> {
  const email = String(params.email || '').trim().toLowerCase();
  const cleanCode = typeof params.code === 'string' ? params.code.replace(/[^0-9]/g, '').trim() : '';
  const cleanToken = typeof params.token === 'string' ? params.token.trim() : '';

  if (!EMAIL_REGEX.test(email)) {
    return {
      success: false,
      statusCode: 400,
      error: 'البريد الإلكتروني غير صالح. Invalid email address.',
    };
  }

  if (cleanCode.length !== 6 && cleanToken.length < 32) {
    return {
      success: false,
      statusCode: 400,
      error: 'يرجى إدخال الرمز المكون من 6 أرقام أو استخدام رابط التوثيق. Enter the 6-digit code or use the magic link.',
    };
  }

  const now = Date.now();
  const list = recordsByEmail.get(email) || [];
  const activeRecords = list.filter((r) => !r.used && r.expiresAt > now);

  if (activeRecords.length === 0) {
    return {
      success: false,
      statusCode: 400,
      error:
        'انتهت صلاحية الرمز أو تم استخدامه مسبقاً. يرجى طلب رمز جديد. Verification code expired or already used.',
    };
  }

  let matchedRecord: EmailVerificationRecord | undefined;

  if (cleanToken.length >= 32) {
    const incomingTokenHash = hashSecretValue(`${email}:${cleanToken}`);
    matchedRecord = activeRecords.find((r) => timingSafeStringEqual(r.magicTokenHash, incomingTokenHash));
  } else {
    const incomingCodeHash = hashSecretValue(`${email}:${cleanCode}`);
    matchedRecord = activeRecords.find((r) => timingSafeStringEqual(r.codeHash, incomingCodeHash));
  }

  if (!matchedRecord) {
    const latest = activeRecords[0];
    latest.failedAttempts += 1;
    if (latest.failedAttempts >= MAX_FAILED_GUESSES) {
      latest.used = true;
      return {
        success: false,
        statusCode: 429,
        error:
          'تم إلغاء الرمز بعد 5 محاولات خاطئة. يرجى طلب رمز جديد. Code invalidated after too many wrong attempts.',
      };
    }
    return {
      success: false,
      statusCode: 400,
      error: `رمز التحقق غير صحيح (المحاولات المتبقية: ${MAX_FAILED_GUESSES - latest.failedAttempts}). Invalid verification code.`,
    };
  }

  // Mark strictly single-use: invalidate ALL active records for this email so neither code nor link can be reused
  for (const rec of activeRecords) {
    rec.used = true;
  }

  const verifiedAt = new Date().toISOString();
  verifiedEmails.set(email, { verifiedAt, phone: matchedRecord.phone });
  const proof = issueEmailVerificationProof(email, matchedRecord.phone);

  try {
    await adminDb.collection('email_verifications').doc(matchedRecord.id).set(
      {
        used: true,
        verifiedAt,
      },
      { merge: true }
    );
  } catch {
    // Non-fatal
  }

  return {
    success: true,
    statusCode: 200,
    verifiedEmail: email,
    phone: matchedRecord.phone,
    phoneVerified: false,
    verifiedAt,
    verificationProof: proof,
  };
}

/**
 * Order checkout gate: verifies customer identity via verified email (6-digit code, magic link,
 * or verified Firebase Google email) and checks that a phone number is supplied (stored as unverified).
 */
export function isCustomerEmailVerifiedForOrder(params: {
  customerEmail?: string;
  customerPhone?: string;
  verificationProof?: string;
  firebaseAuthenticatedWithVerifiedEmail?: boolean;
  isAdminOrStaff?: boolean;
}): { verified: boolean; reason?: string } {
  if (params.isAdminOrStaff) {
    return { verified: true };
  }

  const phoneCheck = normalizeCustomerPhone(params.customerPhone || '');
  if (!phoneCheck.valid) {
    return {
      verified: false,
      reason: 'رقم الهاتف مطلوب لإتمام الطلب. A phone number is required to place an order.',
    };
  }

  if (params.firebaseAuthenticatedWithVerifiedEmail) {
    return { verified: true };
  }

  const cleanEmail = (params.customerEmail || '').trim().toLowerCase();
  if (cleanEmail && verifiedEmails.has(cleanEmail)) {
    return { verified: true };
  }

  const proofCheck = verifyEmailVerificationProof(params.verificationProof);
  if (proofCheck.valid) {
    return { verified: true };
  }

  return {
    verified: false,
    reason:
      'يجب توثيق بريدك الإلكتروني أولاً قبل إتمام الطلب. Email verification is required before placing an order.',
  };
}
