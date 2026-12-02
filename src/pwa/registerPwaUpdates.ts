import { registerSW } from 'virtual:pwa-register';
import { APP_BUILD_ID, APP_VERSION } from './appVersion';

export interface PwaUpdateState {
  updateAvailable: boolean;
  isUpdating: boolean;
  latestVersion?: string;
}

type Listener = (state: PwaUpdateState) => void;

const RELOAD_GUARD_KEY = 'flaster_pwa_last_reload_ts';
const RELOAD_COOLDOWN_MS = 8_000;
const UPDATE_CHECK_THROTTLE_MS = 30_000;
const PERIODIC_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

let initialized = false;
let userRequestedUpdate = false;
let activeRegistration: ServiceWorkerRegistration | null = null;
let state: PwaUpdateState = {
  updateAvailable: false,
  isUpdating: false,
};
const listeners = new Set<Listener>();
let triggerUpdateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let lastUpdateCheckTs = 0;

function emit() {
  for (const listener of listeners) {
    listener({ ...state });
  }
}

function setState(partial: Partial<PwaUpdateState>) {
  state = { ...state, ...partial };
  emit();
}

export function subscribePwaUpdate(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

function canSafelyReload(): boolean {
  try {
    const lastReloadRaw = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (lastReloadRaw) {
      const elapsed = Date.now() - Number(lastReloadRaw);
      if (Number.isFinite(elapsed) && elapsed < RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
  } catch {
    // Ignore storage access errors in restricted modes
  }
  return true;
}

function performSafeReload() {
  if (!canSafelyReload()) {
    return;
  }
  try {
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
  window.location.reload();
}

/**
 * Called ONLY when the user explicitly taps the Update button in the friendly banner.
 * Sends SKIP_WAITING to the waiting service worker (keeping Web Push subscriptions intact)
 * and reloads once the new worker takes control.
 */
export async function applyPwaUpdateNow(): Promise<void> {
  if (state.isUpdating) return;
  userRequestedUpdate = true;
  setState({ isUpdating: true });

  try {
    if (activeRegistration?.waiting) {
      activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    if (triggerUpdateFn) {
      await triggerUpdateFn(true);
    }
  } catch {
    // Fall back to direct reload below
  }

  // Fallback reload in case waiting SW already activated or /api/version detected a new build
  window.setTimeout(() => {
    performSafeReload();
  }, 600);
}

/**
 * Fallback version check against /api/version (never cached) so iOS/Android standalone PWAs
 * still detect a new Render deployment even if the browser deferred checking sw.js.
 */
async function checkServerVersionFallback(): Promise<{ hasNewer: boolean; version: string }> {
  if (!navigator.onLine) return { hasNewer: false, version: APP_VERSION };
  try {
    const res = await fetch(`/api/version?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return { hasNewer: false, version: APP_VERSION };
    const data = (await res.json()) as {
      success?: boolean;
      version?: string;
      buildId?: string;
    };
    if (!data?.success || !data.buildId) return { hasNewer: false, version: APP_VERSION };

    // Only treat as a newer build when both sides carry a real buildId and they differ
    if (data.buildId !== APP_BUILD_ID && data.buildId !== APP_VERSION) {
      if (activeRegistration) {
        activeRegistration.update().catch(() => {
          // ignore
        });
      }
      setState({
        updateAvailable: true,
        isUpdating: false,
        latestVersion: data.version,
      });
      return { hasNewer: true, version: data.version || APP_VERSION };
    }
    return { hasNewer: false, version: data.version || APP_VERSION };
  } catch {
    return { hasNewer: false, version: APP_VERSION };
  }
}

/**
 * Triggered when the user taps the footer version badge (e.g. v1.5.0).
 * Checks both the service worker and /api/version without ever clearing auth/localStorage.
 */
export async function checkForUpdatesManually(): Promise<{
  status: 'update_found' | 'up_to_date' | 'offline';
  version: string;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline', version: APP_VERSION };
  }
  try {
    if (activeRegistration) {
      await activeRegistration.update().catch(() => {});
      if (activeRegistration.waiting) {
        setState({ updateAvailable: true, isUpdating: false });
        return { status: 'update_found', version: state.latestVersion || APP_VERSION };
      }
    }
    const serverCheck = await checkServerVersionFallback();
    if (serverCheck.hasNewer || state.updateAvailable) {
      return { status: 'update_found', version: serverCheck.version };
    }
    return { status: 'up_to_date', version: serverCheck.version || APP_VERSION };
  } catch {
    return { status: 'up_to_date', version: APP_VERSION };
  }
}

/**
 * Unregister any leftover legacy `/service-worker.js` registrations (NEVER touches `/sw.js`
 * or active Web Push subscriptions) and purge obsolete `flaster-pwa-cache-*` caches.
 */
async function cleanupLegacyServiceWorkers(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map((reg) => {
        const scriptUrl =
          reg.active?.scriptURL ||
          reg.waiting?.scriptURL ||
          reg.installing?.scriptURL ||
          '';
        if (scriptUrl.includes('/service-worker.js')) {
          return reg.unregister();
        }
        return Promise.resolve(false);
      })
    );
  } catch {
    // Ignore getRegistrations errors
  }

  try {
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith('flaster-pwa-cache'))
          .map((name) => caches.delete(name))
      );
    }
  } catch {
    // Ignore cache cleanup errors
  }
}

export function initPwaUpdates(): void {
  if (initialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  initialized = true;

  // Run legacy SW cleanup asynchronously without blocking initial render
  void cleanupLegacyServiceWorkers();

  let controllerReloadTriggered = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Never interrupt the user mid-checkout or mid-form with an unrequested reload.
    // Only reload automatically if the user explicitly tapped the Update button!
    if (!userRequestedUpdate || controllerReloadTriggered) {
      return;
    }
    controllerReloadTriggered = true;
    performSafeReload();
  });

  // Listen for migration completion message from legacy /service-worker.js (show banner, never interrupt)
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'FLASTER_LEGACY_SW_CLEANED') {
      setState({ updateAvailable: true, isUpdating: false });
    }
  });

  // Register Workbox Service Worker generated by vite-plugin-pwa (/sw.js) in prompt mode
  triggerUpdateFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      // New service worker is installed and waiting — show friendly banner without interrupting user
      setState({ updateAvailable: true, isUpdating: false });
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      activeRegistration = registration;

      // If a waiting worker already exists when the app opens, show the banner immediately
      if (registration.waiting) {
        setState({ updateAvailable: true, isUpdating: false });
      }

      const checkForUpdate = (force = false) => {
        if (!navigator.onLine) return;
        const now = Date.now();
        if (!force && now - lastUpdateCheckTs < UPDATE_CHECK_THROTTLE_MS) {
          return;
        }
        lastUpdateCheckTs = now;
        registration.update().catch(() => {
          // Ignore transient offline/network update errors
        });
        void checkServerVersionFallback();
      };

      // Check immediately when the app opens
      checkForUpdate(true);

      // Re-check whenever standalone PWA returns to foreground
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });

      window.addEventListener('focus', () => {
        checkForUpdate();
      });

      // iOS Safari bfcache restoration event
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
          checkForUpdate(true);
        }
      });

      // Re-check as soon as connectivity returns
      window.addEventListener('online', () => {
        checkForUpdate(true);
      });

      // Periodic background check every 30 minutes while open
      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          checkForUpdate(true);
        }
      }, PERIODIC_CHECK_INTERVAL_MS);
    },
    onRegisterError(error) {
      console.warn('[PWA] Service Worker registration error:', error);
    },
  });
}
