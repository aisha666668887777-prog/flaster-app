import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  orderBy,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './config';
import {
  SurplusItem,
  Order,
  FirestoreSurplusItem,
  MerchantPartner,
  CommissionAuditLog,
  TransactionLedgerEntry,
  MonthlyInvoiceRecord,
} from '../types';
import {
  CUSTOMER_SERVICE_FEE_FILS,
  DEFAULT_PLATFORM_SETTINGS,
  MIN_MERCHANT_ITEM_PRICE_FILS,
  PlatformSettings,
  SubscriptionPlansConfig,
  SubscriptionTierId,
  aedToFils,
  filsToAed,
} from '../config/platformConfig';

function sanitizeStringArray(raw: unknown, maxItems = 8, maxLen = 160): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeSubscriptionPlans(raw: unknown): SubscriptionPlansConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const tiers: SubscriptionTierId[] = ['normal', 'pro', 'max'];
  const defaultNames: Record<SubscriptionTierId, string> = {
    normal: 'Normal',
    pro: 'Pro',
    max: 'Max',
  };
  const result: Partial<SubscriptionPlansConfig> = {};
  for (const tier of tiers) {
    const entry = obj[tier];
    if (!entry || typeof entry !== 'object') return undefined;
    const e = entry as Record<string, unknown>;
    const priceAed = Number(e.priceAed);
    const commissionPercent = Number(e.commissionPercent);
    if (
      !Number.isFinite(priceAed) ||
      priceAed < 0 ||
      !Number.isFinite(commissionPercent) ||
      commissionPercent < 0 ||
      commissionPercent > 100
    ) {
      return undefined;
    }
    const featuresAr = sanitizeStringArray(e.featuresAr);
    const featuresEn = sanitizeStringArray(e.featuresEn);
    result[tier] = {
      id: tier,
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 40) : defaultNames[tier],
      priceAed: Number(priceAed.toFixed(2)),
      commissionPercent: Number(commissionPercent.toFixed(2)),
      ...(typeof e.taglineAr === 'string' && e.taglineAr.trim() ? { taglineAr: e.taglineAr.trim().slice(0, 140) } : {}),
      ...(typeof e.taglineEn === 'string' && e.taglineEn.trim() ? { taglineEn: e.taglineEn.trim().slice(0, 140) } : {}),
      ...(featuresAr ? { featuresAr } : {}),
      ...(featuresEn ? { featuresEn } : {}),
      includesManagedSetup:
        typeof e.includesManagedSetup === 'boolean' ? e.includesManagedSetup : tier === 'pro' || tier === 'max',
      includesHomeSpotlight:
        typeof e.includesHomeSpotlight === 'boolean' ? e.includesHomeSpotlight : tier === 'max',
    };
  }
  return result as SubscriptionPlansConfig;
}

/**
 * Checks whether an item's expiryTime has passed.
 * Supports both ISO date strings and "HH:MM" today strings.
 */
export function isSurplusItemExpired(expiryTime?: string, pickupDate: 'today' | 'tomorrow' = 'today'): boolean {
  if (!expiryTime || !expiryTime.trim()) return false;
  const trimmed = expiryTime.trim();

  // If "HH:MM" format
  if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
    if (pickupDate === 'tomorrow') return false;
    const [hours, minutes] = trimmed.split(':').map(Number);
    const now = new Date();
    const exp = new Date(now);
    exp.setHours(hours, minutes, 59, 999);
    return now.getTime() > exp.getTime();
  }

  // Otherwise parse ISO timestamp
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return Date.now() > parsed;
  }
  return false;
}

/**
 * Transforms a Firestore Surplus Item document into the application's SurplusItem UI model.
 * Converts integer UAE Fils to AED for display.
 */
export function mapFirestoreToSurplusItem(docData: FirestoreSurplusItem): SurplusItem {
  const allergensList = Array.isArray(docData.allergens)
    ? docData.allergens
    : typeof docData.allergens === 'string' && docData.allergens.trim()
      ? docData.allergens.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  return {
    id: docData.id,
    title: {
      en: docData.titleEn || '',
      ar: docData.titleAr || '',
    },
    merchant: {
      id: docData.merchantId,
      name: docData.merchantName || 'Flaster Partner',
      nameAr: docData.merchantNameAr || 'شريك معتمد - فلاستر',
      verified: true,
      rating: 4.9,
      reviewsCount: 140,
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      distanceKm: 1.8,
      avatar:
        docData.imageUrl ||
        'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=120&auto=format&fit=crop&q=80',
      address: 'Ras Al Khaimah, UAE',
      addressAr: 'رأس الخيمة، دولة الإمارات',
      lat: 25.7942,
      lng: 55.9754,
    },
    category: docData.category || 'bakery',
    offerType: docData.offerType === 'discounted' ? 'discounted' : 'surplus',
    imageUrl:
      docData.imageUrl ||
      'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=800&auto=format&fit=crop&q=80',
    discountPercent:
      docData.originalPriceFils > 0
        ? Math.round(
            ((docData.originalPriceFils - docData.discountedPriceFils) /
              docData.originalPriceFils) *
              100
          )
        : 50,
    originalPriceFils: docData.originalPriceFils,
    discountedPriceFils: docData.discountedPriceFils,
    originalPrice: filsToAed(docData.originalPriceFils),
    discountedPrice: filsToAed(docData.discountedPriceFils),
    stockRemaining: docData.stockRemaining ?? 0,
    pickupStart: docData.pickupStart || '18:00',
    pickupEnd: docData.pickupEnd || '21:00',
    pickupDate: docData.pickupDate || 'today',
    expiryTime: docData.expiryTime || undefined,
    co2SavedKg: docData.co2SavedKg || 2.5,
    description: {
      en: docData.descriptionEn || '',
      ar: docData.descriptionAr || '',
    },
    possibleContents: {
      en: ['Assorted fresh gourmet surplus selection'],
      ar: ['تشكيلة طازجة ومختارة من فائض اليوم الفاخر'],
    },
    allergens: allergensList,
    ingredients: docData.ingredients || undefined,
    isHalal: docData.isHalal ?? true,
    deliveryAvailable: docData.deliveryAvailable !== false,
    tags: docData.tags || ['Flaster', 'Zero Waste', 'Fresh Halal'],
  };
}

/**
 * Subscribes to live active surplus meals and auto-hides expired items.
 */
export function subscribeToSurplusItems(
  onUpdate: (items: SurplusItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  try {
    const q = query(collection(db, 'surplus_items'), where('status', '==', 'active'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (!snapshot.empty) {
          const liveItems: SurplusItem[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as FirestoreSurplusItem;
            if (
              data.stockRemaining > 0 &&
              !isSurplusItemExpired(data.expiryTime, data.pickupDate)
            ) {
              liveItems.push(mapFirestoreToSurplusItem(data));
            }
          });

          onUpdate(liveItems);
          return;
        }
        onUpdate([]);
      },
      (error) => {
        if (onError) onError(error);
        onUpdate([]);
      }
    );

    return unsubscribe;
  } catch {
    onUpdate([]);
    return () => {};
  }
}

/**
 * Subscribes to customer orders for a specific user.
 */
export function subscribeToCustomerOrders(
  customerId: string,
  onUpdate: (orders: Order[]) => void
): Unsubscribe {
  if (!customerId) {
    return () => {};
  }

  try {
    const q = query(
      collection(db, 'orders'),
      where('customerId', '==', customerId),
      orderBy('createdAt', 'desc')
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const liveOrders: Order[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          liveOrders.push(data as Order);
        });
        if (liveOrders.length > 0) {
          onUpdate(liveOrders);
        }
      },
      () => {
        // Keep existing orders in memory if query fails
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes to a customer's real-time loyalty wallet balance in Firestore.
 */
export function subscribeToCustomerWallet(
  customerId: string,
  onUpdate: (availablePoints: number, welcomeBonusClaimed: boolean) => void
): Unsubscribe {
  if (!customerId) {
    onUpdate(0, false);
    return () => {};
  }

  try {
    const walletRef = doc(db, 'wallets', customerId);
    return onSnapshot(
      walletRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          onUpdate(
            typeof data.availablePoints === 'number' ? data.availablePoints : 0,
            Boolean(data.welcomeBonusClaimed)
          );
        }
      },
      () => {
        // Keep current balance on permission/offline error
      }
    );
  } catch {
    return () => {};
  }
}

export interface PersistedCustomerWallet {
  customerId: string;
  customerName?: string;
  availablePoints: number;
  totalEarnedPoints: number;
  totalRedeemedPoints: number;
  totalExpiredPoints: number;
  welcomeBonusClaimed: boolean;
  completedOrdersCount: number;
  claimedSocialPages: string[];
  lastDailyLoginDate?: string;
  nextExpirationDate?: string;
  updatedAt: string;
}

export interface PersistedLoyaltyTransaction {
  id: string;
  customerId: string;
  type: string;
  points: number;
  equivalentFils: number;
  equivalentAed: number;
  note?: string;
  relatedOrderId?: string;
  relatedReviewId?: string;
  status: 'COMPLETED' | 'CANCELLED';
  createdAt: string;
  expiryDate?: string;
}

export interface SocialFollowClaimRecord {
  id: string;
  customerId: string;
  customerName?: string;
  pageId: 'instagram' | 'tiktok' | 'snapchat' | 'facebook' | 'x' | 'youtube' | 'threads';
  handle: string;
  pointsAwarded: 5;
  status: 'pending' | 'active' | 'rejected' | 'revoked';
  claimedAt: string;
  reviewedAt?: string;
  revokedAt?: string;
  updatedAt: string;
}

const VALID_SOCIAL_PAGE_IDS = [
  'instagram',
  'tiktok',
  'snapchat',
  'facebook',
  'x',
  'youtube',
  'threads',
] as const;

function normalizeSocialClaimStatus(status: unknown): SocialFollowClaimRecord['status'] {
  if (status === 'pending' || status === 'active' || status === 'rejected' || status === 'revoked') {
    return status;
  }
  return 'pending';
}

function sanitizeSocialPages(pages?: unknown): string[] {
  if (!Array.isArray(pages)) return [];
  const validSet = new Set<string>(VALID_SOCIAL_PAGE_IDS);
  return Array.from(new Set(pages.filter((p): p is string => typeof p === 'string' && validSet.has(p))));
}

