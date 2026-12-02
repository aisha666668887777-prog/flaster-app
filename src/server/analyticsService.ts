import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore } from './adminAuth.ts';
import { getAllServerOrdersSnapshot } from './orderService.ts';
import { getAllMerchantPartners } from './financeService.ts';

/**
 * Privacy-First Aggregated Customer Insights Service
 *
 * Design goals:
 * - Zero PII stored in analytics (NO emails, NO phone numbers, NO names, NO IP/fingerprinting).
 * - Uses 1 aggregated Firestore document per day (`analytics_daily/{YYYY-MM-DD}`) to stay comfortably
 *   within Firebase Spark free-tier write quotas.
 * - Counts unique visitors using a one-way daily salted hash of either Firebase uid or an anonymous
 *   random session ID generated client-side.
 */

export const ALLOWED_ANALYTICS_EVENTS = new Set([
  'session_start',
  'sign_up_completed',
  'email_verified',
  'sign_in',
  'sign_out',
  'restaurant_viewed',
  'item_viewed',
  'search_used',
  'add_to_cart',
  'checkout_started',
  'order_placed',
  'order_cancelled',
] as const);

export type AnalyticsEventName =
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

export interface TrackEventInput {
  event: string;
  visitorId?: string;
  merchantId?: string;
  merchantName?: string;
  itemId?: string;
  itemTitle?: string;
  searchTerm?: string;
  hadResults?: boolean;
}

interface DailyAnalyticsDoc {
  date: string;
  events: Record<string, number>;
  hours: Record<string, number>;
  restaurantsViewed: Record<string, number>;
  restaurantNames: Record<string, string>;
  itemsViewed: Record<string, number>;
  itemNames: Record<string, string>;
  searches: Record<string, number>;
  zeroResultSearches: Record<string, number>;
  uniqueVisitors: number;
  updatedAt: string;
}

// Local memory cache so analytics keep working smoothly even when Firestore Admin creds aren't set locally
const memoryDailyStore = new Map<string, DailyAnalyticsDoc>();
const memoryDailyVisitors = new Map<string, Set<string>>();

function getUaeDateParts(now = new Date()): { dateStr: string; hourStr: string } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || now.toISOString().slice(0, 4);
  const month = parts.find((p) => p.type === 'month')?.value || now.toISOString().slice(5, 7);
  const day = parts.find((p) => p.type === 'day')?.value || now.toISOString().slice(8, 10);
  let hour = parts.find((p) => p.type === 'hour')?.value || '00';
  if (hour === '24') hour = '00';
  return { dateStr: `${year}-${month}-${day}`, hourStr: hour.padStart(2, '0') };
}

function getPastDateStrings(days: number): string[] {
  const result: string[] = [];
  const now = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    result.push(getUaeDateParts(d).dateStr);
  }
  return result;
}

