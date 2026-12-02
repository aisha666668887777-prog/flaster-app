import { auth } from '../firebase/config';

export type FlasterAnalyticsEvent =
  | 'session_start'
  | 'sign_up_completed'
  | 'email_verified'
  | 'sign_in'
  | 'sign_out'
  | 'restaurant_viewed'
  | 'item_viewed'
  | 'search_used'
  | 'add_to_cart'
  | 'checkout_started'
  | 'order_placed'
  | 'order_cancelled';

export interface TrackEventOptions {
  visitorId?: string;
  userId?: string;
  merchantId?: string;
  merchantName?: string;
  itemId?: string;
  itemTitle?: string;
  searchTerm?: string;
  hadResults?: boolean;
}

const ANON_VISITOR_KEY = 'flaster_anon_visitor_id';

function getOrCreateAnonVisitorId(): string {
  try {
    const existing = localStorage.getItem(ANON_VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `anon_${crypto.randomUUID()}`
        : `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(ANON_VISITOR_KEY, generated);
    return generated;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Sends a privacy-safe event to BOTH:
 * 1) Google Analytics 4 (`window.gtag`), and
 * 2) Flaster's aggregated daily counter API (`POST /api/analytics/track`).
 *
 * Strictly zero PII (never sends email, phone, name, or browser fingerprint).
 */
export function trackAnalyticsEvent(
  event: FlasterAnalyticsEvent,
  options: TrackEventOptions = {}
): void {
  try {
    // 1) Forward to Google Analytics 4 as a custom event
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      const gaParams: Record<string, string | number | boolean> = {};
      if (options.merchantId) gaParams.merchant_id = options.merchantId;
      if (options.merchantName) gaParams.merchant_name = options.merchantName.slice(0, 60);
      if (options.itemId) gaParams.item_id = options.itemId;
      if (options.itemTitle) gaParams.item_title = options.itemTitle.slice(0, 60);
      if (options.searchTerm) gaParams.search_term = options.searchTerm.slice(0, 50);
      if (typeof options.hadResults === 'boolean') gaParams.had_results = options.hadResults;
      window.gtag('event', event, gaParams);
    }

    // 2) Send to Flaster server daily aggregator (non-blocking, fire-and-forget)
    const visitorId =
      options.visitorId || options.userId || auth.currentUser?.uid || getOrCreateAnonVisitorId();
    const payload = {
      event,
      visitorId,
      ...(options.merchantId ? { merchantId: options.merchantId } : {}),
      ...(options.merchantName ? { merchantName: options.merchantName.slice(0, 80) } : {}),
      ...(options.itemId ? { itemId: options.itemId } : {}),
      ...(options.itemTitle ? { itemTitle: options.itemTitle.slice(0, 80) } : {}),
      ...(options.searchTerm ? { searchTerm: options.searchTerm.slice(0, 50) } : {}),
      ...(typeof options.hadResults === 'boolean' ? { hadResults: options.hadResults } : {}),
    };

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && event === 'sign_out') {
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      navigator.sendBeacon('/api/analytics/track', blob);
      return;
    }

    void fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Never disrupt customer experience if analytics request fails
    });
  } catch {
    // Silent safe guard
  }
}
