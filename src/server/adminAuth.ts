import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import { ADMIN_EMAIL_ALLOWLIST } from '../config/platformConfig.ts';
import { INITIAL_MERCHANT_PARTNERS } from '../data/mockData.ts';
import type { MerchantAccountPublicInfo } from '../types/index.ts';

let firebaseConfig = {
  projectId: 'inspiring-stack-w3rp2',
  firestoreDatabaseId: 'ai-studio-barakahbitesuaes-cceba63d-44f9-41e2-9a10-0a01f193ce19',
};

try {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf8');
    firebaseConfig = JSON.parse(raw);
  }
} catch {
  // safe fallback
}

// Robust Firebase Admin Initialization supporting multiple environment variable strategies
// (FIREBASE_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS, or individual keys)
let adminAppInstance: ReturnType<typeof initializeApp> | null = null;
let hasExplicitAdminCredentials = false;

if (!getApps().length) {
  try {
    let credentialOpt: ReturnType<typeof cert> | undefined = undefined;
    const serviceAccountJsonStr = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || process.env.CLIENT_EMAIL || '').trim();
    const privateKey = (process.env.FIREBASE_PRIVATE_KEY || process.env.PRIVATE_KEY || '').trim();
    const envProjectId = (process.env.FIREBASE_PROJECT_ID || process.env.PROJECT_ID || '').trim();
    const hasAdcFile = Boolean((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim());

    if (serviceAccountJsonStr.startsWith('{')) {
      const parsed = JSON.parse(serviceAccountJsonStr);
      if (parsed && parsed.client_email && parsed.private_key) {
        credentialOpt = cert(parsed);
        if (parsed.project_id) {
          firebaseConfig.projectId = parsed.project_id;
        }
      }
    } else if (serviceAccountJsonStr) {
      console.warn(
        'ℹ️ FIREBASE_SERVICE_ACCOUNT_JSON does not contain valid JSON; running in public-cert auth mode (safe for Render).'
      );
    }

    if (!credentialOpt && clientEmail && privateKey) {
      credentialOpt = cert({
        projectId: envProjectId || firebaseConfig.projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'),
      });
    }

    if (credentialOpt || hasAdcFile) {
      const initOptions: { projectId: string; credential?: ReturnType<typeof cert> } = {
        projectId: envProjectId || firebaseConfig.projectId,
      };
      if (credentialOpt) {
        initOptions.credential = credentialOpt;
      }
      adminAppInstance = initializeApp(initOptions);
      hasExplicitAdminCredentials = true;
      console.log('✅ Firebase Admin initialized successfully with credentials.');
    } else {
      console.log(
        'ℹ️ Firebase Admin running in lightweight public-cert mode (no ADC metadata lookups).'
      );
    }
  } catch (err: unknown) {
    console.warn(
      'ℹ️ Firebase Admin credentials skipped (using safe public-cert mode):',
      err instanceof Error ? err.message : String(err)
    );
    adminAppInstance = null;
    hasExplicitAdminCredentials = false;
  }
} else {
  adminAppInstance = getApps()[0];
  hasExplicitAdminCredentials = Boolean(
    (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim().startsWith('{') ||
      ((process.env.FIREBASE_CLIENT_EMAIL || process.env.CLIENT_EMAIL || '').trim() &&
        (process.env.FIREBASE_PRIVATE_KEY || process.env.PRIVATE_KEY || '').trim()) ||
      (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()
  );
}

export const adminAuth = (() => {
  if (!hasExplicitAdminCredentials || !adminAppInstance) {
    return {} as any;
  }
  try {
    return getAuth(adminAppInstance);
  } catch {
    return {} as any;
  }
})();

export const adminDb = (() => {
  if (!hasExplicitAdminCredentials || !adminAppInstance) {
    return {} as any;
  }
  try {
    return getFirestore(adminAppInstance, firebaseConfig.firestoreDatabaseId);
  } catch {
    return {} as any;
  }
})();

export function getAdminFirestore(): FirebaseFirestore.Firestore | null {
  if (!hasExplicitAdminCredentials || !adminAppInstance) {
    return null;
  }
  if (adminDb && typeof adminDb.collection === 'function') {
    return adminDb as FirebaseFirestore.Firestore;
  }
  return null;
}

// Ephemeral per-process CSPRNG secrets for local dev/test when env vars are unset
// Strictly NEVER static hardcoded literals in source code.
let ephemeralSessionSecret: string | null = null;
let ephemeralPickupPepper: string | null = null;

let portalSecretWarningLogged = false;

export function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.RENDER === 'true' ||
    Boolean(process.env.RENDER_SERVICE_ID)
  );
}

export function isPortalSessionSecretConfigured(): boolean {
  return (process.env.PORTAL_SESSION_SECRET || '').trim().length >= 16;
}

export function warnIfPortalSessionSecretMissing(): string | null {
  const configured = (process.env.PORTAL_SESSION_SECRET || '').trim();
  if (configured.length >= 16) return null;
  const warning =
    configured.length === 0
      ? 'CRITICAL SECURITY WARNING: PORTAL_SESSION_SECRET is missing in production! Set a strong random PORTAL_SESSION_SECRET (32+ chars) in Render Environment Variables immediately so merchant sessions remain stable and secure across restarts.'
      : 'CRITICAL SECURITY WARNING: PORTAL_SESSION_SECRET is too short (< 16 characters). Set a strong 32+ character secret in Render Environment Variables.';
  if (isProductionRuntime() && !portalSecretWarningLogged) {
    portalSecretWarningLogged = true;
    console.error('\n====================================================================');
    console.error(`🚨 ${warning}`);
    console.error('====================================================================\n');
  }
  return warning;
}

