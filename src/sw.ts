import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

interface PushEventLike extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface NotificationClickEventLike extends Event {
  notification: Notification & { data?: { url?: string; orderCode?: string } };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface WindowClientLike {
  url: string;
  focus: () => Promise<WindowClientLike>;
  navigate?: (url: string) => Promise<WindowClientLike | null>;
  postMessage: (message: unknown) => void;
}

interface SwGlobalScopeLike {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  location: Location;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
    matchAll: (options?: { type?: string; includeUncontrolled?: boolean }) => Promise<WindowClientLike[]>;
    openWindow: (url: string) => Promise<WindowClientLike | null>;
  };
  registration: ServiceWorkerRegistration;
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

declare const self: SwGlobalScopeLike;

const swSelf = self;

cleanupOutdatedCaches();
// Precache ONLY hashed JS/CSS build assets and static icons (never index.html, manifest, or APIs)
precacheAndRoute(self.__WB_MANIFEST || []);

/**
 * Controlled PWA Update Activation:
 * Do NOT skipWaiting() automatically inside install so we never interrupt checkout or active forms.
 * Activate immediately when the user taps "Update" in the update banner (SKIP_WAITING message).
 */
swSelf.addEventListener('message', (event: { data?: { type?: string } }) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void swSelf.skipWaiting();
  }
});

swSelf.addEventListener('activate', (event: { waitUntil: (p: Promise<unknown>) => void }) => {
  event.waitUntil(
    (async () => {
      cleanupOutdatedCaches();
      await swSelf.clients.claim();
    })()
  );
});

// 1. NEVER cache any request carrying authentication headers (Bearer tokens or portal tokens)
registerRoute(
  ({ request }) =>
    request.headers.has('authorization') || request.headers.has('x-portal-token'),
  new NetworkOnly()
);

// 2. NEVER cache live backend API routes
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// 3. NEVER cache index.html, HTML navigations, service worker, manifest, or version.json
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/sw.js' ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/version.json',
  new NetworkOnly()
);

// 4. NEVER cache Firebase Auth, Firestore, Google Accounts, or Installations live calls
registerRoute(
  /^https:\/\/(firestore|identitytoolkit|securetoken|firebaseinstallations)\.googleapis\.com\/.*/i,
  new NetworkOnly()
);
registerRoute(
  /^https:\/\/(accounts\.google\.com|.*\.firebaseio\.com|.*\.firebaseapp\.com)\/.*/i,
  new NetworkOnly()
);

// 5. Long-term immutable cache for hashed JS/CSS build assets under /assets/
registerRoute(
  ({ request, url }) =>
    url.origin === swSelf.location.origin &&
    url.pathname.startsWith('/assets/') &&
    (request.destination === 'script' || request.destination === 'style'),
  new CacheFirst({
    cacheName: 'flaster-hashed-assets-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [200] }),
    ],
  })
);

// 6. Same-origin images & icons: fast load with background refresh
registerRoute(
  ({ request, url }) => request.destination === 'image' && url.origin === swSelf.location.origin,
  new StaleWhileRevalidate({
    cacheName: 'flaster-images-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

// 7. Google Fonts caching
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

/**
 * Web Push Notification Handler (Restaurant New Order Alerts)
 * Preserved across all Service Worker updates — displays OS-level notification
 * with sound/vibration even when the browser tab is closed, and notifies open
 * restaurant dashboard windows to play the live order chime.
 */
swSelf.addEventListener('push', (event: PushEventLike) => {
  let payload: {
    title?: string;
    body?: string;
    url?: string;
    tag?: string;
    orderCode?: string;
    vibrate?: number[];
    requireInteraction?: boolean;
    silent?: boolean;
  } = {};

  if (event.data) {
    try {
      payload = (event.data.json() || {}) as typeof payload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || '🔔 طلب جديد في فلاستر | New Order';
  const body =
    payload.body ||
    'وصل طلب جديد لمتجرك — اضغط لفتح لوحة الطلبات الآن.';
  const targetUrl = payload.url || '/merchant-orders';

  const notificationOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body,
    icon: '/pwa-192x192.png?v=3',
    badge: '/pwa-192x192.png?v=3',
    tag: payload.tag || `flaster-order-${Date.now()}`,
    renotify: true,
    requireInteraction: payload.requireInteraction !== false,
    silent: payload.silent === true ? true : false,
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [300, 120, 300, 120, 450],
    data: {
      url: targetUrl,
      orderCode: payload.orderCode || '',
    },
  };

  event.waitUntil(
    (async () => {
      await swSelf.registration.showNotification(title, notificationOptions);

      // Alert any open Flaster windows so the restaurant dashboard rings immediately
      const windowClients = await swSelf.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        client.postMessage({
          type: 'FLASTER_NEW_ORDER_PUSH',
          payload,
        });
      }
    })()
  );
});

/**
 * Tapping the Push Notification opens or focuses the restaurant's live orders dashboard
 */
swSelf.addEventListener('notificationclick', (event: NotificationClickEventLike) => {
  event.notification.close();
  const targetPath = event.notification.data?.url || '/merchant-orders';
  const targetUrl = new URL(targetPath, swSelf.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await swSelf.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(swSelf.location.origin)) {
          await client.focus();
          if (typeof client.navigate === 'function' && !client.url.includes('/merchant-orders')) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Keep focused window
            }
          }
          return;
        }
      }

      await swSelf.clients.openWindow(targetUrl);
    })()
  );
});
