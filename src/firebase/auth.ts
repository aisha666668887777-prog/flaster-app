import {
  signInAnonymously,
  signInWithPopup,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
  signOut as fbSignOut,
  onAuthStateChanged,
  linkWithPopup,
  User as FirebaseUser,
  IdTokenResult,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './config';
import { AppUser, UserRole } from '../types';
import { ADMIN_EMAIL_ALLOWLIST } from '../config/platformConfig';

function createGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

let recaptchaVerifierInstance: RecaptchaVerifier | null = null;

/**
 * Strict client-side admin check: relies ONLY on Firebase Auth currentUser
 * with verified email (or verified Firebase admin claims). NEVER trusts localStorage profiles.
 */
export function isVerifiedFirebaseAdminUser(user: AppUser | null | undefined): boolean {
  if (!user || user.isAnonymous) return false;
  if (user.isAdmin) return true;
  return Boolean(
    user.email &&
      user.emailVerified === true &&
      ADMIN_EMAIL_ALLOWLIST.includes(user.email.toLowerCase())
  );
}

/**
 * Clears all locally stored customer/merchant session, wallet, cart, and profile data
 * without touching the Service Worker or Web Push notification subscription.
 */
export function clearLocalUserSessionStorage(): void {
  if (typeof window === 'undefined') return;

  const userLocalPrefixes = [
    'flaster_wallet_',
    'flaster_loyalty_',
    'flaster_customer_',
    'flaster_profile',
    'flaster_user_',
    'flaster_cart',
    'flaster_favorites',
    'flaster_orders',
    'flaster_pending_',
    'flaster_portal_',
  ];

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && userLocalPrefixes.some((prefix) => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted storage errors
  }

  try {
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key !== 'flaster_pwa_last_reload_ts') {
        sessionKeysToRemove.push(key);
      }
    }
    for (const key of sessionKeysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted storage errors
  }
}

/**
 * Checks if a user is an authorized administrator via custom claims,
 * verified bootstrapped admin email, or Firestore /admins/{uid} document.
 */
export async function checkIsUserAdmin(user: FirebaseUser): Promise<boolean> {
  try {
    const tokenResult = await user.getIdTokenResult();
    if (
      tokenResult.claims.role === 'super_admin' ||
      tokenResult.claims.role === 'ops_admin' ||
      tokenResult.claims.role === 'founder_admin' ||
      tokenResult.claims.admin === true
    ) {
      return true;
    }

    if (
      user.email &&
      user.emailVerified === true &&
      ADMIN_EMAIL_ALLOWLIST.includes(user.email.toLowerCase())
    ) {
      return true;
    }

    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      return true;
    }
  } catch {
    // Fallback to verified email allowlist check only if Firestore read is offline
    if (
      user.email &&
      user.emailVerified === true &&
      ADMIN_EMAIL_ALLOWLIST.includes(user.email.toLowerCase())
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts and maps Firebase User to Application User with role and admin flag
 */
export async function mapFirebaseUser(user: FirebaseUser | null): Promise<AppUser | null> {
  if (!user) return null;

  let role: UserRole = 'customer';
  let merchantId: string | undefined = undefined;
  let isAdmin = false;

  try {
    const tokenResult: IdTokenResult = await user.getIdTokenResult();
    role = (tokenResult.claims.role as UserRole) || 'customer';
    merchantId = tokenResult.claims.merchantId as string | undefined;
    isAdmin = await checkIsUserAdmin(user);
    if (isAdmin && role === 'customer') {
      role = 'super_admin';
    }
  } catch {
    if (
      user.email &&
      user.emailVerified === true &&
      ADMIN_EMAIL_ALLOWLIST.includes(user.email.toLowerCase())
    ) {
      isAdmin = true;
      role = 'super_admin';
    }
  }

  return {
    uid: user.uid,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName,
    phone: user.phoneNumber,
    isAnonymous: user.isAnonymous,
    role,
    isAdmin,
    merchantId,
  };
}

/**
 * Initializes invisible reCAPTCHA verifier for Firebase Phone Auth (SMS OTP)
 */
export function initPhoneRecaptcha(containerId: string): RecaptchaVerifier {
  if (recaptchaVerifierInstance) {
    try {
      recaptchaVerifierInstance.clear();
    } catch {
      // ignore cleanup error
    }
    recaptchaVerifierInstance = null;
  }

  recaptchaVerifierInstance = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
  return recaptchaVerifierInstance;
}

/**
 * Sends SMS OTP via Firebase Phone Auth
 */
export async function sendFirebasePhoneOtp(
  phoneE164: string,
  containerId: string
): Promise<ConfirmationResult> {
  const verifier = initPhoneRecaptcha(containerId);
  return await signInWithPhoneNumber(auth, phoneE164, verifier);
}

/**
 * Anonymous sign-in for guest browsing
 */
export async function signInAsGuest(): Promise<AppUser> {
  const cred = await signInAnonymously(auth);
  const appUser = await mapFirebaseUser(cred.user);
  if (!appUser) throw new Error('Failed to initialize guest session');
  return appUser;
}

/**
 * Google Sign-In for customers, store merchants, and platform admins.
 * Always forces Google's account chooser (prompt: 'select_account') so users can switch accounts.
 */
export async function signInWithGoogle(): Promise<AppUser> {
  if (auth.currentUser) {
    try {
      await fbSignOut(auth);
    } catch {
      // continue to fresh Google account chooser
    }
  }
  const provider = createGoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  const appUser = await mapFirebaseUser(cred.user);
  if (!appUser) throw new Error('Failed to sign in with Google');
  return appUser;
}

/**
 * Link an anonymous guest account with Google credentials
 */
export async function linkGuestWithGoogle(): Promise<AppUser> {
  if (!auth.currentUser) throw new Error('No active user to link');
  if (!auth.currentUser.isAnonymous) {
    throw new Error('Current user is not anonymous');
  }
  const provider = createGoogleAuthProvider();
  const cred = await linkWithPopup(auth.currentUser, provider);
  const appUser = await mapFirebaseUser(cred.user);
  if (!appUser) throw new Error('Failed to link account');
  return appUser;
}

/**
 * Fully sign out current Firebase session and clean up auth helpers
 */
export async function signOutUser(): Promise<void> {
  if (recaptchaVerifierInstance) {
    try {
      recaptchaVerifierInstance.clear();
    } catch {
      // ignore
    }
    recaptchaVerifierInstance = null;
  }
  await fbSignOut(auth);
}

/**
 * Subscribe to authentication state changes
 */
export function onAuthChange(callback: (user: AppUser | null) => void): () => void {
  return onAuthStateChanged(auth, async (firebaseUser) => {
    try {
      const appUser = await mapFirebaseUser(firebaseUser);
      callback(appUser);
    } catch {
      callback(null);
    }
  });
}