/**
 * Subscribes to the full customer loyalty wallet in Firestore /wallets/{customerId}.
 * Calls onUpdate(null) when no wallet document exists yet so callers can initialize welcome points once.
 */
export function subscribeToCustomerWalletFull(
  customerId: string,
  onUpdate: (wallet: PersistedCustomerWallet | null) => void
): Unsubscribe {
  if (!customerId || customerId === 'guest') {
    onUpdate(null);
    return () => {};
  }

  try {
    const walletRef = doc(db, 'wallets', customerId);
    return onSnapshot(
      walletRef,
      (snap) => {
        if (!snap.exists()) {
          onUpdate(null);
          return;
        }
        const data = snap.data();
        onUpdate({
          customerId: typeof data.customerId === 'string' ? data.customerId : customerId,
          customerName: typeof data.customerName === 'string' ? data.customerName : undefined,
          availablePoints: typeof data.availablePoints === 'number' ? Math.max(0, Math.round(data.availablePoints)) : 0,
          totalEarnedPoints: typeof data.totalEarnedPoints === 'number' ? Math.max(0, Math.round(data.totalEarnedPoints)) : 0,
          totalRedeemedPoints: typeof data.totalRedeemedPoints === 'number' ? Math.max(0, Math.round(data.totalRedeemedPoints)) : 0,
          totalExpiredPoints: typeof data.totalExpiredPoints === 'number' ? Math.max(0, Math.round(data.totalExpiredPoints)) : 0,
          welcomeBonusClaimed: Boolean(data.welcomeBonusClaimed),
          completedOrdersCount: typeof data.completedOrdersCount === 'number' ? Math.max(0, Math.round(data.completedOrdersCount)) : 0,
          claimedSocialPages: sanitizeSocialPages(data.claimedSocialPages),
          lastDailyLoginDate: typeof data.lastDailyLoginDate === 'string' ? data.lastDailyLoginDate : undefined,
          nextExpirationDate: typeof data.nextExpirationDate === 'string' ? data.nextExpirationDate : undefined,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
        });
      },
      (err) => {
        console.warn('[Firestore] subscribeToCustomerWalletFull error:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Permanently saves a customer's loyalty wallet to Firestore /wallets/{customerId}.
 * Strictly matches firestore.rules isValidWallet().
 */
export async function saveCustomerWalletToFirestore(wallet: PersistedCustomerWallet): Promise<boolean> {
  if (!wallet.customerId || wallet.customerId === 'guest' || !auth.currentUser) {
    return false;
  }

  try {
    const payload: Record<string, unknown> = {
      customerId: wallet.customerId.slice(0, 128),
      availablePoints: Math.max(0, Math.min(1000000, Math.round(wallet.availablePoints))),
      totalEarnedPoints: Math.max(0, Math.round(wallet.totalEarnedPoints)),
      totalRedeemedPoints: Math.max(0, Math.round(wallet.totalRedeemedPoints)),
      totalExpiredPoints: Math.max(0, Math.round(wallet.totalExpiredPoints)),
      welcomeBonusClaimed: Boolean(wallet.welcomeBonusClaimed),
      completedOrdersCount: Math.max(0, Math.round(wallet.completedOrdersCount)),
      claimedSocialPages: sanitizeSocialPages(wallet.claimedSocialPages),
      updatedAt: (wallet.updatedAt || new Date().toISOString()).slice(0, 64),
    };

    if (wallet.customerName && wallet.customerName.trim()) {
      payload.customerName = wallet.customerName.trim().slice(0, 120);
    }
    if (wallet.lastDailyLoginDate && wallet.lastDailyLoginDate.trim()) {
      payload.lastDailyLoginDate = wallet.lastDailyLoginDate.trim().slice(0, 32);
    }
    if (wallet.nextExpirationDate && wallet.nextExpirationDate.trim()) {
      payload.nextExpirationDate = wallet.nextExpirationDate.trim().slice(0, 64);
    }

    await setDoc(doc(db, 'wallets', wallet.customerId), payload);
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred wallet write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Subscribes to a customer's loyalty transaction history in Firestore.
 * Sorts client-side by createdAt desc to avoid composite index requirements.
 */
export function subscribeToCustomerLoyaltyTransactions(
  customerId: string,
  onUpdate: (transactions: PersistedLoyaltyTransaction[]) => void
): Unsubscribe {
  if (!customerId || customerId === 'guest') {
    onUpdate([]);
    return () => {};
  }

  try {
    const q = query(collection(db, 'loyalty_transactions'), where('customerId', '==', customerId));
    return onSnapshot(
      q,
      (snap) => {
        const list: PersistedLoyaltyTransaction[] = [];
        snap.forEach((d) => {
          const data = d.data();
          const pts = typeof data.points === 'number' ? Math.round(data.points) : 0;
          list.push({
            id: typeof data.id === 'string' ? data.id : d.id,
            customerId: typeof data.customerId === 'string' ? data.customerId : customerId,
            type: typeof data.type === 'string' ? data.type : 'bonus',
            points: pts,
            equivalentFils: typeof data.equivalentFils === 'number' ? Math.round(data.equivalentFils) : pts,
            equivalentAed: typeof data.equivalentAed === 'number' ? data.equivalentAed : Number((pts / 100).toFixed(2)),
            note: typeof data.note === 'string' ? data.note : undefined,
            relatedOrderId: typeof data.relatedOrderId === 'string' ? data.relatedOrderId : undefined,
            relatedReviewId: typeof data.relatedReviewId === 'string' ? data.relatedReviewId : undefined,
            status: data.status === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED',
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
            expiryDate: typeof data.expiryDate === 'string' ? data.expiryDate : undefined,
          });
        });
        list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        onUpdate(list);
      },
      (err) => {
        console.warn('[Firestore] subscribeToCustomerLoyaltyTransactions error:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Saves a single loyalty transaction ledger record to Firestore /loyalty_transactions/{txnId}.
 * Strictly matches firestore.rules isValidLoyaltyTransaction().
 */
export async function saveLoyaltyTransactionToFirestore(
  txn: PersistedLoyaltyTransaction
): Promise<boolean> {
  if (!txn.customerId || txn.customerId === 'guest' || !auth.currentUser) {
    return false;
  }

  try {
    const safeId = txn.id.replace(/[^a-zA-Z0-9_\-+]/g, '_').slice(0, 128);
    const pointsInt = Math.max(-5000, Math.min(500, Math.round(txn.points)));
    const payload: Record<string, unknown> = {
      id: safeId,
      customerId: txn.customerId.slice(0, 128),
      type: txn.type.slice(0, 64),
      points: pointsInt,
      equivalentFils: Math.round(txn.equivalentFils ?? pointsInt),
      equivalentAed: Number((txn.equivalentAed ?? pointsInt / 100).toFixed(2)),
      status: txn.status === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED',
      createdAt: (txn.createdAt || new Date().toISOString()).slice(0, 64),
    };
    if (txn.note) payload.note = txn.note.slice(0, 300);
    if (txn.relatedOrderId) payload.relatedOrderId = txn.relatedOrderId.slice(0, 128);
    if (txn.relatedReviewId) payload.relatedReviewId = txn.relatedReviewId.slice(0, 128);
    if (txn.expiryDate) payload.expiryDate = txn.expiryDate.slice(0, 64);

    await setDoc(doc(db, 'loyalty_transactions', safeId), payload);
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred loyalty transaction write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Saves a customer's social media @handle follow claim to Firestore /social_follow_claims/{claimId}.
 */
export async function saveSocialFollowClaimToFirestore(
  claim: SocialFollowClaimRecord
): Promise<boolean> {
  if (!claim.customerId || claim.customerId === 'guest' || !auth.currentUser) {
    return false;
  }

  try {
    const safeId = claim.id.replace(/[^a-zA-Z0-9_\-+]/g, '_').slice(0, 128);
    const payload: Record<string, unknown> = {
      id: safeId,
      customerId: claim.customerId.slice(0, 128),
      pageId: claim.pageId,
      handle: claim.handle.trim().slice(0, 64),
      pointsAwarded: 5,
      status: normalizeSocialClaimStatus(claim.status),
      claimedAt: (claim.claimedAt || new Date().toISOString()).slice(0, 64),
      updatedAt: (claim.updatedAt || new Date().toISOString()).slice(0, 64),
    };
    if (claim.customerName && claim.customerName.trim()) {
      payload.customerName = claim.customerName.trim().slice(0, 120);
    }
    if (claim.reviewedAt) {
      payload.reviewedAt = claim.reviewedAt.slice(0, 64);
    }
    if (claim.revokedAt) {
      payload.revokedAt = claim.revokedAt.slice(0, 64);
    }

    await setDoc(doc(db, 'social_follow_claims', safeId), payload);
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred social follow claim write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Subscribes to a customer's own social follow verification claims.
 */
export function subscribeToCustomerSocialClaims(
  customerId: string,
  onUpdate: (claims: SocialFollowClaimRecord[]) => void
): Unsubscribe {
  if (!customerId || customerId === 'guest') {
    onUpdate([]);
    return () => {};
  }

  try {
    const q = query(collection(db, 'social_follow_claims'), where('customerId', '==', customerId));
    return onSnapshot(
      q,
      (snap) => {
        const claims: SocialFollowClaimRecord[] = [];
        snap.forEach((d) => {
          const data = d.data();
          if (VALID_SOCIAL_PAGE_IDS.includes(data.pageId)) {
            claims.push({
              id: typeof data.id === 'string' ? data.id : d.id,
              customerId: typeof data.customerId === 'string' ? data.customerId : customerId,
              customerName: typeof data.customerName === 'string' ? data.customerName : undefined,
              pageId: data.pageId,
              handle: typeof data.handle === 'string' ? data.handle : '',
              pointsAwarded: 5,
              status: normalizeSocialClaimStatus(data.status),
              claimedAt: typeof data.claimedAt === 'string' ? data.claimedAt : new Date().toISOString(),
              reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
              revokedAt: typeof data.revokedAt === 'string' ? data.revokedAt : undefined,
              updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
            });
          }
        });
        claims.sort((a, b) => Date.parse(b.claimedAt) - Date.parse(a.claimedAt));
        onUpdate(claims);
      },
      (err) => {
        console.warn('[Firestore] subscribeToCustomerSocialClaims error:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes to ALL social follow verification claims for the Admin verification, approval, & unfollow deduction console.
 */
export function subscribeToAllSocialFollowClaims(
  onUpdate: (claims: SocialFollowClaimRecord[]) => void
): Unsubscribe {
  try {
    const q = query(collection(db, 'social_follow_claims'));
    return onSnapshot(
      q,
      (snap) => {
        const claims: SocialFollowClaimRecord[] = [];
        snap.forEach((d) => {
          const data = d.data();
          if (VALID_SOCIAL_PAGE_IDS.includes(data.pageId)) {
            claims.push({
              id: typeof data.id === 'string' ? data.id : d.id,
              customerId: typeof data.customerId === 'string' ? data.customerId : '',
              customerName: typeof data.customerName === 'string' ? data.customerName : undefined,
              pageId: data.pageId,
              handle: typeof data.handle === 'string' ? data.handle : '',
              pointsAwarded: 5,
              status: normalizeSocialClaimStatus(data.status),
              claimedAt: typeof data.claimedAt === 'string' ? data.claimedAt : new Date().toISOString(),
              reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
              revokedAt: typeof data.revokedAt === 'string' ? data.revokedAt : undefined,
              updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
            });
          }
        });
        // Show pending claims first so Admin can approve/reject them immediately
        const statusOrder: Record<SocialFollowClaimRecord['status'], number> = {
          pending: 0,
          active: 1,
          rejected: 2,
          revoked: 3,
        };
        claims.sort((a, b) => {
          const diff = statusOrder[a.status] - statusOrder[b.status];
          if (diff !== 0) return diff;
          return Date.parse(b.claimedAt) - Date.parse(a.claimedAt);
        });
        onUpdate(claims);
      },
      (err) => {
        console.warn('[Firestore] subscribeToAllSocialFollowClaims error:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Admin Action: Approves a pending social follow claim AFTER verifying the user actually followed
 * the official Flaster account, then awards +5 points to the customer's wallet & writes the ledger transaction.
 */
export async function approveSocialFollowClaimInFirestore(
  claim: SocialFollowClaimRecord
): Promise<{ success: boolean; newPointsBalance?: number }> {
  if (!auth.currentUser) return { success: false };

  const nowIso = new Date().toISOString();
  const expiryIso = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const walletRef = doc(db, 'wallets', claim.customerId);
    const walletSnap = await getDoc(walletRef);
    const existing = walletSnap.exists() ? walletSnap.data() : null;
    const currentPages = sanitizeSocialPages(existing?.claimedSocialPages);
    const alreadyCredited = currentPages.includes(claim.pageId);
    const currentPoints =
      typeof existing?.availablePoints === 'number' ? Math.round(existing.availablePoints) : 0;
    const nextPoints = alreadyCredited ? currentPoints : currentPoints + 5;
    const currentEarned =
      typeof existing?.totalEarnedPoints === 'number' ? Math.round(existing.totalEarnedPoints) : currentPoints;
    const nextPages = Array.from(new Set([...currentPages, claim.pageId]));

    await saveSocialFollowClaimToFirestore({
      ...claim,
      status: 'active',
      reviewedAt: nowIso,
      updatedAt: nowIso,
    });

    await saveCustomerWalletToFirestore({
      customerId: claim.customerId,
      customerName: typeof existing?.customerName === 'string' ? existing.customerName : claim.customerName,
      availablePoints: nextPoints,
      totalEarnedPoints: alreadyCredited ? currentEarned : currentEarned + 5,
      totalRedeemedPoints:
        typeof existing?.totalRedeemedPoints === 'number' ? Math.round(existing.totalRedeemedPoints) : 0,
      totalExpiredPoints:
        typeof existing?.totalExpiredPoints === 'number' ? Math.round(existing.totalExpiredPoints) : 0,
      welcomeBonusClaimed: Boolean(existing?.welcomeBonusClaimed),
      completedOrdersCount:
        typeof existing?.completedOrdersCount === 'number' ? Math.round(existing.completedOrdersCount) : 0,
      claimedSocialPages: nextPages,
      lastDailyLoginDate:
        typeof existing?.lastDailyLoginDate === 'string' ? existing.lastDailyLoginDate : undefined,
      nextExpirationDate:
        typeof existing?.nextExpirationDate === 'string' ? existing.nextExpirationDate : expiryIso,
      updatedAt: nowIso,
    });

    if (!alreadyCredited) {
      await saveLoyaltyTransactionToFirestore({
        id: `TXN-SOCIAL-APPROVED-${claim.pageId}-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        customerId: claim.customerId,
        type: 'social_follow',
        points: 5,
        equivalentFils: 5,
        equivalentAed: 0.05,
        note: `مكافأة متابعة موثّقة (${claim.pageId}) — حساب ${claim.handle} (+5 نقاط)`,
        status: 'COMPLETED',
        createdAt: nowIso,
        expiryDate: expiryIso,
      });
    }

    return { success: true, newPointsBalance: nextPoints };
  } catch (err) {
    console.warn('[Firestore] Failed approving social follow claim:', err instanceof Error ? err.message : err);
    return { success: false };
  }
}

/**
 * Admin Action: Rejects a pending social follow claim when the customer did not actually follow
 * the official Flaster account (0 points awarded).
 */
export async function rejectSocialFollowClaimInFirestore(
  claim: SocialFollowClaimRecord
): Promise<{ success: boolean }> {
  if (!auth.currentUser) return { success: false };

  const nowIso = new Date().toISOString();
  try {
    await saveSocialFollowClaimToFirestore({
      ...claim,
      status: 'rejected',
      reviewedAt: nowIso,
      updatedAt: nowIso,
    });
    return { success: true };
  } catch (err) {
    console.warn('[Firestore] Failed rejecting social follow claim:', err instanceof Error ? err.message : err);
    return { success: false };
  }
}

/**
 * Admin Action: Marks an already-approved social follow claim as revoked (unfollowed), deducts 5 points from the customer's
 * Firestore wallet, removes the platform from claimedSocialPages, and writes a -5 deduction transaction.
 */
export async function revokeSocialFollowClaimInFirestore(
  claim: SocialFollowClaimRecord
): Promise<{ success: boolean; newPointsBalance?: number }> {
  if (!auth.currentUser) return { success: false };

  const nowIso = new Date().toISOString();
  try {
    await saveSocialFollowClaimToFirestore({
      ...claim,
      status: 'revoked',
      revokedAt: nowIso,
      updatedAt: nowIso,
    });

    const walletRef = doc(db, 'wallets', claim.customerId);
    const walletSnap = await getDoc(walletRef);
    let nextPoints = 0;

    if (walletSnap.exists()) {
      const existing = walletSnap.data();
      const currentPoints = typeof existing.availablePoints === 'number' ? Math.round(existing.availablePoints) : 0;
      nextPoints = Math.max(0, currentPoints - 5);
      const nextPages = sanitizeSocialPages(existing.claimedSocialPages).filter((p) => p !== claim.pageId);

      await saveCustomerWalletToFirestore({
        customerId: claim.customerId,
        customerName: typeof existing.customerName === 'string' ? existing.customerName : claim.customerName,
        availablePoints: nextPoints,
        totalEarnedPoints: typeof existing.totalEarnedPoints === 'number' ? Math.round(existing.totalEarnedPoints) : currentPoints,
        totalRedeemedPoints: typeof existing.totalRedeemedPoints === 'number' ? Math.round(existing.totalRedeemedPoints) : 0,
        totalExpiredPoints: typeof existing.totalExpiredPoints === 'number' ? Math.round(existing.totalExpiredPoints) : 0,
        welcomeBonusClaimed: Boolean(existing.welcomeBonusClaimed),
        completedOrdersCount: typeof existing.completedOrdersCount === 'number' ? Math.round(existing.completedOrdersCount) : 0,
        claimedSocialPages: nextPages,
        lastDailyLoginDate: typeof existing.lastDailyLoginDate === 'string' ? existing.lastDailyLoginDate : undefined,
        nextExpirationDate: typeof existing.nextExpirationDate === 'string' ? existing.nextExpirationDate : undefined,
        updatedAt: nowIso,
      });
    }

    await saveLoyaltyTransactionToFirestore({
      id: `TXN-UNFOLLOW-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      customerId: claim.customerId,
      type: 'social_unfollow_deduction',
      points: -5,
      equivalentFils: -5,
      equivalentAed: -0.05,
      note: `خصم 5 نقاط بسبب إلغاء متابعة صفحة (${claim.pageId}) — حساب ${claim.handle}`,
      status: 'COMPLETED',
      createdAt: nowIso,
    });

    return { success: true, newPointsBalance: nextPoints };
  } catch (err) {
    console.warn('[Firestore] Failed revoking social follow claim:', err instanceof Error ? err.message : err);
    return { success: false };
  }
}

export interface MerchantPrivateRecord {
  merchantId: string;
  ownerUid?: string;
  username?: string;
  disabled?: boolean;
  phone?: string;
  notificationEmail?: string;
  iban?: string;
  commissionPercent?: number;
  totalSalesFils?: number;
  totalSalesAed?: number;
  subscriptionTier?: 'normal' | 'pro' | 'max' | 'custom';
  subscriptionStatus?: 'active' | 'pending' | 'cancelled' | 'expired';
  subscriptionStartedAt?: string;
  subscriptionRenewsAt?: string;
  autoRenew?: boolean;
  lastSubscriptionPaymentId?: string;
  lastSubscriptionAmountAed?: number;
  subscriptionPaymentProvider?: 'ziina' | 'stripe' | 'sandbox' | 'admin';
  pushEnabled?: boolean;
  pushSubscriptionCount?: number;
  updatedAt?: string;
}

const LEGACY_MERCHANT_PRIVATE_KEYS = [
  'iban',
  'notificationEmail',
  'phone',
  'contactPhone',
  'username',
  'disabled',
  'commissionPercent',
  'commissionRatePercent',
  'totalSalesFils',
  'totalSalesAed',
  'subscriptionTier',
  'subscriptionStatus',
  'subscriptionStartedAt',
  'subscriptionRenewsAt',
  'autoRenew',
  'lastSubscriptionPaymentId',
  'lastSubscriptionAmountAed',
  'subscriptionPaymentProvider',
  'pushEnabled',
  'pushSubscriptionCount',
  'tradeLicenseNumber',
  'ownerUid',
] as const;

function parseMerchantPrivateData(id: string, data: Record<string, unknown>): MerchantPrivateRecord {
  const totalSalesFils =
    typeof data.totalSalesFils === 'number'
      ? data.totalSalesFils
      : typeof data.totalSalesAed === 'number'
        ? Math.round(data.totalSalesAed * 100)
        : undefined;
  const totalSalesAed =
    typeof data.totalSalesFils === 'number'
      ? filsToAed(data.totalSalesFils)
      : typeof data.totalSalesAed === 'number'
        ? data.totalSalesAed
        : undefined;

  return {
    merchantId: (typeof data.merchantId === 'string' && data.merchantId) || id,
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : undefined,
    username: typeof data.username === 'string' && data.username ? data.username : undefined,
    disabled: typeof data.disabled === 'boolean' ? data.disabled : undefined,
    phone:
      typeof data.phone === 'string' && data.phone
        ? data.phone
        : typeof data.contactPhone === 'string' && data.contactPhone
          ? data.contactPhone
          : undefined,
    notificationEmail:
      typeof data.notificationEmail === 'string' ? data.notificationEmail : undefined,
    iban: typeof data.iban === 'string' ? data.iban : undefined,
    commissionPercent:
      typeof data.commissionPercent === 'number'
        ? data.commissionPercent
        : typeof data.commissionRatePercent === 'number'
          ? data.commissionRatePercent
          : undefined,
    totalSalesFils,
    totalSalesAed,
    subscriptionTier:
      data.subscriptionTier === 'normal' ||
      data.subscriptionTier === 'pro' ||
      data.subscriptionTier === 'max' ||
      data.subscriptionTier === 'custom'
        ? data.subscriptionTier
        : undefined,
    subscriptionStatus:
      data.subscriptionStatus === 'active' ||
      data.subscriptionStatus === 'pending' ||
      data.subscriptionStatus === 'cancelled' ||
      data.subscriptionStatus === 'expired'
        ? data.subscriptionStatus
        : undefined,
    subscriptionStartedAt:
      typeof data.subscriptionStartedAt === 'string' ? data.subscriptionStartedAt : undefined,
    subscriptionRenewsAt:
      typeof data.subscriptionRenewsAt === 'string' ? data.subscriptionRenewsAt : undefined,
    autoRenew: typeof data.autoRenew === 'boolean' ? data.autoRenew : undefined,
    lastSubscriptionPaymentId:
      typeof data.lastSubscriptionPaymentId === 'string'
        ? data.lastSubscriptionPaymentId
        : undefined,
    lastSubscriptionAmountAed:
      typeof data.lastSubscriptionAmountAed === 'number'
        ? data.lastSubscriptionAmountAed
        : undefined,
    subscriptionPaymentProvider:
      data.subscriptionPaymentProvider === 'ziina' ||
      data.subscriptionPaymentProvider === 'stripe' ||
      data.subscriptionPaymentProvider === 'sandbox' ||
      data.subscriptionPaymentProvider === 'admin'
        ? data.subscriptionPaymentProvider
        : undefined,
    pushEnabled: typeof data.pushEnabled === 'boolean' ? data.pushEnabled : undefined,
    pushSubscriptionCount:
      typeof data.pushSubscriptionCount === 'number' ? data.pushSubscriptionCount : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

/**
 * Builds the strictly public storefront payload for /merchants/{merchantId}.
 * NEVER includes private financial, contact, login, or subscription fields.
 */
export function buildPublicMerchantPayload(
  merchant: Partial<MerchantPartner> & { id: string },
  nowIso = new Date().toISOString()
): Record<string, unknown> {
  const isSpotlight =
    typeof merchant.isSpotlight === 'boolean'
      ? merchant.isSpotlight
      : merchant.subscriptionTier === 'max' && !merchant.disabled;

  const payload: Record<string, unknown> = {
    id: merchant.id.slice(0, 128),
    name: String(merchant.name || 'Flaster Partner').slice(0, 160),
    nameAr: String(merchant.nameAr || merchant.name || 'شريك فلاستر').slice(0, 160),
    category: String(merchant.category || 'restaurants_cafeterias').slice(0, 64),
    neighborhood: String(merchant.neighborhood || 'Ras Al Khaimah').slice(0, 120),
    neighborhoodAr: String(merchant.neighborhoodAr || 'رأس الخيمة').slice(0, 120),
    isOpen: merchant.isOpen !== false,
    offersDelivery: Boolean(merchant.offersDelivery ?? false),
    deliveryFeeFils:
      typeof merchant.deliveryFeeFils === 'number' && Number.isFinite(merchant.deliveryFeeFils)
        ? Math.max(0, Math.round(merchant.deliveryFeeFils))
        : 0,
    minDeliveryOrderFils:
      typeof merchant.minDeliveryOrderFils === 'number' && Number.isFinite(merchant.minDeliveryOrderFils)
        ? Math.max(0, Math.round(merchant.minDeliveryOrderFils))
        : 0,
    acceptsCardAtRestaurant: merchant.acceptsCardAtRestaurant !== false,
    isVerified: Boolean(merchant.isVerified ?? true),
    isSpotlight: Boolean(isSpotlight),
    activeListingsCount: Math.max(0, Math.round(Number(merchant.activeListingsCount || 0))),
    rating:
      typeof merchant.rating === 'number' && Number.isFinite(merchant.rating)
        ? Math.min(5, Math.max(0, Number(merchant.rating)))
        : 4.9,
    updatedAt: nowIso,
  };
  if (typeof merchant.lat === 'number' && Number.isFinite(merchant.lat)) payload.lat = merchant.lat;
  if (typeof merchant.lng === 'number' && Number.isFinite(merchant.lng)) payload.lng = merchant.lng;
  if (typeof merchant.address === 'string' && merchant.address.trim()) {
    payload.address = merchant.address.slice(0, 240);
  }
  if (typeof merchant.addressAr === 'string' && merchant.addressAr.trim()) {
    payload.addressAr = merchant.addressAr.slice(0, 240);
  }
  if (typeof merchant.avatar === 'string' && merchant.avatar.trim()) {
    payload.avatar = merchant.avatar.slice(0, 1000);
  }
  return payload;
}

/**
 * Builds the strictly private business/financial payload for /merchants_private/{merchantId}.
 */
export function buildPrivateMerchantPayload(
  merchant: Partial<MerchantPartner> & { id: string; ownerUid?: string },
  nowIso = new Date().toISOString()
): Record<string, unknown> {
  const totalSalesAed =
    typeof merchant.totalSalesAed === 'number' && Number.isFinite(merchant.totalSalesAed)
      ? Math.max(0, merchant.totalSalesAed)
      : 0;
  const totalSalesFils =
    typeof merchant.totalSalesFils === 'number' && Number.isFinite(merchant.totalSalesFils)
      ? Math.max(0, Math.round(merchant.totalSalesFils))
      : Math.round(totalSalesAed * 100);

  const payload: Record<string, unknown> = {
    merchantId: merchant.id.slice(0, 128),
    commissionPercent:
      typeof merchant.commissionPercent === 'number' && Number.isFinite(merchant.commissionPercent)
        ? Math.min(100, Math.max(0, merchant.commissionPercent))
        : 15,
    totalSalesAed,
    totalSalesFils,
    updatedAt: nowIso,
  };
  if (merchant.ownerUid) payload.ownerUid = String(merchant.ownerUid).slice(0, 128);
  if (merchant.username) payload.username = String(merchant.username).slice(0, 80);
  if (typeof merchant.disabled === 'boolean') payload.disabled = merchant.disabled;
  if (merchant.phone) payload.phone = String(merchant.phone).slice(0, 32);
  if (merchant.notificationEmail !== undefined) {
    payload.notificationEmail = String(merchant.notificationEmail || '').trim().toLowerCase().slice(0, 200);
  }
  if (merchant.iban) payload.iban = String(merchant.iban).slice(0, 64);
  if (merchant.subscriptionTier) payload.subscriptionTier = merchant.subscriptionTier;
  if (merchant.subscriptionStatus) payload.subscriptionStatus = merchant.subscriptionStatus;
  if (merchant.subscriptionStartedAt) {
    payload.subscriptionStartedAt = String(merchant.subscriptionStartedAt).slice(0, 64);
  }
  if (merchant.subscriptionRenewsAt) {
    payload.subscriptionRenewsAt = String(merchant.subscriptionRenewsAt).slice(0, 64);
  }
  if (typeof merchant.autoRenew === 'boolean') payload.autoRenew = merchant.autoRenew;
  if (merchant.lastSubscriptionPaymentId) {
    payload.lastSubscriptionPaymentId = String(merchant.lastSubscriptionPaymentId).slice(0, 160);
  }
  if (typeof merchant.lastSubscriptionAmountAed === 'number' && Number.isFinite(merchant.lastSubscriptionAmountAed)) {
    payload.lastSubscriptionAmountAed = Math.max(0, merchant.lastSubscriptionAmountAed);
  }
  if (merchant.subscriptionPaymentProvider) {
    payload.subscriptionPaymentProvider = merchant.subscriptionPaymentProvider;
  }
  if (typeof merchant.pushEnabled === 'boolean') payload.pushEnabled = merchant.pushEnabled;
  if (typeof merchant.pushSubscriptionCount === 'number' && Number.isFinite(merchant.pushSubscriptionCount)) {
    payload.pushSubscriptionCount = Math.max(0, Math.round(merchant.pushSubscriptionCount));
  }
  return payload;
}

/**
 * Merges public /merchants records with private /merchants_private records for Admin or owning Merchant views.
 */
export function mergePublicAndPrivateMerchants(
  publicMerchants: MerchantPartner[],
  privateMap: Record<string, MerchantPrivateRecord>
): MerchantPartner[] {
  return publicMerchants.map((pub) => {
    const priv = privateMap[pub.id];
    if (!priv) return pub;
    return {
      ...pub,
      username: priv.username ?? pub.username,
      disabled: priv.disabled !== undefined ? priv.disabled : pub.disabled,
      phone: priv.phone ?? pub.phone,
      notificationEmail:
        priv.notificationEmail !== undefined ? priv.notificationEmail : pub.notificationEmail,
      iban: priv.iban ?? pub.iban,
      commissionPercent:
        typeof priv.commissionPercent === 'number' ? priv.commissionPercent : pub.commissionPercent,
      totalSalesAed:
        typeof priv.totalSalesAed === 'number' ? priv.totalSalesAed : pub.totalSalesAed,
      totalSalesFils:
        typeof priv.totalSalesFils === 'number' ? priv.totalSalesFils : pub.totalSalesFils,
      subscriptionTier: priv.subscriptionTier ?? pub.subscriptionTier,
      subscriptionStatus: priv.subscriptionStatus ?? pub.subscriptionStatus,
      subscriptionStartedAt: priv.subscriptionStartedAt ?? pub.subscriptionStartedAt,
      subscriptionRenewsAt: priv.subscriptionRenewsAt ?? pub.subscriptionRenewsAt,
      autoRenew: priv.autoRenew !== undefined ? priv.autoRenew : pub.autoRenew,
      lastSubscriptionPaymentId:
        priv.lastSubscriptionPaymentId ?? pub.lastSubscriptionPaymentId,
      lastSubscriptionAmountAed:
        priv.lastSubscriptionAmountAed !== undefined
          ? priv.lastSubscriptionAmountAed
          : pub.lastSubscriptionAmountAed,
      subscriptionPaymentProvider:
        priv.subscriptionPaymentProvider ?? pub.subscriptionPaymentProvider,
      pushEnabled: priv.pushEnabled !== undefined ? priv.pushEnabled : pub.pushEnabled,
      pushSubscriptionCount:
        typeof priv.pushSubscriptionCount === 'number'
          ? priv.pushSubscriptionCount
          : pub.pushSubscriptionCount,
    };
  });
}

/**
 * Subscribes to PUBLIC storefront merchant info in Firestore /merchants.
 * Private business data (IBAN, phone, notificationEmail, username, commission, sales, subscriptions)
 * lives exclusively in /merchants_private/{merchantId}.
 */
export function subscribeToMerchantPartners(
  onUpdate: (merchants: MerchantPartner[]) => void
): Unsubscribe {
  try {
    const q = query(collection(db, 'merchants'), where('isVerified', 'in', [true, false]));
    return onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          const list: MerchantPartner[] = [];
          snap.forEach((d) => {
            const data = d.data();
            const id = data.id || d.id;
            list.push({
              id,
              name: data.name || 'Flaster Partner',
              nameAr: data.nameAr || 'شريك فلاستر',
              category: data.category || 'restaurants_cafeterias',
              neighborhood: data.neighborhood || 'Ras Al Khaimah',
              neighborhoodAr: data.neighborhoodAr || 'رأس الخيمة',
              commissionPercent: 15,
              isOpen: data.isOpen !== false,
              offersDelivery: Boolean(data.offersDelivery ?? false),
              deliveryFeeFils:
                typeof data.deliveryFeeFils === 'number' ? Math.max(0, Math.round(data.deliveryFeeFils)) : 0,
              minDeliveryOrderFils:
                typeof data.minDeliveryOrderFils === 'number'
                  ? Math.max(0, Math.round(data.minDeliveryOrderFils))
                  : 0,
              acceptsCardAtRestaurant: data.acceptsCardAtRestaurant !== false,
              isVerified: Boolean(data.isVerified ?? true),
              isSpotlight: Boolean(
                data.isSpotlight ?? (data.subscriptionTier === 'max' && !data.disabled)
              ),
              totalSalesAed: 0,
              totalSalesFils: 0,
              activeListingsCount: data.activeListingsCount || 0,
              rating: data.rating || 4.9,
              lat: typeof data.lat === 'number' ? data.lat : undefined,
              lng: typeof data.lng === 'number' ? data.lng : undefined,
              address: data.address,
              addressAr: data.addressAr,
              avatar: data.avatar,
            });
          });
          onUpdate(list);
          return;
        }
        onUpdate([]);
      },
      () => {
        onUpdate([]);
      }
    );
  } catch {
    onUpdate([]);
    return () => {};
  }
}

/**
 * Admin-only realtime subscription to /merchants_private for sensitive restaurant business/financial fields.
 */
export function subscribeToMerchantPrivatePartners(
  onUpdate: (privateMap: Record<string, MerchantPrivateRecord>) => void
): Unsubscribe {
  try {
    return onSnapshot(
      collection(db, 'merchants_private'),
      (snap) => {
        const map: Record<string, MerchantPrivateRecord> = {};
        snap.forEach((d) => {
          const rec = parseMerchantPrivateData(d.id, d.data() as Record<string, unknown>);
          map[rec.merchantId] = rec;
        });
        onUpdate(map);
      },
      (err) => {
        console.warn('[Firestore] subscribeToMerchantPrivatePartners:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes to a single restaurant's private record at /merchants_private/{merchantId}
 * (accessible only by Admin or owning Merchant).
 */
export function subscribeToSingleMerchantPrivate(
  merchantId: string,
  onUpdate: (record: MerchantPrivateRecord | null) => void
): Unsubscribe {
  if (!merchantId) return () => {};
  try {
    return onSnapshot(
      doc(db, 'merchants_private', merchantId),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(null);
          return;
        }
        onUpdate(parseMerchantPrivateData(snap.id, snap.data() as Record<string, unknown>));
      },
      () => {
        // Silent fallback when authenticated via custom merchant token instead of Firebase Auth
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Safe, idempotent Admin migration:
 * Copies any legacy private fields still sitting inside /merchants/{id} into /merchants_private/{id}
 * (without overwriting newer private values), waits for confirmation, and then rewrites
 * /merchants/{id} with strictly public storefront fields only.
 */
export async function migrateLegacyMerchantPrivateFieldsInFirestore(): Promise<{
  scanned: number;
  migrated: number;
  alreadyClean: number;
  errors: string[];
}> {
  const result = { scanned: 0, migrated: 0, alreadyClean: 0, errors: [] as string[] };
  try {
    const snap = await getDocs(
      query(collection(db, 'merchants'), where('isVerified', 'in', [true, false]))
    );
    const nowIso = new Date().toISOString();

    for (const d of snap.docs) {
      result.scanned += 1;
      const raw = d.data() as Record<string, unknown>;
      const id = (typeof raw.id === 'string' && raw.id) || d.id;

      const hasLegacyPrivateKey = LEGACY_MERCHANT_PRIVATE_KEYS.some(
        (k) => Object.prototype.hasOwnProperty.call(raw, k) && raw[k] !== undefined
      );

      // Check existing private doc
      let existingPrivate: Record<string, unknown> | null = null;
      try {
        const privSnap = await getDoc(doc(db, 'merchants_private', id));
        if (privSnap.exists()) {
          existingPrivate = privSnap.data() as Record<string, unknown>;
        }
      } catch (err) {
        result.errors.push(`Read private ${id}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }

      if (!hasLegacyPrivateKey && existingPrivate) {
        result.alreadyClean += 1;
        continue;
      }

      try {
        // Step 1: Merge legacy private fields into /merchants_private/{id} without overwriting newer private data
        const legacyPrivate = parseMerchantPrivateData(id, raw);
        const currentPrivate = existingPrivate ? parseMerchantPrivateData(id, existingPrivate) : null;

        const mergedPrivateInput: Partial<MerchantPartner> & { id: string; ownerUid?: string } = {
          id,
          ownerUid: currentPrivate?.ownerUid ?? legacyPrivate.ownerUid,
          username: currentPrivate?.username ?? legacyPrivate.username,
          disabled:
            currentPrivate?.disabled !== undefined
              ? currentPrivate.disabled
              : legacyPrivate.disabled,
          phone: currentPrivate?.phone ?? legacyPrivate.phone,
          notificationEmail:
            currentPrivate?.notificationEmail !== undefined && currentPrivate.notificationEmail !== ''
              ? currentPrivate.notificationEmail
              : legacyPrivate.notificationEmail,
          iban: currentPrivate?.iban ?? legacyPrivate.iban,
          commissionPercent:
            typeof currentPrivate?.commissionPercent === 'number'
              ? currentPrivate.commissionPercent
              : typeof legacyPrivate.commissionPercent === 'number'
                ? legacyPrivate.commissionPercent
                : 15,
          totalSalesFils:
            typeof currentPrivate?.totalSalesFils === 'number'
              ? currentPrivate.totalSalesFils
              : legacyPrivate.totalSalesFils ?? 0,
          totalSalesAed:
            typeof currentPrivate?.totalSalesAed === 'number'
              ? currentPrivate.totalSalesAed
              : legacyPrivate.totalSalesAed ?? 0,
          subscriptionTier: currentPrivate?.subscriptionTier ?? legacyPrivate.subscriptionTier,
          subscriptionStatus:
            currentPrivate?.subscriptionStatus ?? legacyPrivate.subscriptionStatus,
          subscriptionStartedAt:
            currentPrivate?.subscriptionStartedAt ?? legacyPrivate.subscriptionStartedAt,
          subscriptionRenewsAt:
            currentPrivate?.subscriptionRenewsAt ?? legacyPrivate.subscriptionRenewsAt,
          autoRenew:
            currentPrivate?.autoRenew !== undefined
              ? currentPrivate.autoRenew
              : legacyPrivate.autoRenew,
          lastSubscriptionPaymentId:
            currentPrivate?.lastSubscriptionPaymentId ?? legacyPrivate.lastSubscriptionPaymentId,
          lastSubscriptionAmountAed:
            currentPrivate?.lastSubscriptionAmountAed !== undefined
              ? currentPrivate.lastSubscriptionAmountAed
              : legacyPrivate.lastSubscriptionAmountAed,
          subscriptionPaymentProvider:
            currentPrivate?.subscriptionPaymentProvider ??
            legacyPrivate.subscriptionPaymentProvider,
          pushEnabled:
            currentPrivate?.pushEnabled !== undefined
              ? currentPrivate.pushEnabled
              : legacyPrivate.pushEnabled,
          pushSubscriptionCount:
            typeof currentPrivate?.pushSubscriptionCount === 'number'
              ? currentPrivate.pushSubscriptionCount
              : legacyPrivate.pushSubscriptionCount,
        };

        const privatePayload = buildPrivateMerchantPayload(mergedPrivateInput, nowIso);
        await setDoc(doc(db, 'merchants_private', id), privatePayload, { merge: true });

        // Step 2: ONLY AFTER private write succeeds, overwrite /merchants/{id} with strictly public fields
        if (hasLegacyPrivateKey) {
          const cleanPublicPayload = buildPublicMerchantPayload(
            {
              id,
              name: typeof raw.name === 'string' ? raw.name : id,
              nameAr: typeof raw.nameAr === 'string' ? raw.nameAr : String(raw.name || id),
              category: (raw.category as MerchantPartner['category']) || 'restaurants_cafeterias',
              neighborhood:
                typeof raw.neighborhood === 'string' ? raw.neighborhood : 'Ras Al Khaimah',
              neighborhoodAr:
                typeof raw.neighborhoodAr === 'string' ? raw.neighborhoodAr : 'رأس الخيمة',
              isOpen: raw.isOpen !== false,
              offersDelivery: Boolean(raw.offersDelivery ?? false),
              isVerified: Boolean(raw.isVerified ?? true),
              isSpotlight:
                typeof raw.isSpotlight === 'boolean'
                  ? raw.isSpotlight
                  : mergedPrivateInput.subscriptionTier === 'max' && !mergedPrivateInput.disabled,
              activeListingsCount:
                typeof raw.activeListingsCount === 'number' ? raw.activeListingsCount : 0,
              rating: typeof raw.rating === 'number' ? raw.rating : 4.9,
              lat: typeof raw.lat === 'number' ? raw.lat : undefined,
              lng: typeof raw.lng === 'number' ? raw.lng : undefined,
              address: typeof raw.address === 'string' ? raw.address : undefined,
              addressAr: typeof raw.addressAr === 'string' ? raw.addressAr : undefined,
              avatar: typeof raw.avatar === 'string' ? raw.avatar : undefined,
            },
            nowIso
          );
          await setDoc(doc(db, 'merchants', id), cleanPublicPayload);
        }

        result.migrated += 1;
      } catch (err) {
        result.errors.push(`Migrate ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
}

/**
 * Subscribes to platform settings (Business Name, Support Phone, Default Commission, Loyalty) in Firestore.
 */
export function subscribeToPlatformSettings(
  onUpdate: (settings: PlatformSettings) => void
): Unsubscribe {
  try {
    const settingsRef = doc(db, 'settings', 'global');
    return onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          onUpdate({
            ...DEFAULT_PLATFORM_SETTINGS,
            businessName: data.businessName || DEFAULT_PLATFORM_SETTINGS.businessName,
            businessNameEn: data.businessNameEn || data.businessName || DEFAULT_PLATFORM_SETTINGS.businessNameEn,
            businessNameAr: data.businessNameAr || DEFAULT_PLATFORM_SETTINGS.businessNameAr,
            supportPhoneE164:
              data.supportPhoneE164 || DEFAULT_PLATFORM_SETTINGS.supportPhoneE164,
            supportWhatsappDigits:
              data.supportWhatsappDigits || DEFAULT_PLATFORM_SETTINGS.supportWhatsappDigits,
            supportEmail: data.supportEmail || DEFAULT_PLATFORM_SETTINGS.supportEmail,
            defaultCommissionPercent:
              typeof data.defaultCommissionPercent === 'number'
                ? data.defaultCommissionPercent
                : DEFAULT_PLATFORM_SETTINGS.defaultCommissionPercent,
            welcomeBonusPoints:
              typeof data.welcomeBonusPoints === 'number'
                ? Math.max(0, Math.round(data.welcomeBonusPoints))
                : DEFAULT_PLATFORM_SETTINGS.welcomeBonusPoints,
            pointsPerAed:
              typeof data.pointsPerAed === 'number'
                ? Math.max(1, Math.round(data.pointsPerAed))
                : DEFAULT_PLATFORM_SETTINGS.pointsPerAed,
            sequentialInvoiceCounter:
              typeof data.sequentialInvoiceCounter === 'number'
                ? data.sequentialInvoiceCounter
                : DEFAULT_PLATFORM_SETTINGS.sequentialInvoiceCounter,
            subscriptionPlans: sanitizeSubscriptionPlans(data.subscriptionPlans),
          });
        } else {
          onUpdate(DEFAULT_PLATFORM_SETTINGS);
        }
      },
      () => {
        onUpdate(DEFAULT_PLATFORM_SETTINGS);
      }
    );
  } catch {
    onUpdate(DEFAULT_PLATFORM_SETTINGS);
    return () => {};
  }
}

/**
 * Saves platform settings to Firestore (Admin only).
 */
export async function savePlatformSettingsToFirestore(
  settings: Partial<PlatformSettings>,
  changedBy?: string
): Promise<void> {
  const path = 'settings/global';
  try {
    const cleanPlans = sanitizeSubscriptionPlans(settings.subscriptionPlans);
    const payload: Record<string, unknown> = {
      businessName: settings.businessName || settings.businessNameEn || DEFAULT_PLATFORM_SETTINGS.businessName,
      businessNameEn: settings.businessNameEn || settings.businessName || DEFAULT_PLATFORM_SETTINGS.businessNameEn,
      businessNameAr: settings.businessNameAr || DEFAULT_PLATFORM_SETTINGS.businessNameAr,
      supportPhoneE164: (
        settings.supportPhoneE164 || DEFAULT_PLATFORM_SETTINGS.supportPhoneE164
      ).slice(0, 32),
      supportWhatsappDigits: (
        settings.supportWhatsappDigits || DEFAULT_PLATFORM_SETTINGS.supportWhatsappDigits
      ).slice(0, 32),
      supportEmail: (settings.supportEmail || DEFAULT_PLATFORM_SETTINGS.supportEmail).slice(
        0,
        120
      ),
      defaultCommissionPercent:
        typeof settings.defaultCommissionPercent === 'number'
          ? settings.defaultCommissionPercent
          : 15,
      welcomeBonusPoints:
        typeof settings.welcomeBonusPoints === 'number'
          ? Math.max(0, Math.round(settings.welcomeBonusPoints))
          : DEFAULT_PLATFORM_SETTINGS.welcomeBonusPoints,
      pointsPerAed:
        typeof settings.pointsPerAed === 'number'
          ? Math.max(1, Math.round(settings.pointsPerAed))
          : DEFAULT_PLATFORM_SETTINGS.pointsPerAed,
      sequentialInvoiceCounter:
        typeof settings.sequentialInvoiceCounter === 'number'
          ? settings.sequentialInvoiceCounter
          : 1001,
      updatedBy: changedBy || 'admin',
      updatedAt: new Date().toISOString(),
    };
    if (cleanPlans) {
      payload.subscriptionPlans = cleanPlans;
    }

    await setDoc(doc(db, 'settings', 'global'), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Saves a commission change and writes an immutable audit log entry in Firestore (Admin only).
 */
export async function saveMerchantCommissionToFirestore(
  merchant: MerchantPartner,
  newCommission: number,
  changedBy: string
): Promise<CommissionAuditLog> {
  const nowIso = new Date().toISOString();
  const logEntry: CommissionAuditLog = {
    id: `CLOG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    merchantId: merchant.id,
    merchantName: merchant.name,
    changedBy: changedBy.slice(0, 200),
    oldValue: merchant.commissionPercent,
    newValue: newCommission,
    timestamp: nowIso,
    changedAt: nowIso,
  };

  try {
    await setDoc(
      doc(db, 'merchants_private', merchant.id),
      {
        merchantId: merchant.id,
        commissionPercent: newCommission,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await setDoc(doc(db, 'commission_logs', logEntry.id), logEntry);
  } catch {
    // Server API also persists and logs authoritatively
  }

  return logEntry;
}

/**
 * Subscribes to live updates of a single surplus item
 */
export function subscribeToItemStock(
  itemId: string,
  onStockChange: (newStock: number, isSoldOut: boolean) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  try {
    const docRef = doc(db, 'surplus_items', itemId);
    return onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as FirestoreSurplusItem;
          onStockChange(
            data.stockRemaining,
            data.stockRemaining <= 0 || data.status === 'sold_out'
          );
        }
      },
      (err) => {
        console.warn('[Firestore] subscribeToItemStock error:', err.message);
        onError?.(err);
      }
    );
  } catch (err) {
    console.warn('[Firestore] subscribeToItemStock init error:', err instanceof Error ? err.message : err);
    return () => {};
  }
}

/**
 * Fetches user profile from Firestore /users/{uid}
 */
export async function fetchUserProfileFromFirestore(uid: string) {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

/**
 * Persists an order document to Firestore /orders/{orderId} (strictly adhering to firestore.rules isValidOrder)
 */
export async function saveOrderToFirestore(order: Order, customerUid?: string): Promise<void> {
  if (!auth.currentUser) {
    // Guest orders are persisted authoritatively on the backend (/api/orders/create)
    return;
  }

  try {
    const nowIso = new Date().toISOString();
    const safePayload: Record<string, unknown> = {
      id: order.id,
      code: order.code,
      invoiceNumber: order.invoiceNumber || order.receiptNumber || `INV-${order.id.slice(-6).toUpperCase()}`,
      customerId: auth.currentUser.uid || customerUid || order.customerId || 'anonymous',
      customerName: (order.customerName || 'Flaster Customer').slice(0, 120),
      customerPhone: (order.customerPhone || '+971500000000').slice(0, 32),
      deliveryAddress: (order.deliveryAddress || '').slice(0, 300),
      merchantId: order.item.merchant.id || order.item.merchant.name,
      subtotalFils: order.subtotalFils ?? Math.round(order.totalAed * 100),
      serviceFeeFils:
        order.serviceFeeFils ?? CUSTOMER_SERVICE_FEE_FILS * Math.max(1, order.quantity || 1),
      deliveryFeeFils: Math.max(0, Math.round(order.deliveryFeeFils ?? 0)),
      pointsDiscountFils: order.pointsDiscountFils ?? Math.round((order.pointsDiscountAed || 0) * 100),
      pointsRedeemed: order.pointsRedeemed ?? 0,
      totalFils: order.totalFils ?? Math.round(order.totalAed * 100),
      status: order.workflowStatus || 'placed',
      workflowStatus: order.workflowStatus || 'placed',
      fulfillmentType: order.fulfillmentType === 'delivery' ? 'delivery' : 'pickup',
      paymentMethod: order.paymentMethod,
      pickupCode: (order.pickupCode || order.code || '').slice(0, 32),
      refundStatus: order.refundStatus || 'none',
      createdAt: order.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (typeof order.commissionPercentAtOrder === 'number' && Number.isFinite(order.commissionPercentAtOrder)) {
      safePayload.commissionPercentAtOrder = Number(order.commissionPercentAtOrder.toFixed(2));
    }
    if (typeof order.platformCommissionFils === 'number' && Number.isFinite(order.platformCommissionFils)) {
      safePayload.platformCommissionFils = Math.max(0, Math.round(order.platformCommissionFils));
    }
    if (typeof order.merchantEarningsFils === 'number' && Number.isFinite(order.merchantEarningsFils)) {
      safePayload.merchantEarningsFils = Math.max(0, Math.round(order.merchantEarningsFils));
    }
    if (order.subscriptionTierAtOrder) {
      safePayload.subscriptionTierAtOrder = order.subscriptionTierAtOrder;
    }
    if (order.refundReason) {
      safePayload.refundReason = order.refundReason.slice(0, 240);
    }
    if (order.refundedAt) {
      safePayload.refundedAt = order.refundedAt;
    }

    await setDoc(doc(db, 'orders', order.id), safePayload, { merge: true });
  } catch (err) {
    console.warn('[Firestore] Deferred order write (authoritative copy stored on backend):', err instanceof Error ? err.message : err);
  }
}

/**
 * Persists a merchant partner across TWO collections (Admin only):
 * - /merchants/{merchantId}: strictly public storefront info (name, category, neighborhood, open/delivery, location)
 * - /merchants_private/{merchantId}: private business/financial info (IBAN, phone, notificationEmail, username, commission, sales, subscriptions)
 */
export async function saveMerchantPartnerToFirestore(merchant: MerchantPartner): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const publicPayload = buildPublicMerchantPayload(merchant, nowIso);
    const privatePayload = buildPrivateMerchantPayload(merchant, nowIso);

    // Write private record first so no data is ever lost, then overwrite public doc cleanly
    await setDoc(doc(db, 'merchants_private', merchant.id), privatePayload, { merge: true });
    await setDoc(doc(db, 'merchants', merchant.id), publicPayload);
  } catch (err) {
    console.warn('[Firestore] Deferred merchant write (backend authoritative):', err instanceof Error ? err.message : err);
  }
}

/**
 * Updates a merchant's fallback notification email strictly inside /merchants_private/{merchantId}.
 */
export async function updateMerchantNotificationEmailInFirestore(
  merchantId: string,
  notificationEmail: string
): Promise<boolean> {
  try {
    await setDoc(
      doc(db, 'merchants_private', merchantId),
      {
        merchantId,
        notificationEmail: notificationEmail.trim().toLowerCase(),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred merchant notification email write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Updates a merchant's cached Web Push enabled status strictly inside /merchants_private/{merchantId}.
 */
export async function updateMerchantPushStatusInFirestore(
  merchantId: string,
  pushEnabled: boolean,
  pushSubscriptionCount: number
): Promise<boolean> {
  try {
    await setDoc(
      doc(db, 'merchants_private', merchantId),
      {
        merchantId,
        pushEnabled: Boolean(pushEnabled),
        pushSubscriptionCount: Math.max(0, Math.round(pushSubscriptionCount)),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred merchant push status write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Updates only a merchant's Open/Closed status in Firestore /merchants/{merchantId}.
 */
export async function updateMerchantOpenStatusInFirestore(
  merchantId: string,
  isOpen: boolean
): Promise<boolean> {
  try {
    await setDoc(
      doc(db, 'merchants', merchantId),
      {
        isOpen: Boolean(isOpen),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred merchant open-status write (backend authoritative):', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Updates only a merchant's direct delivery availability in Firestore /merchants/{merchantId}.
 */
export async function updateMerchantDeliveryStatusInFirestore(
  merchantId: string,
  offersDelivery: boolean
): Promise<boolean> {
  try {
    await setDoc(
      doc(db, 'merchants', merchantId),
      {
        offersDelivery: Boolean(offersDelivery),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred merchant delivery-status write (backend authoritative):', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Permanently deletes a merchant partner document from BOTH /merchants and /merchants_private (Admin only)
 */
export async function deleteMerchantPartnerFromFirestore(merchantId: string): Promise<void> {
  try {
    await Promise.allSettled([
      deleteDoc(doc(db, 'merchants', merchantId)),
      deleteDoc(doc(db, 'merchants_private', merchantId)),
    ]);
  } catch (err) {
    console.warn('[Firestore] Deferred merchant delete:', err instanceof Error ? err.message : err);
  }
}

/**
 * Persists a surplus food item to Firestore /surplus_items/{itemId} strictly adhering to firestore.rules isValidSurplusItem
 */
export async function saveSurplusItemToFirestore(item: SurplusItem): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const rawDiscountedFils = Math.round(
      item.discountedPriceFils ?? aedToFils(item.discountedPrice || 0)
    );
    const discountedPriceFils = Math.max(MIN_MERCHANT_ITEM_PRICE_FILS, rawDiscountedFils);
    const originalPriceFils = Math.max(
      discountedPriceFils,
      Math.round(item.originalPriceFils ?? aedToFils(item.originalPrice || 0))
    );
    const allergensStr = Array.isArray(item.allergens)
      ? item.allergens.join(', ').slice(0, 500)
      : '';
    const ingredientsStr =
      typeof item.ingredients === 'string'
        ? item.ingredients.slice(0, 1000)
        : item.ingredients
          ? `${item.ingredients.ar || ''} ${item.ingredients.en || ''}`.trim().slice(0, 1000)
          : '';

    const payload: Record<string, unknown> = {
      id: item.id.slice(0, 128),
      merchantId: (item.merchant?.id || 'flaster-partner').slice(0, 128),
      merchantName: (item.merchant?.name || 'Flaster Partner').slice(0, 160),
      merchantNameAr: (item.merchant?.nameAr || 'شريك فلاستر').slice(0, 160),
      titleEn: (item.title?.en || item.title?.ar || 'Fresh Food Item').slice(0, 200),
      titleAr: (item.title?.ar || item.title?.en || 'صنف طعام طازج').slice(0, 200),
      descriptionEn: (item.description?.en || '').slice(0, 1000),
      descriptionAr: (item.description?.ar || '').slice(0, 1000),
      category: item.category || 'gourmet',
      offerType: item.offerType === 'discounted' ? 'discounted' : 'surplus',
      imageUrl: (item.imageUrl || '').slice(0, 500000),
      originalPriceFils,
      discountedPriceFils,
      initialStock: Math.max(0, Math.round(item.stockRemaining || 0)),
      stockRemaining: Math.max(0, Math.round(item.stockRemaining || 0)),
      pickupStart: (item.pickupStart || '20:00').slice(0, 32),
      pickupEnd: (item.pickupEnd || '22:30').slice(0, 32),
      pickupDate: item.pickupDate || 'today',
      isHalal: item.isHalal ?? true,
      deliveryAvailable: item.deliveryAvailable !== false,
      co2SavedKg: item.co2SavedKg ?? 2.5,
      status: (item.stockRemaining || 0) > 0 ? 'active' : 'sold_out',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (item.expiryTime) payload.expiryTime = String(item.expiryTime).slice(0, 64);
    if (allergensStr) payload.allergens = allergensStr;
    if (ingredientsStr) payload.ingredients = ingredientsStr;

    await setDoc(doc(db, 'surplus_items', item.id), payload, { merge: true });
  } catch (err) {
    console.warn('[Firestore] Deferred surplus item write:', err instanceof Error ? err.message : err);
  }
}

/**
 * Permanently deletes a surplus food item from Firestore /surplus_items/{itemId} (Admin only)
 */
export async function deleteSurplusItemFromFirestore(itemId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'surplus_items', itemId));
  } catch (err) {
    console.warn('[Firestore] Deferred surplus item delete:', err instanceof Error ? err.message : err);
  }
}

const LEGACY_MOCK_SURPLUS_IDS = [
  'item-sharisha-1',
  'item-1',
  'item-2',
  'item-3',
  'item-4',
  'item-5',
  'item-6',
  'item-7',
  'item-8',
];

const LEGACY_MOCK_MERCHANT_IDS = [
  'merchant-alsharisha-heritage',
  'merchant-waldorf',
  'merchant-alhamra-patisserie',
  'merchant-aldhait-green',
  'merchant-umrashid-home',
  'merchant-alnakheel-roastery',
  'merchant-qasralsham',
  'merchant-sharisha-bakeries',
  'merchant-rixos',
  'merchant-crust-ferment',
  'merchant-cove-rotana',
  'merchant-seven-waves',
  'merchant-alnakheel-organic',
  'merchant-albait-alqadeem',
];

const LEGACY_MOCK_ORDER_IDS = ['ord-initial-1'];

/**
 * Deletes any previously seeded demo/mock documents from Firestore (Admin only).
 */
export async function purgeLegacyMockDataFromFirestore(): Promise<{ deletedCount: number }> {
  let deletedCount = 0;
  const tasks: Promise<void>[] = [];

  for (const id of LEGACY_MOCK_SURPLUS_IDS) {
    tasks.push(
      deleteDoc(doc(db, 'surplus_items', id))
        .then(() => {
          deletedCount += 1;
        })
        .catch(() => {})
    );
  }
  for (const id of LEGACY_MOCK_MERCHANT_IDS) {
    tasks.push(
      deleteDoc(doc(db, 'merchants', id))
        .then(() => {
          deletedCount += 1;
        })
        .catch(() => {})
    );
    tasks.push(deleteDoc(doc(db, 'merchants_private', id)).catch(() => {}));
  }
  for (const id of LEGACY_MOCK_ORDER_IDS) {
    tasks.push(
      deleteDoc(doc(db, 'orders', id))
        .then(() => {
          deletedCount += 1;
        })
        .catch(() => {})
    );
  }

  await Promise.all(tasks);
  return { deletedCount };
}

/**
 * Writes an immutable commission audit log entry to Firestore /commission_logs/{logId}
 */
export async function logCommissionChangeToFirestore(logEntry: CommissionAuditLog): Promise<void> {
  try {
    const timestamp = logEntry.timestamp || logEntry.changedAt || new Date().toISOString();
    await setDoc(doc(db, 'commission_logs', logEntry.id), {
      ...logEntry,
      timestamp,
      changedAt: timestamp,
    });
  } catch (err) {
    console.warn('[Firestore] Deferred commission log write (backend authoritative):', err instanceof Error ? err.message : err);
  }
}

/**
 * Persists an order's financial breakdown to Firestore /transaction_ledger/{orderId}.
 * Runs alongside the backend write so ledger entries survive restarts in all environments.
 */
export async function saveTransactionLedgerToFirestore(
  order: Order,
  customerUid?: string
): Promise<boolean> {
  if (!auth.currentUser) return false;
  try {
    const nowIso = new Date().toISOString();
    const subtotalFils = Math.max(
      0,
      Math.round(order.subtotalFils ?? aedToFils(order.totalAed ?? 0))
    );
    const serviceFeeFils = Math.max(0, Math.round(order.serviceFeeFils ?? 0));
    const pointsDiscountFils = Math.max(
      0,
      Math.round(order.pointsDiscountFils ?? aedToFils(order.pointsDiscountAed ?? 0))
    );
    const totalCustomerPaidFils = Math.max(
      0,
      Math.round(order.totalFils ?? aedToFils(order.totalAed ?? 0))
    );
    const deliveryFeeFils = Math.max(0, Math.round(order.deliveryFeeFils ?? 0));
    const commissionRatePercent =
      typeof order.commissionPercentAtOrder === 'number' &&
      Number.isFinite(order.commissionPercentAtOrder)
        ? Math.min(100, Math.max(0, Number(order.commissionPercentAtOrder.toFixed(2))))
        : 15;
    const platformCommissionFils = Math.max(
      0,
      Math.round(order.platformCommissionFils ?? Math.round((subtotalFils * commissionRatePercent) / 100))
    );
    const merchantNetEarningsFils = Math.max(
      0,
      Math.round(order.merchantEarningsFils ?? Math.max(0, subtotalFils - platformCommissionFils))
    );
    const netSettlementFils = platformCommissionFils + serviceFeeFils - pointsDiscountFils;
    const merchantOwesPlatformFils = Math.max(0, netSettlementFils);
    const platformOwesMerchantFils = Math.max(0, -netSettlementFils);
    const orderStatus = order.workflowStatus || (order.status === 'collected' ? 'completed' : order.status === 'cancelled' ? 'cancelled' : 'placed');

    const payload: Record<string, unknown> = {
      orderId: order.id.slice(0, 128),
      invoiceNumber: (
        order.invoiceNumber ||
        order.receiptNumber ||
        `INV-${order.id.slice(-6).toUpperCase()}`
      ).slice(0, 64),
      customerId: (auth.currentUser.uid || customerUid || order.customerId || 'anonymous').slice(0, 128),
      merchantId: (order.item.merchant.id || order.item.merchant.name).slice(0, 128),
      merchantName: (order.item.merchant.name || 'Flaster Partner').slice(0, 160),
      subtotalFils,
      serviceFeeFils,
      deliveryFeeFils,
      pointsDiscountFils,
      totalCustomerPaidFils,
      commissionRatePercent,
      platformCommissionFils,
      merchantNetEarningsFils,
      merchantOwesPlatformFils,
      platformOwesMerchantFils,
      paymentMethod: 'pay_at_restaurant',
      orderStatus,
      createdAt: (order.createdAt || nowIso).slice(0, 64),
      updatedAt: nowIso,
    };

    if (orderStatus === 'completed') {
      payload.completedAt = nowIso;
    }

    await setDoc(doc(db, 'transaction_ledger', order.id), payload, { merge: true });
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred transaction_ledger write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Updates an order's status inside Firestore /transaction_ledger/{orderId}.
 */
export async function updateTransactionLedgerStatusInFirestore(
  orderId: string,
  orderStatus: string,
  completedAt?: string
): Promise<boolean> {
  if (!auth.currentUser || !orderId) return false;
  try {
    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      orderStatus: orderStatus.slice(0, 32),
      updatedAt: nowIso,
    };
    if (orderStatus === 'completed') {
      updatePayload.completedAt = (completedAt || nowIso).slice(0, 64);
    }
    await setDoc(doc(db, 'transaction_ledger', orderId), updatePayload, { merge: true });
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred transaction_ledger status update:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Subscribes to /transaction_ledger (Admin realtime view).
 */
export function subscribeToTransactionLedger(
  onUpdate: (entries: TransactionLedgerEntry[]) => void
): Unsubscribe {
  try {
    return onSnapshot(
      collection(db, 'transaction_ledger'),
      (snap) => {
        const list: TransactionLedgerEntry[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            orderId: typeof data.orderId === 'string' ? data.orderId : d.id,
            invoiceNumber: typeof data.invoiceNumber === 'string' ? data.invoiceNumber : '',
            customerId: typeof data.customerId === 'string' ? data.customerId : undefined,
            merchantId: typeof data.merchantId === 'string' ? data.merchantId : '',
            merchantName: typeof data.merchantName === 'string' ? data.merchantName : undefined,
            subtotalFils: typeof data.subtotalFils === 'number' ? data.subtotalFils : 0,
            serviceFeeFils: typeof data.serviceFeeFils === 'number' ? data.serviceFeeFils : 0,
            deliveryFeeFils: typeof data.deliveryFeeFils === 'number' ? data.deliveryFeeFils : 0,
            pointsDiscountFils: typeof data.pointsDiscountFils === 'number' ? data.pointsDiscountFils : 0,
            totalCustomerPaidFils:
              typeof data.totalCustomerPaidFils === 'number' ? data.totalCustomerPaidFils : 0,
            commissionRatePercent:
              typeof data.commissionRatePercent === 'number' ? data.commissionRatePercent : 15,
            platformCommissionFils:
              typeof data.platformCommissionFils === 'number' ? data.platformCommissionFils : 0,
            merchantNetEarningsFils:
              typeof data.merchantNetEarningsFils === 'number' ? data.merchantNetEarningsFils : 0,
            merchantOwesPlatformFils:
              typeof data.merchantOwesPlatformFils === 'number' ? data.merchantOwesPlatformFils : 0,
            platformOwesMerchantFils:
              typeof data.platformOwesMerchantFils === 'number' ? data.platformOwesMerchantFils : 0,
            paymentMethod: typeof data.paymentMethod === 'string' ? data.paymentMethod : 'pay_at_restaurant',
            orderStatus: typeof data.orderStatus === 'string' ? data.orderStatus : 'placed',
            completedAt: typeof data.completedAt === 'string' ? data.completedAt : undefined,
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
          });
        });
        list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        onUpdate(list);
      },
      (err) => {
        console.warn('[Firestore] subscribeToTransactionLedger:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes to /monthly_invoices (Admin realtime view of restaurant monthly commission invoices).
 */
export function subscribeToMonthlyInvoices(
  onUpdate: (invoices: MonthlyInvoiceRecord[]) => void
): Unsubscribe {
  try {
    return onSnapshot(
      collection(db, 'monthly_invoices'),
      (snap) => {
        const list: MonthlyInvoiceRecord[] = [];
        snap.forEach((d) => {
          const data = d.data();
          const status =
            data.status === 'paid' || data.status === 'invoiced' || data.status === 'pending'
              ? data.status
              : 'pending';
          list.push({
            id: typeof data.id === 'string' ? data.id : d.id,
            month: typeof data.month === 'string' ? data.month : '',
            merchantId: typeof data.merchantId === 'string' ? data.merchantId : '',
            merchantName: typeof data.merchantName === 'string' ? data.merchantName : '',
            status,
            ordersCount: typeof data.ordersCount === 'number' ? Math.round(data.ordersCount) : 0,
            grossSalesFils: typeof data.grossSalesFils === 'number' ? Math.round(data.grossSalesFils) : 0,
            commissionRatePercent:
              typeof data.commissionRatePercent === 'number' ? data.commissionRatePercent : 15,
            grossCommissionFils:
              typeof data.grossCommissionFils === 'number' ? Math.round(data.grossCommissionFils) : 0,
            pointsDiscountFils:
              typeof data.pointsDiscountFils === 'number' ? Math.round(data.pointsDiscountFils) : 0,
            netAmountDueFils:
              typeof data.netAmountDueFils === 'number' ? Math.round(data.netAmountDueFils) : 0,
            invoicedAt: typeof data.invoicedAt === 'string' ? data.invoicedAt : undefined,
            paidAt: typeof data.paidAt === 'string' ? data.paidAt : undefined,
            note: typeof data.note === 'string' ? data.note : undefined,
            updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : 'admin',
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
          });
        });
        list.sort((a, b) => b.month.localeCompare(a.month));
        onUpdate(list);
      },
      (err) => {
        console.warn('[Firestore] subscribeToMonthlyInvoices:', err.message);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Saves or updates a restaurant's monthly commission invoice status (Admin only) in /monthly_invoices/{invoiceId}.
 */
export async function saveMonthlyInvoiceToFirestore(
  record: MonthlyInvoiceRecord
): Promise<boolean> {
  if (!auth.currentUser) return false;
  try {
    const safeId = `${record.month}_${record.merchantId}`
      .replace(/[^a-zA-Z0-9_\-+]/g, '_')
      .slice(0, 128);
    const nowIso = new Date().toISOString();
    const payload: Record<string, unknown> = {
      id: safeId,
      month: record.month.slice(0, 16),
      merchantId: record.merchantId.slice(0, 128),
      merchantName: (record.merchantName || record.merchantId).slice(0, 160),
      status: record.status,
      ordersCount: Math.max(0, Math.round(record.ordersCount)),
      grossSalesFils: Math.max(0, Math.round(record.grossSalesFils)),
      commissionRatePercent: Math.min(100, Math.max(0, Number(record.commissionRatePercent))),
      grossCommissionFils: Math.max(0, Math.round(record.grossCommissionFils)),
      pointsDiscountFils: Math.max(0, Math.round(record.pointsDiscountFils)),
      netAmountDueFils: Math.round(record.netAmountDueFils),
      updatedBy: (record.updatedBy || auth.currentUser.email || 'admin').slice(0, 200),
      createdAt: (record.createdAt || nowIso).slice(0, 64),
      updatedAt: nowIso,
    };
    if (record.invoicedAt) payload.invoicedAt = record.invoicedAt.slice(0, 64);
    if (record.paidAt) payload.paidAt = record.paidAt.slice(0, 64);
    if (record.note !== undefined) payload.note = record.note.trim().slice(0, 500);

    await setDoc(doc(db, 'monthly_invoices', safeId), payload, { merge: true });
    return true;
  } catch (err) {
    console.warn('[Firestore] Deferred monthly_invoices write:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Alias for savePlatformSettingsToFirestore
 */
export const updatePlatformSettingsInFirestore = savePlatformSettingsToFirestore;