export function getPortalSessionSecret(): string {
  const configured = (process.env.PORTAL_SESSION_SECRET || '').trim();
  if (configured) {
    if (configured.length < 16) {
      warnIfPortalSessionSecretMissing();
    }
    return configured;
  }
  warnIfPortalSessionSecretMissing();
  if (!ephemeralSessionSecret) {
    ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSessionSecret;
}

export function getPickupSecretPepper(): string {
  const configured = (process.env.PICKUP_SECRET_PEPPER || '').trim();
  if (configured) return configured;
  if (!ephemeralPickupPepper) {
    ephemeralPickupPepper = crypto.randomBytes(32).toString('hex');
    if (process.env.NODE_ENV === 'production') {
      console.warn('⚠️ PICKUP_SECRET_PEPPER is not set; using in-memory CSPRNG fallback until configured.');
    }
  }
  return ephemeralPickupPepper;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// PER-MERCHANT CREDENTIALS VAULT (scrypt + per-merchant salt + timingSafeEqual)
// Strictly server-only; NEVER stores or logs plaintext secret codes.
// ============================================================================

export interface MerchantCredentialRecord {
  merchantId: string;
  username: string;
  name: string;
  nameAr: string;
  phone: string;
  salt: string; // 16 random bytes (32 hex chars) unique per merchant
  secretHash: string; // 64-byte scrypt key (128 hex chars)
  disabled: boolean;
  tokenVersion: number;
  failedAttempts: number;
  lockedUntil: number; // epoch ms
  createdAt: string;
  updatedAt: string;
}

const SCRYPT_KEYLEN = 64;
const MAX_MERCHANT_LOGIN_ATTEMPTS = 5;
const MERCHANT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const GENERIC_MERCHANT_LOGIN_ERROR =
  'بيانات الدخول غير صحيحة. يرجى التأكد من اسم المستخدم والرمز السري.';

const merchantCredentialsById = new Map<string, MerchantCredentialRecord>();
const merchantIdByUsername = new Map<string, string>();

// Precomputed dummy salt & hash for constant-time non-existent username checks
const dummySalt = crypto.randomBytes(16).toString('hex');
const dummyHashBuf = crypto.scryptSync('00000000', dummySalt, SCRYPT_KEYLEN);

function deriveScryptBuffer(secretCode: string, salt: string): Buffer {
  return crypto.scryptSync(secretCode.trim(), salt, SCRYPT_KEYLEN);
}

function toPublicMerchantAccount(rec: MerchantCredentialRecord): MerchantAccountPublicInfo {
  return {
    merchantId: rec.merchantId,
    username: rec.username,
    name: rec.name,
    nameAr: rec.nameAr,
    phone: rec.phone,
    disabled: rec.disabled,
    failedAttempts: rec.failedAttempts,
    lockedUntil: rec.lockedUntil,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

function slugifyUsernameBase(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/^merchant-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return cleaned || 'rak-partner';
}

function generateUniqueUsername(preferredBase: string): string {
  const base = slugifyUsernameBase(preferredBase);
  if (!merchantIdByUsername.has(base) && base.length >= 4) {
    return base;
  }
  for (let i = 0; i < 20; i += 1) {
    const candidate = `${base}-${crypto.randomInt(100, 1000)}`;
    if (!merchantIdByUsername.has(candidate)) {
      return candidate;
    }
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

async function persistMerchantCredentialToFirestore(record: MerchantCredentialRecord): Promise<void> {
  try {
    const db = getAdminFirestore();
    if (!db) return;
    await db.collection('merchant_credentials').doc(record.merchantId).set({
      merchantId: record.merchantId,
      username: record.username,
      name: record.name,
      nameAr: record.nameAr,
      phone: record.phone,
      salt: record.salt,
      secretHash: record.secretHash,
      disabled: record.disabled,
      tokenVersion: record.tokenVersion,
      failedAttempts: record.failedAttempts,
      lockedUntil: record.lockedUntil,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  } catch {
    // Graceful fallback when Firestore Admin credentials are offline in local test mode
  }
}

async function loadMerchantLockoutFromFirestore(
  merchantId: string
): Promise<{ failedAttempts: number; lockedUntil: number } | null> {
  try {
    const db = getAdminFirestore();
    if (!db) return null;
    const snap = await db.collection('merchant_login_attempts').doc(merchantId).get();
    if (!snap.exists) return null;
    const d = snap.data() || {};
    return {
      failedAttempts: typeof d.failedAttempts === 'number' ? d.failedAttempts : 0,
      lockedUntil: typeof d.lockedUntil === 'number' ? d.lockedUntil : 0,
    };
  } catch {
    return null;
  }
}

async function persistMerchantLockoutToFirestore(
  merchantId: string,
  failedAttempts: number,
  lockedUntil: number
): Promise<void> {
  try {
    const db = getAdminFirestore();
    if (!db) return;
    await db.collection('merchant_login_attempts').doc(merchantId).set(
      {
        merchantId,
        failedAttempts,
        lockedUntil,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal fallback
  }
}

// Best-effort hydration of persisted merchant credentials from Firestore on server boot
void (async () => {
  try {
    const db = getAdminFirestore();
    if (!db) return;
    const snap = await db.collection('merchant_credentials').get();
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Partial<MerchantCredentialRecord>;
      if (d?.merchantId && d?.username && d?.salt && d?.secretHash) {
        const rec: MerchantCredentialRecord = {
          merchantId: d.merchantId,
          username: d.username.toLowerCase(),
          name: d.name || d.merchantId,
          nameAr: d.nameAr || d.name || d.merchantId,
          phone: d.phone || '',
          salt: d.salt,
          secretHash: d.secretHash,
          disabled: Boolean(d.disabled),
          tokenVersion: typeof d.tokenVersion === 'number' ? d.tokenVersion : 1,
          failedAttempts: typeof d.failedAttempts === 'number' ? d.failedAttempts : 0,
          lockedUntil: typeof d.lockedUntil === 'number' ? d.lockedUntil : 0,
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt || new Date().toISOString(),
        };
        merchantCredentialsById.set(rec.merchantId, rec);
        merchantIdByUsername.set(rec.username, rec.merchantId);
      }
    });
  } catch {
    // Fallback to seeded credentials
  }
})();

// Seed initial partner restaurants with unguessable random 8-digit scrypt hashes (plaintext discarded immediately)
(function seedInitialMerchantCredentials() {
  const nowIso = new Date().toISOString();
  for (const partner of INITIAL_MERCHANT_PARTNERS) {
    const username = generateUniqueUsername(partner.id);
    const initialRandomSecret = String(crypto.randomInt(10000000, 100000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const secretHash = deriveScryptBuffer(initialRandomSecret, salt).toString('hex');
    const record: MerchantCredentialRecord = {
      merchantId: partner.id,
      username,
      name: partner.name,
      nameAr: partner.nameAr,
      phone: partner.phone || '+971 50 000 0000',
      salt,
      secretHash,
      disabled: false,
      tokenVersion: 1,
      failedAttempts: 0,
      lockedUntil: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    merchantCredentialsById.set(record.merchantId, record);
    merchantIdByUsername.set(record.username, record.merchantId);
  }
})();

/**
 * Creates a new restaurant account with a unique username and random 8-digit secret code.
 * Plaintext secret code is returned ONCE to the caller and NEVER stored.
 */
export async function createMerchantAccount(params: {
  merchantId?: string;
  name: string;
  nameAr?: string;
  phone: string;
}): Promise<{
  account: MerchantAccountPublicInfo;
  oneTimeSecretCode: string;
}> {
  const cleanName = (params.name || params.nameAr || '').trim();
  const cleanNameAr = (params.nameAr || params.name || '').trim();
  const cleanPhone = (params.phone || '').trim();

  if (!cleanName) {
    throw new Error('اسم المطعم مطلوب');
  }
  if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
    throw new Error('رقم هاتف المطعم مطلوب ويجب أن يكون صحيحاً');
  }

  const rawId = (params.merchantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '');
  let merchantId = rawId
    ? rawId.startsWith('merchant-')
      ? rawId
      : `merchant-${rawId}`
    : `merchant-${slugifyUsernameBase(cleanName)}-${crypto.randomInt(100, 1000)}`;

  if (merchantCredentialsById.has(merchantId)) {
    merchantId = `${merchantId}-${crypto.randomInt(100, 1000)}`;
  }

  const username = generateUniqueUsername(rawId || cleanName);
  const oneTimeSecretCode = String(crypto.randomInt(100000, 1000000)); // 6-digit PIN
  const salt = crypto.randomBytes(16).toString('hex');
  const secretHash = deriveScryptBuffer(oneTimeSecretCode, salt).toString('hex');
  const nowIso = new Date().toISOString();

  const record: MerchantCredentialRecord = {
    merchantId,
    username,
    name: cleanName,
    nameAr: cleanNameAr,
    phone: cleanPhone,
    salt,
    secretHash,
    disabled: false,
    tokenVersion: 1,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  merchantCredentialsById.set(merchantId, record);
  merchantIdByUsername.set(username, merchantId);
  await persistMerchantCredentialToFirestore(record);

  return {
    account: toPublicMerchantAccount(record),
    oneTimeSecretCode,
  };
}

/**
 * Resets a restaurant's 6-digit secret PIN, generates a new salt & scrypt hash,
 * increments tokenVersion to revoke active sessions, and returns the new 6-digit PIN ONCE.
 */
export async function resetMerchantSecret(merchantId: string): Promise<{
  account: MerchantAccountPublicInfo;
  oneTimeSecretCode: string;
}> {
  const record = merchantCredentialsById.get(merchantId);
  if (!record) {
    throw new Error('MERCHANT_NOT_FOUND: حساب المطعم غير موجود');
  }

  const oneTimeSecretCode = String(crypto.randomInt(100000, 1000000)); // 6-digit PIN
  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = deriveScryptBuffer(oneTimeSecretCode, newSalt).toString('hex');
  const nowIso = new Date().toISOString();

  record.salt = newSalt;
  record.secretHash = newHash;
  record.tokenVersion += 1;
  record.failedAttempts = 0;
  record.lockedUntil = 0;
  record.updatedAt = nowIso;

  merchantCredentialsById.set(merchantId, record);
  await Promise.all([
    persistMerchantCredentialToFirestore(record),
    persistMerchantLockoutToFirestore(merchantId, 0, 0),
  ]);

  return {
    account: toPublicMerchantAccount(record),
    oneTimeSecretCode,
  };
}

/**
 * Allows an authenticated restaurant owner to change their own PIN to a new 6-digit PIN.
 * Compatible with existing 8-digit hashes and new 6-digit PINs.
 */
export async function changeMerchantPin(params: {
  merchantId: string;
  currentPin: string;
  newPin: string;
}): Promise<{
  success: boolean;
  statusCode: number;
  portalToken?: string;
  account?: MerchantAccountPublicInfo;
  error?: string;
}> {
  const cleanCurrent = (params.currentPin || '').trim();
  const cleanNew = (params.newPin || '').trim();
  if (!/^\d{6}$/.test(cleanNew)) {
    return {
      success: false,
      statusCode: 400,
      error: 'الرمز الجديد يجب أن يتكون من 6 أرقام فقط (New PIN must be exactly 6 digits).',
    };
  }
  const record = merchantCredentialsById.get(params.merchantId);
  if (!record || record.disabled) {
    return {
      success: false,
      statusCode: 404,
      error: 'حساب المطعم غير موجود أو موقوف.',
    };
  }
  const derivedBuf = deriveScryptBuffer(cleanCurrent, record.salt);
  const storedBuf = Buffer.from(record.secretHash, 'hex');
  const isCurrentValid =
    storedBuf.length === derivedBuf.length && crypto.timingSafeEqual(derivedBuf, storedBuf);
  if (!isCurrentValid) {
    return {
      success: false,
      statusCode: 401,
      error: 'الرمز الحالي غير صحيح (Current PIN is incorrect).',
    };
  }

  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = deriveScryptBuffer(cleanNew, newSalt).toString('hex');
  record.salt = newSalt;
  record.secretHash = newHash;
  record.tokenVersion += 1;
  record.failedAttempts = 0;
  record.lockedUntil = 0;
  record.updatedAt = new Date().toISOString();
  merchantCredentialsById.set(record.merchantId, record);
  await Promise.all([
    persistMerchantCredentialToFirestore(record),
    persistMerchantLockoutToFirestore(record.merchantId, 0, 0),
  ]);

  const portalToken = issuePortalSessionToken('merchant', {
    merchantId: record.merchantId,
    username: record.username,
    tokenVersion: record.tokenVersion,
    ttlSeconds: MERCHANT_REMEMBER_TTL_SECONDS,
  });

  return {
    success: true,
    statusCode: 200,
    portalToken,
    account: toPublicMerchantAccount(record),
  };
}

/**
 * Suspends or reactivates a restaurant account. Disabling immediately invalidates active sessions.
 */
export async function setMerchantAccountDisabled(
  merchantId: string,
  disabled: boolean
): Promise<MerchantAccountPublicInfo> {
  const record = merchantCredentialsById.get(merchantId);
  if (!record) {
    throw new Error('MERCHANT_NOT_FOUND: حساب المطعم غير موجود');
  }

  record.disabled = Boolean(disabled);
  record.tokenVersion += 1;
  record.updatedAt = new Date().toISOString();
  merchantCredentialsById.set(merchantId, record);
  await persistMerchantCredentialToFirestore(record);

  return toPublicMerchantAccount(record);
}

/**
 * Permanently deletes a merchant account from server memory and Firestore.
 */
export async function deleteMerchantAccount(merchantId: string): Promise<{ deleted: boolean }> {
  const existing = merchantCredentialsById.get(merchantId);
  if (existing) {
    merchantIdByUsername.delete(existing.username);
    merchantCredentialsById.delete(merchantId);
  }
  try {
    if (adminDb && typeof adminDb.collection === 'function') {
      await adminDb.collection('merchant_credentials').doc(merchantId).delete();
      await adminDb.collection('merchants').doc(merchantId).delete();
      await adminDb.collection('merchants_private').doc(merchantId).delete();
    }
  } catch {
    // Graceful fallback if Firestore Admin is offline
  }
  return { deleted: true };
}

/**
 * Lists public metadata for all restaurant accounts (never includes secretHash or salt).
 */
export function listMerchantAccountsPublic(): MerchantAccountPublicInfo[] {
  return Array.from(merchantCredentialsById.values()).map(toPublicMerchantAccount);
}

export function getMerchantAccountPublicById(merchantId: string): MerchantAccountPublicInfo | null {
  const rec = merchantCredentialsById.get(merchantId);
  return rec ? toPublicMerchantAccount(rec) : null;
}

/**
 * Exposes raw credential record strictly for automated security test assertions.
 */
export function getMerchantCredentialRecordForTest(
  merchantId: string
): Omit<MerchantCredentialRecord, 'name' | 'nameAr' | 'phone'> | undefined {
  const rec = merchantCredentialsById.get(merchantId);
  if (!rec) return undefined;
  return {
    merchantId: rec.merchantId,
    username: rec.username,
    salt: rec.salt,
    secretHash: rec.secretHash,
    disabled: rec.disabled,
    tokenVersion: rec.tokenVersion,
    failedAttempts: rec.failedAttempts,
    lockedUntil: rec.lockedUntil,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

/**
 * Verifies restaurant username + 8-digit secret code on the server:
 * - Per-merchant lockout: 5 failed attempts = 15-minute lockout for that restaurant only.
 * - Constant-time comparison via crypto.scryptSync + crypto.timingSafeEqual.
 * - Generic error message that never reveals whether username exists.
 */
export async function authenticateMerchantLogin(
  usernameInput: string,
  secretCodeInput: string,
  rememberDevice = true
): Promise<{
  success: boolean;
  statusCode: number;
  locked?: boolean;
  retryAfterSeconds?: number;
  portalToken?: string;
  expiresInSeconds?: number;
  rememberDevice?: boolean;
  merchant?: MerchantAccountPublicInfo;
  error?: string;
}> {
  const cleanUsername = (usernameInput || '').trim().toLowerCase();
  const cleanSecret = (secretCodeInput || '').trim();

  if (!cleanUsername || !cleanSecret || cleanUsername.length > 80 || cleanSecret.length > 64) {
    return {
      success: false,
      statusCode: 400,
      error: GENERIC_MERCHANT_LOGIN_ERROR,
    };
  }

  const resolvedMerchantId =
    merchantIdByUsername.get(cleanUsername) ||
    (merchantCredentialsById.has(cleanUsername) ? cleanUsername : undefined) ||
    (merchantCredentialsById.has(`merchant-${cleanUsername}`) ? `merchant-${cleanUsername}` : undefined);
  const record = resolvedMerchantId ? merchantCredentialsById.get(resolvedMerchantId) : undefined;

  // If username does not exist, run constant-time dummy scrypt + timingSafeEqual and return generic 401
  if (!record) {
    const derivedDummy = deriveScryptBuffer(cleanSecret, dummySalt);
    crypto.timingSafeEqual(derivedDummy, dummyHashBuf);
    return {
      success: false,
      statusCode: 401,
      error: GENERIC_MERCHANT_LOGIN_ERROR,
    };
  }

  // Sync persisted brute-force lockout state from Firestore (survives server restarts!)
  const persistedLockout = await loadMerchantLockoutFromFirestore(record.merchantId);
  if (persistedLockout) {
    record.failedAttempts = Math.max(record.failedAttempts, persistedLockout.failedAttempts);
    record.lockedUntil = Math.max(record.lockedUntil, persistedLockout.lockedUntil);
  }

  const now = Date.now();
  if (record.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((record.lockedUntil - now) / 1000);
    return {
      success: false,
      statusCode: 429,
      locked: true,
      retryAfterSeconds,
      error: `تم حظر الدخول مؤقتاً لهذا المطعم لمدة 15 دقيقة بسبب 5 محاولات خاطئة. يرجى الانتظار ${Math.ceil(retryAfterSeconds / 60)} دقيقة.`,
    };
  }

  const derivedBuf = deriveScryptBuffer(cleanSecret, record.salt);
  const storedBuf = Buffer.from(record.secretHash, 'hex');
  const isSecretValid =
    storedBuf.length === derivedBuf.length && crypto.timingSafeEqual(derivedBuf, storedBuf);

  if (!isSecretValid) {
    const prevCount =
      record.lockedUntil <= now && record.failedAttempts >= MAX_MERCHANT_LOGIN_ATTEMPTS
        ? 0
        : record.failedAttempts;
    const nextCount = prevCount + 1;
    const lockedUntil = nextCount >= MAX_MERCHANT_LOGIN_ATTEMPTS ? now + MERCHANT_LOCKOUT_MS : 0;

    record.failedAttempts = nextCount;
    record.lockedUntil = lockedUntil;
    record.updatedAt = new Date().toISOString();
    merchantCredentialsById.set(record.merchantId, record);
    await Promise.all([
      persistMerchantCredentialToFirestore(record),
      persistMerchantLockoutToFirestore(record.merchantId, nextCount, lockedUntil),
    ]);

    if (lockedUntil > 0) {
      return {
        success: false,
        statusCode: 429,
        locked: true,
        retryAfterSeconds: Math.ceil(MERCHANT_LOCKOUT_MS / 1000),
        error: 'تم حظر الدخول مؤقتاً لهذا المطعم لمدة 15 دقيقة بسبب 5 محاولات خاطئة.',
      };
    }

    return {
      success: false,
      statusCode: 401,
      error: GENERIC_MERCHANT_LOGIN_ERROR,
    };
  }

  if (record.disabled) {
    return {
      success: false,
      statusCode: 401,
      error: GENERIC_MERCHANT_LOGIN_ERROR,
    };
  }

  // Successful login: reset brute-force counters and issue signed HMAC-SHA256 token (90 days if stay signed in)
  record.failedAttempts = 0;
  record.lockedUntil = 0;
  record.updatedAt = new Date().toISOString();
  merchantCredentialsById.set(record.merchantId, record);
  await Promise.all([
    persistMerchantCredentialToFirestore(record),
    persistMerchantLockoutToFirestore(record.merchantId, 0, 0),
  ]);

  const staySignedIn = rememberDevice !== false;
  const ttlSeconds = staySignedIn ? MERCHANT_REMEMBER_TTL_SECONDS : DEFAULT_PORTAL_TOKEN_TTL_SECONDS;
  const portalToken = issuePortalSessionToken('merchant', {
    merchantId: record.merchantId,
    username: record.username,
    tokenVersion: record.tokenVersion,
    ttlSeconds,
  });

  return {
    success: true,
    statusCode: 200,
    portalToken,
    expiresInSeconds: ttlSeconds,
    rememberDevice: staySignedIn,
    merchant: toPublicMerchantAccount(record),
  };
}

// ============================================================================
// SIGNED PORTAL SESSION TOKENS (HMAC-SHA256 + merchantId + Persistent 90-Day Option)
// ============================================================================

export interface PortalSessionClaims {
  scope: 'merchant' | 'admin';
  merchantId?: string;
  username?: string;
  ver?: number;
  iat: number;
  exp: number;
}

const DEFAULT_PORTAL_TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours when "Stay signed in" is unchecked
const MERCHANT_REMEMBER_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days when "Stay signed in" is checked

/**
 * Signs a short-lived HMAC-SHA256 portal session token strictly for authenticated merchants.
 * merchantId is mandatory and embedded in the signed payload.
 * Admin access MUST use verified Firebase Auth ID tokens (emergency admin PIN removed).
 */
export function issuePortalSessionToken(
  scope: 'merchant',
  options: {
    merchantId: string;
    username?: string;
    tokenVersion?: number;
    ttlSeconds?: number;
  }
): string {
  if (scope !== 'merchant' || !options?.merchantId || !options.merchantId.trim()) {
    throw new Error('merchantId is required when issuing a merchant portal session token');
  }

  const secret = getPortalSessionSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl =
    options?.ttlSeconds !== undefined ? options.ttlSeconds : DEFAULT_PORTAL_TOKEN_TTL_SECONDS;

  const claims: PortalSessionClaims = {
    scope: 'merchant',
    merchantId: options.merchantId.trim(),
    ...(options?.username ? { username: options.username.trim() } : {}),
    ...(options?.tokenVersion !== undefined ? { ver: options.tokenVersion } : {}),
    iat: nowSec,
    exp: nowSec + ttl,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigHex = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  return `${payloadB64}.${sigHex}`;
}

/**
 * Verifies a portal session token via timingSafeEqual + expiration check + merchant revocation/suspension check.
 */
export function verifyPortalSessionToken(token: string | undefined): {
  valid: boolean;
  statusCode?: number;
  claims?: PortalSessionClaims;
  error?: string;
} {
  if (!token || typeof token !== 'string') {
    return { valid: false, statusCode: 401, error: 'Missing portal token' };
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, statusCode: 401, error: 'Malformed portal token' };
  }
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) {
    return { valid: false, statusCode: 401, error: 'Malformed portal token' };
  }

  try {
    const secret = getPortalSessionSecret();
    const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
    if (!timingSafeStringEqual(providedSig, expectedSig)) {
      return { valid: false, statusCode: 401, error: 'Invalid portal token signature' };
    }
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as PortalSessionClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
      return { valid: false, statusCode: 401, error: 'Portal session expired' };
    }

    if (decoded.scope !== 'merchant') {
      return {
        valid: false,
        statusCode: 403,
        error: 'Portal tokens are only valid for merchant sessions. Admins must sign in with Google.',
      };
    }

    if (!decoded.merchantId || typeof decoded.merchantId !== 'string' || !decoded.merchantId.trim()) {
      return { valid: false, statusCode: 401, error: 'Merchant token missing merchantId' };
    }
    const record = merchantCredentialsById.get(decoded.merchantId);
    if (record) {
      if (record.disabled) {
        return {
          valid: false,
          statusCode: 403,
          error: 'Forbidden: تم إيقاف حساب هذا المطعم من قِبل الإدارة.',
        };
      }
      if (typeof decoded.ver === 'number' && decoded.ver !== record.tokenVersion) {
        return {
          valid: false,
          statusCode: 401,
          error: 'Unauthorized: تم إعادة تعيين الرمز السري للمطعم، يرجى تسجيل الدخول مجدداً.',
        };
      }
    }

    return { valid: true, claims: decoded };
  } catch {
    return { valid: false, statusCode: 401, error: 'Failed to parse portal token' };
  }
}

/**
 * Assign Super Admin Custom Claim to a specific user (Server-authoritative only)
 */
export async function assignSuperAdminClaim(
  targetUid: string,
  callerUid: string
): Promise<{ success: boolean; uid: string; claims: object }> {
  if (!targetUid || typeof targetUid !== 'string' || !targetUid.trim()) {
    throw new Error('Target UID is required and must be a valid non-empty string');
  }
  if (!callerUid || typeof callerUid !== 'string' || !callerUid.trim()) {
    throw new Error('FORBIDDEN: callerUid is mandatory. Unauthenticated role assignment is prohibited');
  }

  const callerRecord = await adminAuth.getUser(callerUid);
  const callerRole = (callerRecord.customClaims as { role?: string } | undefined)?.role;
  if (callerRole !== 'super_admin') {
    throw new Error('FORBIDDEN: Only an authenticated user with super_admin role can assign administrative privileges');
  }

  const targetRecord = await adminAuth.getUser(targetUid);
  const existingClaims = targetRecord.customClaims || {};

  await adminAuth.setCustomUserClaims(targetUid, {
    ...existingClaims,
    role: 'super_admin',
  });

  const updatedRecord = await adminAuth.getUser(targetUid);
  return {
    success: true,
    uid: targetUid,
    claims: updatedRecord.customClaims || {},
  };
}

/**
 * Isolated Bootstrap Initial Admin Mechanism
 * Strictly requires ADMIN_BOOTSTRAP_SECRET from environment variables (zero hardcoded fallback)
 */
export async function bootstrapSuperAdmin(
  targetUid: string,
  bootstrapSecretKey: string
): Promise<{ success: boolean; uid: string; claims: object }> {
  const serverMasterSecret = (process.env.ADMIN_BOOTSTRAP_SECRET || '').trim();
  if (!serverMasterSecret) {
    throw new Error('CONFIGURATION_ERROR: ADMIN_BOOTSTRAP_SECRET environment variable is not set');
  }
  if (!bootstrapSecretKey || !timingSafeStringEqual(bootstrapSecretKey, serverMasterSecret)) {
    throw new Error('SECURITY VIOLATION: Invalid bootstrap master secret key');
  }
  if (!targetUid || typeof targetUid !== 'string' || !targetUid.trim()) {
    throw new Error('Target UID is required');
  }

  const targetRecord = await adminAuth.getUser(targetUid);
  const existingClaims = targetRecord.customClaims || {};

  await adminAuth.setCustomUserClaims(targetUid, {
    ...existingClaims,
    role: 'super_admin',
  });

  const updatedRecord = await adminAuth.getUser(targetUid);
  return {
    success: true,
    uid: targetUid,
    claims: updatedRecord.customClaims || {},
  };
}

/**
 * Assign Merchant Custom Claim scoped to their specific merchantId
 */
export async function assignMerchantClaim(
  targetUid: string,
  merchantId: string
): Promise<{ success: boolean; uid: string; claims: object }> {
  if (!targetUid || !merchantId) {
    throw new Error('Target UID and merchantId are required');
  }

  await adminAuth.setCustomUserClaims(targetUid, {
    role: 'merchant',
    merchantId,
  });

  const userRecord = await adminAuth.getUser(targetUid);
  return {
    success: true,
    uid: targetUid,
    claims: userRecord.customClaims || {},
  };
}

/**
 * Revoke Custom Claims and optionally revoke active refresh tokens
 */
export async function revokeUserClaims(
  targetUid: string,
  revokeTokens = true
): Promise<{ success: boolean; uid: string }> {
  if (!targetUid) throw new Error('Target UID is required');

  await adminAuth.setCustomUserClaims(targetUid, null);
  if (revokeTokens) {
    await adminAuth.revokeRefreshTokens(targetUid);
  }

  return {
    success: true,
    uid: targetUid,
  };
}

// Cache Google's official Firebase Auth public x509 certificates for RS256 verification
let cachedGoogleCerts: Record<string, string> = {};
let cachedGoogleCertsExpiresAt = 0;

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(cachedGoogleCerts).length > 0 && now < cachedGoogleCertsExpiresAt) {
    return cachedGoogleCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google public certificates (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

/**
 * Cryptographically verifies a Firebase Auth RS256 ID Token against Google's official public x509 certs.
 * Follows Firebase's official third-party JWT verification spec and works even when ADC/service-account
 * IAM credentials are not configured on external hosting (e.g. Render).
 */
async function verifyFirebaseJwtWithGooglePublicCerts(
  token: string,
  expectedProjectId: string
): Promise<Record<string, unknown>> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const certs = await getGoogleSecureTokenCerts();
  let certPem = certs[header.kid];
  if (!certPem) {
    // Force refresh once in case keys just rotated
    cachedGoogleCertsExpiresAt = 0;
    const freshCerts = await getGoogleSecureTokenCerts();
    certPem = freshCerts[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase JWT signing key (kid)');
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const isSignatureValid = crypto.verify('RSA-SHA256', signingInput, certPem, signature);
  if (!isSignatureValid) {
    throw new Error('Invalid Firebase ID token signature');
  }

  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';

  if (!sub || sub.length > 128) {
    throw new Error('Firebase ID token missing valid sub');
  }
  if (exp <= nowSec) {
    throw new Error('Firebase ID token has expired');
  }
  if (iat > nowSec + 300) {
    throw new Error('Firebase ID token iat is in the future');
  }
  if (aud !== expectedProjectId) {
    throw new Error(`Firebase ID token aud mismatch (expected ${expectedProjectId})`);
  }
  if (iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error(`Firebase ID token iss mismatch`);
  }

  return {
    ...payload,
    uid: sub,
  };
}

/**
 * Server-authoritative Firebase ID Token Verification with revocation check
 * and cryptographic Google public-cert fallback when ADC/IAM is unavailable.
 */
export async function verifyAuthToken(
  bearerToken: string,
  checkRevoked = true
): Promise<{
  valid: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  role?: string;
  merchantId?: string;
  error?: string;
}> {
  try {
    if (!bearerToken || typeof bearerToken !== 'string' || !bearerToken.trim()) {
      return { valid: false, error: 'Empty or missing token' };
    }
    const token = bearerToken.startsWith('Bearer ') ? bearerToken.slice(7).trim() : bearerToken.trim();
    if (!token) {
      return { valid: false, error: 'Empty or missing token' };
    }

    let decoded: Record<string, unknown> | null = null;
    if (adminAuth && typeof adminAuth.verifyIdToken === 'function') {
      try {
        decoded = (await adminAuth.verifyIdToken(token, checkRevoked)) as Record<string, unknown>;
      } catch (verifyErr: unknown) {
        const msg = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);
        const isExplicitTokenInvalid =
          msg.includes('auth/id-token-revoked') ||
          msg.includes('auth/user-disabled') ||
          msg.includes('auth/id-token-expired');
        if (isExplicitTokenInvalid) {
          throw verifyErr;
        }
        // Fallback 1: Signature-only verification via Firebase Admin SDK (no IAM revocation call)
        if (checkRevoked) {
          try {
            decoded = (await adminAuth.verifyIdToken(token, false)) as Record<string, unknown>;
          } catch {
            decoded = null;
          }
        }
      }
    }

    // Fallback 2: Direct cryptographic RS256 verification against Google's official x509 public certs
    if (!decoded) {
      decoded = await verifyFirebaseJwtWithGooglePublicCerts(token, firebaseConfig.projectId);
    }

    const email = typeof decoded.email === 'string' ? decoded.email : undefined;
    const emailVerified = Boolean(decoded.email_verified);
    let role = (decoded.role as string) || 'customer';

    if (
      role === 'customer' &&
      email &&
      emailVerified &&
      ADMIN_EMAIL_ALLOWLIST.includes(email.toLowerCase())
    ) {
      role = 'super_admin';
    }

    return {
      valid: true,
      uid: String(decoded.uid || decoded.sub || ''),
      email,
      emailVerified,
      role,
      merchantId: decoded.merchantId as string | undefined,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return { valid: false, error: errorMsg };
  }
}

export interface ResolvedCaller {
  authenticated: boolean;
  role: 'super_admin' | 'ops_admin' | 'founder_admin' | 'merchant' | 'customer' | 'anonymous';
  uid?: string;
  email?: string;
  merchantId?: string;
  username?: string;
  viaPortalToken?: boolean;
  tokenError?: string;
  tokenStatusCode?: number;
}

/**
 * Resolves caller identity strictly from signed x-portal-token header or Firebase Bearer ID Token.
 * NEVER trusts merchantId from query, body, or unsigned headers.
 * Checks Firebase Bearer token as well so a stale or merchant x-portal-token never blocks a verified Google Admin.
 */
export async function resolveCallerIdentity(req: express.Request): Promise<ResolvedCaller> {
  const authHeader = req.headers.authorization;
  let firebaseCaller: ResolvedCaller | null = null;
  let firebaseTokenError: string | undefined;

  if (authHeader) {
    const fb = await verifyAuthToken(authHeader, true);
    if (fb.valid && fb.uid) {
      const normalizedRole =
        fb.role === 'super_admin' || fb.role === 'ops_admin' || fb.role === 'founder_admin'
          ? fb.role
          : fb.role === 'merchant'
            ? 'merchant'
            : 'customer';
      firebaseCaller = {
        authenticated: true,
        role: normalizedRole,
        uid: fb.uid,
        email: fb.email,
        merchantId: fb.merchantId,
      };
      // Verified Firebase Admin always takes precedence over any stale/merchant portal token
      if (
        normalizedRole === 'super_admin' ||
        normalizedRole === 'ops_admin' ||
        normalizedRole === 'founder_admin'
      ) {
        return firebaseCaller;
      }
    } else if (fb.error) {
      firebaseTokenError = fb.error;
    }
  }

  const portalHeader = req.headers['x-portal-token'];
  const portalTokenStr = Array.isArray(portalHeader) ? portalHeader[0] : portalHeader;
  if (portalTokenStr) {
    const portalResult = verifyPortalSessionToken(portalTokenStr);
    if (portalResult.valid && portalResult.claims && portalResult.claims.scope === 'merchant') {
      return {
        authenticated: true,
        role: 'merchant',
        uid: `merchant:${portalResult.claims.merchantId}`,
        merchantId: portalResult.claims.merchantId,
        username: portalResult.claims.username,
        viaPortalToken: true,
      };
    }
    if (firebaseCaller) {
      return firebaseCaller;
    }
    return {
      authenticated: false,
      role: 'anonymous',
      tokenError: portalResult.error || 'Invalid or expired portal token',
      tokenStatusCode: portalResult.statusCode || 401,
    };
  }

  if (firebaseCaller) {
    return firebaseCaller;
  }

  return {
    authenticated: false,
    role: 'anonymous',
    ...(firebaseTokenError ? { tokenError: firebaseTokenError, tokenStatusCode: 401 } : {}),
  };
}

/**
 * Express middleware: Require verified Super Admin (Firebase Admin claim/allowlist OR Admin Portal Session Token)
 */
export async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const caller = await resolveCallerIdentity(req);
    if (!caller.authenticated) {
      return res.status(caller.tokenStatusCode || 401).json({
        success: false,
        error:
          caller.tokenError ||
          'انتهت جلسة الدخول الإدارية أو لم يتم التحقق منها. يرجى تسجيل الدخول بحساب Google للمشرف ثم المحاولة مجدداً.',
      });
    }
    if (
      caller.role !== 'super_admin' &&
      caller.role !== 'ops_admin' &&
      caller.role !== 'founder_admin'
    ) {
      return res.status(403).json({
        success: false,
        error: 'هذا الإجراء مخصص لحساب الإدارة العليا فقط.',
      });
    }
    (req as express.Request & { caller?: ResolvedCaller }).caller = caller;
    return next();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Authentication check failed';
    return res.status(500).json({ success: false, error: msg });
  }
}

/**
 * Express middleware: Require verified Merchant (with authoritative merchantId in token) or Admin
 */
export async function requireMerchantOrAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const caller = await resolveCallerIdentity(req);
    if (!caller.authenticated) {
      return res.status(caller.tokenStatusCode || 401).json({
        success: false,
        error: caller.tokenError || 'Unauthorized: Merchant or Admin authentication required',
      });
    }
    if (
      caller.role !== 'merchant' &&
      caller.role !== 'super_admin' &&
      caller.role !== 'ops_admin' &&
      caller.role !== 'founder_admin'
    ) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Merchant or Admin privileges required',
      });
    }
    if (caller.role === 'merchant' && !caller.merchantId) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Merchant token must include authoritative merchantId',
      });
    }
    (req as express.Request & { caller?: ResolvedCaller }).caller = caller;
    return next();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Authentication check failed';
    return res.status(500).json({ success: false, error: msg });
  }
}