function sanitizeMapKey(raw: string, maxLen = 60): string {
  // Firestore field paths forbid '.', '/', '[', ']', '*', '`', and leading/trailing whitespace
  return raw
    .trim()
    .toLowerCase()
    .replace(/[./[\]*`~#$]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, maxLen)
    .trim();
}

function sanitizeLabel(raw: string, maxLen = 80): string {
  // Strip anything looking like an email or long digit phone number so PII never enters analytics
  return raw
    .trim()
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted]')
    .replace(/\+?\d[\d\s-]{6,}/g, '[redacted]')
    .slice(0, maxLen);
}

function hashVisitorForDay(dateStr: string, rawVisitorId: string): string {
  const secret = (process.env.PORTAL_SESSION_SECRET || 'flaster-analytics-salt').slice(0, 32);
  return crypto
    .createHash('sha256')
    .update(`${dateStr}:${secret}:${rawVisitorId.slice(0, 128)}`)
    .digest('hex')
    .slice(0, 20);
}

function getOrCreateMemoryDay(dateStr: string): DailyAnalyticsDoc {
  let doc = memoryDailyStore.get(dateStr);
  if (!doc) {
    doc = {
      date: dateStr,
      events: {},
      hours: {},
      restaurantsViewed: {},
      restaurantNames: {},
      itemsViewed: {},
      itemNames: {},
      searches: {},
      zeroResultSearches: {},
      uniqueVisitors: 0,
      updatedAt: new Date().toISOString(),
    };
    memoryDailyStore.set(dateStr, doc);
  }
  return doc;
}

export async function recordAnalyticsEvent(input: TrackEventInput): Promise<{ recorded: boolean }> {
  const event = String(input.event || '').trim() as AnalyticsEventName;
  if (!ALLOWED_ANALYTICS_EVENTS.has(event)) {
    return { recorded: false };
  }

  const { dateStr, hourStr } = getUaeDateParts();
  const nowIso = new Date().toISOString();

  // Deduplicate unique visitor per day using one-way hash
  let isNewDailyVisitor = false;
  let visitorHash: string | null = null;
  if (input.visitorId && typeof input.visitorId === 'string' && input.visitorId.trim().length >= 4) {
    visitorHash = hashVisitorForDay(dateStr, input.visitorId.trim());
    let seenSet = memoryDailyVisitors.get(dateStr);
    if (!seenSet) {
      seenSet = new Set<string>();
      memoryDailyVisitors.set(dateStr, seenSet);
      // Prune old days from memory
      if (memoryDailyVisitors.size > 7) {
        const oldestKey = memoryDailyVisitors.keys().next().value;
        if (oldestKey) memoryDailyVisitors.delete(oldestKey);
      }
    }
    if (!seenSet.has(visitorHash)) {
      seenSet.add(visitorHash);
      isNewDailyVisitor = true;
    }
  }

  // Update in-memory aggregate immediately
  const memDoc = getOrCreateMemoryDay(dateStr);
  memDoc.events[event] = (memDoc.events[event] || 0) + 1;
  memDoc.hours[hourStr] = (memDoc.hours[hourStr] || 0) + 1;
  if (isNewDailyVisitor) {
    memDoc.uniqueVisitors += 1;
  }

  const merchantKey = input.merchantId ? sanitizeMapKey(input.merchantId, 64) : '';
  const merchantLabel = input.merchantName ? sanitizeLabel(input.merchantName, 80) : '';
  if (event === 'restaurant_viewed' && merchantKey) {
    memDoc.restaurantsViewed[merchantKey] = (memDoc.restaurantsViewed[merchantKey] || 0) + 1;
    if (merchantLabel) memDoc.restaurantNames[merchantKey] = merchantLabel;
  }

  const itemKey = input.itemId ? sanitizeMapKey(input.itemId, 64) : '';
  const itemLabel = input.itemTitle ? sanitizeLabel(input.itemTitle, 80) : '';
  if (event === 'item_viewed' && itemKey) {
    memDoc.itemsViewed[itemKey] = (memDoc.itemsViewed[itemKey] || 0) + 1;
    if (itemLabel) memDoc.itemNames[itemKey] = itemLabel;
  }

  const searchKey = input.searchTerm ? sanitizeMapKey(sanitizeLabel(input.searchTerm, 50), 50) : '';
  if (event === 'search_used' && searchKey && searchKey.length >= 2) {
    memDoc.searches[searchKey] = (memDoc.searches[searchKey] || 0) + 1;
    if (input.hadResults === false) {
      memDoc.zeroResultSearches[searchKey] = (memDoc.zeroResultSearches[searchKey] || 0) + 1;
    }
  }
  memDoc.updatedAt = nowIso;

  // Persist aggregated increment to Firestore (1 write per event to 1 daily doc; 0 raw event docs)
  try {
    const adminDb = getAdminFirestore();
    if (adminDb) {
      const dayRef = adminDb.collection('analytics_daily').doc(dateStr);

      let incrementUniqueInDb = false;
      if (isNewDailyVisitor && visitorHash) {
        const visitorRef = dayRef.collection('visitors').doc(visitorHash);
        const existingSnap = await visitorRef.get();
        if (!existingSnap.exists) {
          await visitorRef.set({ seenAt: nowIso });
          incrementUniqueInDb = true;
        }
      }

      const nestedPatch: Record<string, unknown> = {
        date: dateStr,
        updatedAt: nowIso,
        events: { [event]: FieldValue.increment(1) },
        hours: { [hourStr]: FieldValue.increment(1) },
      };

      if (incrementUniqueInDb) {
        nestedPatch.uniqueVisitors = FieldValue.increment(1);
      }
      if (event === 'restaurant_viewed' && merchantKey) {
        nestedPatch.restaurantsViewed = { [merchantKey]: FieldValue.increment(1) };
        if (merchantLabel) {
          nestedPatch.restaurantNames = { [merchantKey]: merchantLabel };
        }
      }
      if (event === 'item_viewed' && itemKey) {
        nestedPatch.itemsViewed = { [itemKey]: FieldValue.increment(1) };
        if (itemLabel) {
          nestedPatch.itemNames = { [itemKey]: itemLabel };
        }
      }
      if (event === 'search_used' && searchKey && searchKey.length >= 2) {
        nestedPatch.searches = { [searchKey]: FieldValue.increment(1) };
        if (input.hadResults === false) {
          nestedPatch.zeroResultSearches = { [searchKey]: FieldValue.increment(1) };
        }
      }

      await dayRef.set(nestedPatch, { merge: true });
    }
  } catch (err) {
    console.warn('[Analytics] Deferred Firestore daily write:', err instanceof Error ? err.message : err);
  }

  return { recorded: true };
}

async function loadDailyDocs(dateStrings: string[]): Promise<DailyAnalyticsDoc[]> {
  const byDate = new Map<string, DailyAnalyticsDoc>();

  // Start with memory values
  for (const d of dateStrings) {
    const mem = memoryDailyStore.get(d);
    if (mem) {
      byDate.set(d, mem);
    }
  }

  // Merge authoritative Firestore daily docs (at most 30 reads total!)
  try {
    const adminDb = getAdminFirestore();
    if (adminDb && dateStrings.length > 0) {
      const refs = dateStrings.map((d) => adminDb.collection('analytics_daily').doc(d));
      const snaps = await adminDb.getAll(...refs);
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const data = snap.data() || {};
        byDate.set(snap.id, {
          date: snap.id,
          events: (data.events as Record<string, number>) || {},
          hours: (data.hours as Record<string, number>) || {},
          restaurantsViewed: (data.restaurantsViewed as Record<string, number>) || {},
          restaurantNames: (data.restaurantNames as Record<string, string>) || {},
          itemsViewed: (data.itemsViewed as Record<string, number>) || {},
          itemNames: (data.itemNames as Record<string, string>) || {},
          searches: (data.searches as Record<string, number>) || {},
          zeroResultSearches: (data.zeroResultSearches as Record<string, number>) || {},
          uniqueVisitors: typeof data.uniqueVisitors === 'number' ? data.uniqueVisitors : 0,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        });
      }
    }
  } catch (err) {
    console.warn('[Analytics] Could not read analytics_daily from Firestore:', err instanceof Error ? err.message : err);
  }

  return dateStrings
    .map((d) => byDate.get(d))
    .filter((x): x is DailyAnalyticsDoc => Boolean(x));
}

export async function getCustomerInsightsSummary(daysParam: number) {
  const days = daysParam === 1 ? 1 : daysParam === 7 ? 7 : 30;
  const dateStrings = getPastDateStrings(days);
  const dateSet = new Set(dateStrings);
  const dailyDocs = await loadDailyDocs(dateStrings);

  // Aggregate event counters, hours, searches, restaurant views, item views
  const totals: Record<string, number> = {};
  const hourCounts: Record<string, number> = {};
  const dayOfWeekCounts: Record<string, number> = {
    Sun: 0,
    Mon: 0,
    Tue: 0,
    Wed: 0,
    Thu: 0,
    Fri: 0,
    Sat: 0,
  };
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const restaurantViews: Record<string, number> = {};
  const restaurantNames: Record<string, string> = {};
  const itemViews: Record<string, number> = {};
  const itemNames: Record<string, string> = {};
  const searches: Record<string, number> = {};
  const zeroResultSearches: Record<string, number> = {};
  let uniqueVisitors = 0;

  for (const doc of dailyDocs) {
    uniqueVisitors += doc.uniqueVisitors || 0;
    const dow = dayNames[new Date(`${doc.date}T12:00:00Z`).getUTCDay()] || 'Sun';
    let dayActivity = 0;

    for (const [k, v] of Object.entries(doc.events || {})) {
      const n = Number(v) || 0;
      totals[k] = (totals[k] || 0) + n;
      dayActivity += n;
    }
    dayOfWeekCounts[dow] = (dayOfWeekCounts[dow] || 0) + dayActivity;

    for (const [h, v] of Object.entries(doc.hours || {})) {
      hourCounts[h] = (hourCounts[h] || 0) + (Number(v) || 0);
    }
    for (const [id, v] of Object.entries(doc.restaurantsViewed || {})) {
      restaurantViews[id] = (restaurantViews[id] || 0) + (Number(v) || 0);
    }
    for (const [id, name] of Object.entries(doc.restaurantNames || {})) {
      if (name) restaurantNames[id] = name;
    }
    for (const [id, v] of Object.entries(doc.itemsViewed || {})) {
      itemViews[id] = (itemViews[id] || 0) + (Number(v) || 0);
    }
    for (const [id, name] of Object.entries(doc.itemNames || {})) {
      if (name) itemNames[id] = name;
    }
    for (const [term, v] of Object.entries(doc.searches || {})) {
      searches[term] = (searches[term] || 0) + (Number(v) || 0);
    }
    for (const [term, v] of Object.entries(doc.zeroResultSearches || {})) {
      zeroResultSearches[term] = (zeroResultSearches[term] || 0) + (Number(v) || 0);
    }
  }

  // Merge real order & merchant data (from memory + Firestore if available)
  const allOrders = getAllServerOrdersSnapshot();
  const merchants = getAllMerchantPartners();
  for (const m of merchants) {
    if (!restaurantNames[m.id]) {
      restaurantNames[m.id] = m.nameAr || m.name;
    }
  }

  // Load recent Firestore orders if memory store is sparse after cold start
  let combinedOrders = [...allOrders];
  try {
    const adminDb = getAdminFirestore();
    if (adminDb) {
      const cutoffIso = new Date(Date.now() - Math.max(days, 30) * 24 * 60 * 60 * 1000).toISOString();
      const snap = await adminDb
        .collection('orders')
        .where('createdAt', '>=', cutoffIso)
        .limit(500)
        .get();
      const byId = new Map<string, Record<string, unknown>>();
      for (const o of combinedOrders) {
        byId.set(o.id, o as unknown as Record<string, unknown>);
      }
      snap.forEach((doc) => {
        if (!byId.has(doc.id)) {
          byId.set(doc.id, { id: doc.id, ...doc.data() });
        }
      });
      combinedOrders = Array.from(byId.values()) as typeof combinedOrders;
    }
  } catch {
    // Fallback to in-memory orders
  }

  // Count orders per customer overall (to identify new vs returning customers)
  const lifetimeOrdersByCustomer = new Map<string, number>();
  for (const o of combinedOrders) {
    if (o.status === 'cancelled') continue;
    const cid = String(o.customerId || o.customerPhone || '').trim();
    if (!cid) continue;
    lifetimeOrdersByCustomer.set(cid, (lifetimeOrdersByCustomer.get(cid) || 0) + 1);
  }

  const periodOrders = combinedOrders.filter((o) => {
    const dStr = o.createdAt ? getUaeDateParts(new Date(o.createdAt)).dateStr : '';
    return dateSet.has(dStr);
  });

  const activeCustomersSet = new Set<string>();
  const newCustomersSet = new Set<string>();
  const returningCustomersSet = new Set<string>();
  const restaurantOrders: Record<string, number> = {};
  const itemOrders: Record<string, number> = {};
  const responseTimeBuckets: Record<string, { totalMs: number; count: number; name: string }> = {};

  for (const o of periodOrders) {
    const cid = String(o.customerId || o.customerPhone || '').trim();
    const isCancelled = o.status === 'cancelled';

    if (cid && !isCancelled) {
      activeCustomersSet.add(cid);
      if ((lifetimeOrdersByCustomer.get(cid) || 0) > 1) {
        returningCustomersSet.add(cid);
      } else {
        newCustomersSet.add(cid);
      }
    }

    const mId = String(o.merchantId || '').trim();
    if (mId && !isCancelled) {
      restaurantOrders[mId] = (restaurantOrders[mId] || 0) + 1;
      if (!restaurantNames[mId] && o.merchantName) {
        restaurantNames[mId] = o.merchantName;
      }
    }

    const firstItem = Array.isArray(o.items) ? o.items[0] : undefined;
    const iId = String(firstItem?.itemId || '').trim();
    if (iId && !isCancelled) {
      itemOrders[iId] = (itemOrders[iId] || 0) + (Number(firstItem?.quantity) || 1);
      if (!itemNames[iId] && firstItem?.title) {
        itemNames[iId] = firstItem.title;
      }
    }

    // Response time to accept an order (acceptedAt - createdAt)
    const acceptedAt = (o as unknown as { acceptedAt?: string }).acceptedAt;
    if (mId && acceptedAt && o.createdAt) {
      const createdMs = Date.parse(o.createdAt);
      const acceptedMs = Date.parse(acceptedAt);
      if (Number.isFinite(createdMs) && Number.isFinite(acceptedMs) && acceptedMs >= createdMs) {
        const diffMs = Math.min(acceptedMs - createdMs, 24 * 60 * 60 * 1000);
        if (!responseTimeBuckets[mId]) {
          responseTimeBuckets[mId] = {
            totalMs: 0,
            count: 0,
            name: restaurantNames[mId] || o.merchantName || mId,
          };
        }
        responseTimeBuckets[mId].totalMs += diffMs;
        responseTimeBuckets[mId].count += 1;
      }
    }
  }

  // Real funnel with drop-off percentages
  const visitsCount = totals.session_start || 0;
  const viewedRestaurantCount = totals.restaurant_viewed || 0;
  const addedToCartCount = totals.add_to_cart || 0;
  const checkoutStartedCount = totals.checkout_started || 0;
  const orderedCount = Math.max(totals.order_placed || 0, periodOrders.filter((o) => o.status !== 'cancelled').length);

  const funnelSteps = [
    { key: 'visit', count: visitsCount },
    { key: 'restaurant_viewed', count: viewedRestaurantCount },
    { key: 'add_to_cart', count: addedToCartCount },
    { key: 'checkout_started', count: checkoutStartedCount },
    { key: 'order_placed', count: orderedCount },
  ].map((step, idx, arr) => {
    const prevCount = idx === 0 ? step.count : arr[idx - 1].count;
    const conversionFromPrev =
      idx === 0 ? 100 : prevCount > 0 ? Math.min(100, Math.round((step.count / prevCount) * 100)) : 0;
    const dropOffPercent = idx === 0 ? 0 : prevCount > 0 ? Math.max(0, 100 - conversionFromPrev) : 0;
    return {
      ...step,
      conversionFromPrev,
      dropOffPercent,
    };
  });

  // Most viewed vs most ordered restaurants
  const allRestaurantIds = Array.from(
    new Set([...Object.keys(restaurantViews), ...Object.keys(restaurantOrders)])
  );
  const topRestaurants = allRestaurantIds
    .map((id) => ({
      id,
      name: restaurantNames[id] || id,
      views: restaurantViews[id] || 0,
      orders: restaurantOrders[id] || 0,
    }))
    .sort((a, b) => b.orders * 5 + b.views - (a.orders * 5 + a.views))
    .slice(0, 10);

  // Most viewed vs most ordered items
  const allItemIds = Array.from(new Set([...Object.keys(itemViews), ...Object.keys(itemOrders)]));
  const topItems = allItemIds
    .map((id) => ({
      id,
      name: itemNames[id] || id,
      views: itemViews[id] || 0,
      orders: itemOrders[id] || 0,
    }))
    .sort((a, b) => b.orders * 5 + b.views - (a.orders * 5 + a.views))
    .slice(0, 10);

  const popularSearches = Object.entries(searches)
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const noResultSearches = Object.entries(zeroResultSearches)
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const peakHours = Array.from({ length: 24 }, (_, h) => {
    const key = String(h).padStart(2, '0');
    return { hour: `${key}:00`, count: hourCounts[key] || 0 };
  });

  const peakDays = dayNames.map((day) => ({
    day,
    count: dayOfWeekCounts[day] || 0,
  }));

  const slowestRestaurants = Object.entries(responseTimeBuckets)
    .map(([merchantId, b]) => ({
      merchantId,
      name: b.name,
      avgAcceptMinutes: Number((b.totalMs / b.count / 60000).toFixed(1)),
      acceptedOrdersCount: b.count,
    }))
    .sort((a, b) => b.avgAcceptMinutes - a.avgAcceptMinutes)
    .slice(0, 10);

  return {
    days,
    dateRange: {
      from: dateStrings[dateStrings.length - 1] || dateStrings[0],
      to: dateStrings[0],
    },
    kpis: {
      visits: visitsCount,
      uniqueVisitors,
      signUps: totals.sign_up_completed || 0,
      emailVerified: totals.email_verified || 0,
      activeCustomers: activeCustomersSet.size,
      orders: orderedCount,
      cancelledOrders: Math.max(
        totals.order_cancelled || 0,
        periodOrders.filter((o) => o.status === 'cancelled').length
      ),
    },
    funnel: funnelSteps,
    newVsReturning: {
      newCustomers: newCustomersSet.size,
      returningCustomers: returningCustomersSet.size,
    },
    topRestaurants,
    topItems,
    popularSearches,
    noResultSearches,
    peakHours,
    peakDays,
    slowestRestaurants,
  };
}

export interface RealAdminUserRow {
  uid: string;
  name: string;
  email: string;
  phone: string;
  joinedAt: string;
  ordersCount: number;
  loyaltyPoints: number;
  emailVerified: boolean;
}

/**
 * Loads REAL customers from Firestore /users merged with /wallets and real order counts.
 */
export async function listRealRegisteredUsers(): Promise<{
  users: RealAdminUserRow[];
  source: 'firestore' | 'orders_fallback';
}> {
  const orders = getAllServerOrdersSnapshot();
  const orderCountByUid = new Map<string, number>();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const cid = String(o.customerId || '').trim();
    if (cid) orderCountByUid.set(cid, (orderCountByUid.get(cid) || 0) + 1);
  }

  try {
    const adminDb = getAdminFirestore();
    if (adminDb) {
      const [usersSnap, walletsSnap, ordersSnap] = await Promise.all([
        adminDb.collection('users').limit(300).get(),
        adminDb.collection('wallets').limit(300).get(),
        adminDb.collection('orders').limit(500).get(),
      ]);

      const walletPointsByUid = new Map<string, number>();
      walletsSnap.forEach((doc) => {
        const d = doc.data();
        if (typeof d.availablePoints === 'number') {
          walletPointsByUid.set(doc.id, Math.max(0, Math.round(d.availablePoints)));
        }
      });

      const dbOrderCounts = new Map<string, number>(orderCountByUid);
      ordersSnap.forEach((doc) => {
        const d = doc.data();
        if (d.status === 'cancelled') return;
        const cid = String(d.customerId || '').trim();
        if (cid) dbOrderCounts.set(cid, (dbOrderCounts.get(cid) || 0) + 1);
      });

      const rows: RealAdminUserRow[] = [];
      usersSnap.forEach((doc) => {
        const d = doc.data();
        const uid = typeof d.uid === 'string' && d.uid ? d.uid : doc.id;
        const walletPts = walletPointsByUid.get(uid);
        rows.push({
          uid,
          name: String(d.name || d.displayName || 'Customer'),
          email: String(d.email || ''),
          phone: String(d.phone || ''),
          joinedAt: String(d.createdAt || d.updatedAt || ''),
          ordersCount: dbOrderCounts.get(uid) || Number(d.completedOrdersCount || 0),
          loyaltyPoints:
            walletPts !== undefined
              ? walletPts
              : typeof d.loyaltyPoints === 'number'
                ? Math.max(0, Math.round(d.loyaltyPoints))
                : 0,
          emailVerified: Boolean(d.emailVerified),
        });
      });

      rows.sort((a, b) => Date.parse(b.joinedAt || '0') - Date.parse(a.joinedAt || '0'));
      return { users: rows, source: 'firestore' };
    }
  } catch (err) {
    console.warn('[AdminUsers] Firestore read failed:', err instanceof Error ? err.message : err);
  }

  return { users: [], source: 'orders_fallback' };
}

/**
 * Persists an Admin loyalty points adjustment in Firestore (/wallets, /users, /loyalty_transactions, /admin_audit_logs).
 */
export async function adjustUserLoyaltyPointsAdmin(params: {
  uid: string;
  deltaPoints: number;
  reason: string;
  adminEmail: string;
}): Promise<{ success: boolean; newPoints?: number; error?: string }> {
  const uid = params.uid.trim();
  const delta = Math.round(Number(params.deltaPoints));
  if (!uid || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 5000) {
    return { success: false, error: 'Points adjustment must be a non-zero integer between -5000 and +5000.' };
  }

  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return {
      success: false,
      error: 'Firestore Admin SDK is not initialized on this server.',
    };
  }

  const nowIso = new Date().toISOString();
  const walletRef = adminDb.collection('wallets').doc(uid);
  const userRef = adminDb.collection('users').doc(uid);

  const result = await adminDb.runTransaction(async (tx) => {
    const [walletSnap, userSnap] = await Promise.all([tx.get(walletRef), tx.get(userRef)]);
    const currentPoints =
      walletSnap.exists && typeof walletSnap.data()?.availablePoints === 'number'
        ? Math.round(walletSnap.data()!.availablePoints)
        : userSnap.exists && typeof userSnap.data()?.loyaltyPoints === 'number'
          ? Math.round(userSnap.data()!.loyaltyPoints)
          : 0;

    const nextPoints = Math.max(0, currentPoints + delta);
    const actualDelta = nextPoints - currentPoints;

    tx.set(
      walletRef,
      {
        customerId: uid,
        availablePoints: nextPoints,
        totalEarnedPoints:
          (Number(walletSnap.data()?.totalEarnedPoints) || 0) + (actualDelta > 0 ? actualDelta : 0),
        totalRedeemedPoints:
          (Number(walletSnap.data()?.totalRedeemedPoints) || 0) + (actualDelta < 0 ? Math.abs(actualDelta) : 0),
        welcomeBonusClaimed: Boolean(walletSnap.data()?.welcomeBonusClaimed),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (userSnap.exists) {
      tx.set(userRef, { loyaltyPoints: nextPoints, updatedAt: nowIso }, { merge: true });
    }

    const txnId = `TXN-ADMIN-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    tx.set(adminDb.collection('loyalty_transactions').doc(txnId), {
      id: txnId,
      customerId: uid,
      type: actualDelta >= 0 ? 'admin_bonus' : 'admin_deduction',
      points: actualDelta,
      equivalentFils: actualDelta,
      equivalentAed: Number((actualDelta / 100).toFixed(2)),
      note: (params.reason || 'Admin loyalty adjustment').slice(0, 240),
      status: 'COMPLETED',
      createdAt: nowIso,
    });

    const auditId = `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    tx.set(adminDb.collection('admin_audit_logs').doc(auditId), {
      id: auditId,
      action: 'adjust_loyalty_points',
      targetUid: uid,
      adminEmail: params.adminEmail,
      previousPoints: currentPoints,
      deltaPoints: actualDelta,
      newPoints: nextPoints,
      reason: (params.reason || 'Admin adjustment').slice(0, 240),
      createdAt: nowIso,
    });

    return { nextPoints };
  });

  return { success: true, newPoints: result.nextPoints };
}
