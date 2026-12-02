import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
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
precacheAndRoute(self.__WB_MANIFEST || []);

// Activate updated service workers promptly
swSelf.addEventListener('install', () => {
  void swSelf.skipWaiting();
});

swSelf.addEventListener('activate', (event: { waitUntil: (p: Promise<unknown>) => void }) => {
  event.waitUntil(swSelf.clients.claim());
});

// Never cache live backend API routes
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// Never cache Firebase Auth or Firestore live API calls
registerRoute(
  /^https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com\/.*/i,
  new NetworkOnly()
);

// Same-origin images & icons: fast load with background refresh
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

// Google Fonts caching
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

// SPA Navigation fallback for offline resilience (excluding API & verification paths)
try {
  const navHandler = createHandlerBoundToURL('/index.html');
  registerRoute(
    new NavigationRoute(navHandler, {
      denylist: [
        /^\/__cookie_check/,
        /^\/api\//,
        /^\/sitemap\.xml/,
        /^\/robots\.txt/,
        /^\/google.*\.html/,
      ],
    })
  );
} catch {
  // In dev mode without precached /index.html, let normal navigation pass through
}

/**
 * Web Push Notification Handler (Restaurant New Order Alerts)
 * Displays an OS-level notification with sound/vibration even when the browser tab is closed,
 * and notifies any open restaurant dashboard windows to play the live order chime.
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
