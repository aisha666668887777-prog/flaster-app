import { auth } from './config';

const MERCHANT_PORTAL_TOKEN_KEY = 'flaster_merchant_portal_token_v1';

// Load persisted 90-day merchant token on boot (if restaurant checked "Stay signed in on this device")
let inMemoryPortalToken: string | null = (() => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(MERCHANT_PORTAL_TOKEN_KEY);
      if (saved && saved.includes('.')) return saved;
    }
  } catch {
    // ignore
  }
  return null;
})();

export function setPortalSessionToken(token: string | null, persistOnDevice = true): void {
  inMemoryPortalToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (window.sessionStorage) {
        window.sessionStorage.removeItem('flaster_portal_token');
      }
      if (window.localStorage) {
        if (token && persistOnDevice) {
          window.localStorage.setItem(MERCHANT_PORTAL_TOKEN_KEY, token);
        } else {
          window.localStorage.removeItem(MERCHANT_PORTAL_TOKEN_KEY);
        }
      }
    }
  } catch {
    // Ignore storage cleanup restrictions
  }
}

export function clearPersistedPortalSessionToken(): void {
  setPortalSessionToken(null, false);
}

export function getPortalSessionToken(): string | null {
  return inMemoryPortalToken;
}

export async function getAuthHeaders(customerId?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
  } catch (err) {
    console.warn(
      '[AuthHeaders] Failed to read Firebase ID token:',
      err instanceof Error ? err.message : err
    );
  }

  const portalToken = getPortalSessionToken();
  if (portalToken) {
    headers['x-portal-token'] = portalToken;
  }

  if (customerId) {
    headers['x-customer-id'] = customerId;
  }

  return headers;
}
