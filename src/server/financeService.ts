/**
 * Flaster • SMART SAVING. LESS WASTE.
 * Financial Accounting, Commissions (0-100% Validated + Audit Log), and Integer Fils Ledger
 */

import { adminDb } from './adminAuth.ts';
import {
  CUSTOMER_SERVICE_FEE_FILS,
  DEFAULT_PLATFORM_SETTINGS,
  type MerchantSubscriptionTier,
  type PlatformSettings,
  type SubscriptionPlansConfig,
  type SubscriptionTierId,
  filsToAed,
  formatSequentialInvoiceNumber,
  resolveEffectiveMerchantCommission,
  validateCommissionRate,
} from '../config/platformConfig.ts';
import fs from 'fs';
import path from 'path';
import { INITIAL_MERCHANT_PARTNERS } from '../data/mockData.ts';
import type {
  CommissionAuditLog,
  MerchantPartner,
  MonthlyInvoiceRecord,
  TransactionLedgerEntry,
} from '../types/index.ts';

const NOTIFICATION_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface TransactionFinancialBreakdown {
  orderId: string;
  invoiceNumber: string;
  customerId?: string;
  merchantId: string;
  merchantName?: string;
  subtotalFils: number;
  serviceFeeFils: number;
  deliveryFeeFils: number;
  totalCustomerPaidFils: number;
  commissionRatePercent: number;
  platformCommissionFils: number;
  merchantNetPayoutFils: number;
  merchantNetEarningsFils: number;
  merchantOwesPlatformFils: number;
  platformOwesMerchantFils: number;
  logisticsPayoutFils: number;
  platformLoyaltyFundedFils: number;
  pointsDiscountFils: number;
  paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash' | string;
  isCashPayment: boolean;
  orderStatus: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantSettlementStatement {
  merchantId: string;
  merchantName: string;
  statementPeriod: string;
  settlementFrequency: 'MONTHLY_COMMISSION_INVOICE';
  totalOrdersCount: number;
  completedOrdersCount: number;
  grossSalesFils: number;
  grossSalesAed: number;
  totalPlatformCommissionFils: number;
  totalPlatformCommissionAed: number;
  totalPointsDiscountFils: number;
  totalPointsDiscountAed: number;
  netCommissionDueToFlasterFils: number;
  netCommissionDueToFlasterAed: number;
  flasterOwesMerchantFils: number;
  flasterOwesMerchantAed: number;
  settlementStatus: 'MONTHLY_INVOICE_PENDING' | 'INVOICED' | 'PAID';
  generatedAt: string;
}

// Platform settings synced with Firestore
let currentPlatformSettings: PlatformSettings = { ...DEFAULT_PLATFORM_SETTINGS };

function sanitizePlanStrings(raw: unknown, maxItems = 8, maxLen = 160): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

function validateAndSanitizeSubscriptionPlans(
  raw: unknown
): { valid: boolean; plans?: SubscriptionPlansConfig; error?: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'subscriptionPlans must be an object with normal, pro, and max tiers' };
  }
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
    if (!entry || typeof entry !== 'object') {
      return { valid: false, error: `Missing configuration for plan "${tier}"` };
    }
    const e = entry as Record<string, unknown>;
    const priceAed = Number(e.priceAed);
    const commissionPercent = Number(e.commissionPercent);
    if (!Number.isFinite(priceAed) || priceAed < 0) {
      return { valid: false, error: `Plan "${tier}" price must be 0 or greater` };
    }
    const commCheck = validateCommissionRate(commissionPercent);
    if (!commCheck.valid) {
      return { valid: false, error: `Plan "${tier}": ${commCheck.error}` };
    }
    const featuresAr = sanitizePlanStrings(e.featuresAr);
    const featuresEn = sanitizePlanStrings(e.featuresEn);
    result[tier] = {
      id: tier,
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 40) : defaultNames[tier],
      priceAed: Number(priceAed.toFixed(2)),
      commissionPercent: commCheck.sanitizedRate,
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
  return { valid: true, plans: result as SubscriptionPlansConfig };
}

// Hydrate persisted settings & merchants from Firestore on server boot (best-effort)
void (async () => {
  try {
    const snap = await adminDb.collection('settings').doc('global').get();
    if (snap.exists) {
      const data = snap.data() as Record<string, unknown>;
      const plansCheck = data.subscriptionPlans
        ? validateAndSanitizeSubscriptionPlans(data.subscriptionPlans)
        : null;
      currentPlatformSettings = {
        ...currentPlatformSettings,
        businessName: typeof data.businessName === 'string' ? data.businessName : currentPlatformSettings.businessName,
        businessNameEn: typeof data.businessNameEn === 'string' ? data.businessNameEn : currentPlatformSettings.businessNameEn,
        businessNameAr: typeof data.businessNameAr === 'string' ? data.businessNameAr : currentPlatformSettings.businessNameAr,
        supportPhoneE164: typeof data.supportPhoneE164 === 'string' ? data.supportPhoneE164 : currentPlatformSettings.supportPhoneE164,
        defaultCommissionPercent:
          typeof data.defaultCommissionPercent === 'number'
            ? data.defaultCommissionPercent
            : currentPlatformSettings.defaultCommissionPercent,
        welcomeBonusPoints:
          typeof data.welcomeBonusPoints === 'number'
            ? Math.max(0, Math.round(data.welcomeBonusPoints))
            : currentPlatformSettings.welcomeBonusPoints,
        pointsPerAed:
          typeof data.pointsPerAed === 'number'
            ? Math.max(1, Math.round(data.pointsPerAed))
            : currentPlatformSettings.pointsPerAed,
        sequentialInvoiceCounter:
          typeof data.sequentialInvoiceCounter === 'number'
            ? data.sequentialInvoiceCounter
            : currentPlatformSettings.sequentialInvoiceCounter,
        ...(plansCheck?.valid && plansCheck.plans ? { subscriptionPlans: plansCheck.plans } : {}),
      };
    }
    const [merchantsSnap, privateSnap] = await Promise.all([
      adminDb.collection('merchants').get(),
      adminDb.collection('merchants_private').get().catch(() => null),
    ]);
    const privateById = new Map<string, Record<string, unknown>>();
    if (privateSnap) {
      privateSnap.forEach((docSnap: any) => {
        const pData = docSnap.data() as Record<string, unknown>;
        const id = (typeof pData?.merchantId === 'string' && pData.merchantId) || docSnap.id;
        privateById.set(id, pData);
      });
    }
    merchantsSnap.forEach((docSnap: any) => {
      const pub = docSnap.data() as Partial<MerchantPartner>;
      if (pub && (pub.id || docSnap.id)) {
        const id = pub.id || docSnap.id;
        const priv = (privateById.get(id) || {}) as Partial<MerchantPartner>;
        const resolvedTier = priv.subscriptionTier ?? pub.subscriptionTier;
        const resolvedDisabled =
          typeof priv.disabled === 'boolean'
            ? priv.disabled
            : typeof pub.disabled === 'boolean'
              ? pub.disabled
              : false;
        merchantCommissionsMap.set(id, {
          id,
          username: priv.username ?? pub.username,
          disabled: resolvedDisabled,
          name: pub.name || id,
          nameAr: pub.nameAr || pub.name || id,
          category: (pub.category as MerchantPartner['category']) || 'restaurants_cafeterias',
          neighborhood: pub.neighborhood || 'Ras Al Khaimah',
          neighborhoodAr: pub.neighborhoodAr || 'رأس الخيمة',
          commissionPercent:
            typeof priv.commissionPercent === 'number'
              ? priv.commissionPercent
              : typeof pub.commissionPercent === 'number'
                ? pub.commissionPercent
                : currentPlatformSettings.defaultCommissionPercent,
          subscriptionTier: resolvedTier,
          subscriptionStatus: priv.subscriptionStatus ?? pub.subscriptionStatus,
          subscriptionStartedAt: priv.subscriptionStartedAt ?? pub.subscriptionStartedAt,
          subscriptionRenewsAt: priv.subscriptionRenewsAt ?? pub.subscriptionRenewsAt,
          autoRenew:
            typeof priv.autoRenew === 'boolean'
              ? priv.autoRenew
              : typeof pub.autoRenew === 'boolean'
                ? pub.autoRenew
                : undefined,
          lastSubscriptionPaymentId:
            priv.lastSubscriptionPaymentId ?? pub.lastSubscriptionPaymentId,
          lastSubscriptionAmountAed:
            typeof priv.lastSubscriptionAmountAed === 'number'
              ? priv.lastSubscriptionAmountAed
              : typeof pub.lastSubscriptionAmountAed === 'number'
                ? pub.lastSubscriptionAmountAed
                : undefined,
          subscriptionPaymentProvider:
            priv.subscriptionPaymentProvider ?? pub.subscriptionPaymentProvider,
          isOpen: pub.isOpen !== false,
          offersDelivery: Boolean(pub.offersDelivery ?? false),
          deliveryFeeFils: typeof pub.deliveryFeeFils === 'number' ? Math.max(0, Math.round(pub.deliveryFeeFils)) : 0,
          minDeliveryOrderFils:
            typeof pub.minDeliveryOrderFils === 'number' ? Math.max(0, Math.round(pub.minDeliveryOrderFils)) : 0,
          acceptsCardAtRestaurant: pub.acceptsCardAtRestaurant !== false,
          isVerified: Boolean(pub.isVerified ?? true),
          isSpotlight: Boolean(
            pub.isSpotlight ?? (resolvedTier === 'max' && !resolvedDisabled)
          ),
          totalSalesAed:
            typeof priv.totalSalesAed === 'number'
              ? priv.totalSalesAed
              : pub.totalSalesAed || 0,
          totalSalesFils:
            typeof priv.totalSalesFils === 'number'
              ? priv.totalSalesFils
              : pub.totalSalesFils,
          activeListingsCount: pub.activeListingsCount || 0,
          rating: pub.rating || 4.9,
          phone: priv.phone ?? pub.phone,
          notificationEmail:
            typeof priv.notificationEmail === 'string'
              ? priv.notificationEmail
              : typeof pub.notificationEmail === 'string'
                ? pub.notificationEmail
                : undefined,
          pushEnabled: Boolean(priv.pushEnabled ?? pub.pushEnabled ?? false),
          pushSubscriptionCount:
            typeof priv.pushSubscriptionCount === 'number'
              ? priv.pushSubscriptionCount
              : typeof pub.pushSubscriptionCount === 'number'
                ? pub.pushSubscriptionCount
                : 0,
          iban: priv.iban ?? pub.iban,
          lat: typeof pub.lat === 'number' ? pub.lat : undefined,
          lng: typeof pub.lng === 'number' ? pub.lng : undefined,
          address: pub.address,
          addressAr: pub.addressAr,
          avatar: pub.avatar,
        });
      }
    });
    // Hydrate persisted transaction_ledger and monthly_invoices from Firestore
    const [ledgerSnap, invoicesSnap] = await Promise.all([
      adminDb.collection('transaction_ledger').get().catch(() => null),
      adminDb.collection('monthly_invoices').get().catch(() => null),
    ]);
    if (ledgerSnap) {
      ledgerSnap.forEach((docSnap: any) => {
        const d = docSnap.data() as Partial<TransactionFinancialBreakdown>;
        const id = d.orderId || docSnap.id;
        if (id && d.merchantId) {
          transactionLedgerMap.set(id, {
            orderId: id,
            invoiceNumber: d.invoiceNumber || '',
            customerId: d.customerId,
            merchantId: d.merchantId,
            merchantName: d.merchantName,
            subtotalFils: Math.round(d.subtotalFils || 0),
            serviceFeeFils: Math.round(d.serviceFeeFils || 0),
            deliveryFeeFils: Math.round(d.deliveryFeeFils || 0),
            totalCustomerPaidFils: Math.round(d.totalCustomerPaidFils || 0),
            commissionRatePercent: Number(d.commissionRatePercent ?? currentPlatformSettings.defaultCommissionPercent),
            platformCommissionFils: Math.round(d.platformCommissionFils || 0),
            merchantNetPayoutFils: Math.round(d.merchantNetEarningsFils ?? d.merchantNetPayoutFils ?? 0),
            merchantNetEarningsFils: Math.round(d.merchantNetEarningsFils ?? d.merchantNetPayoutFils ?? 0),
            merchantOwesPlatformFils: Math.round(d.merchantOwesPlatformFils || 0),
            platformOwesMerchantFils: Math.round(d.platformOwesMerchantFils || 0),
            logisticsPayoutFils: 0,
            platformLoyaltyFundedFils: Math.round(d.pointsDiscountFils ?? d.platformLoyaltyFundedFils ?? 0),
            pointsDiscountFils: Math.round(d.pointsDiscountFils ?? d.platformLoyaltyFundedFils ?? 0),
            paymentMethod: d.paymentMethod || 'pickup_cash',
            isCashPayment: true,
            orderStatus: d.orderStatus || 'placed',
            completedAt: d.completedAt,
            createdAt: d.createdAt || new Date().toISOString(),
            updatedAt: d.updatedAt || d.createdAt || new Date().toISOString(),
          });
        }
      });
    }
    if (invoicesSnap) {
      invoicesSnap.forEach((docSnap: any) => {
        const inv = docSnap.data() as MonthlyInvoiceRecord;
        const id = inv?.id || docSnap.id;
        if (id && inv?.month && inv?.merchantId) {
          monthlyInvoicesMap.set(id, { ...inv, id });
        }
      });
    }
    // Best-effort server-side privacy migration on boot (no-op if already migrated or Admin SDK read-only)
    void migrateLegacyMerchantPrivateFieldsOnServer();
  } catch {
    // Firestore Admin unavailable locally; memory state remains active
  }
})();

// Merchant commission registry synced with Firestore
const merchantCommissionsMap = new Map<string, MerchantPartner>(
  INITIAL_MERCHANT_PARTNERS.map((m) => [m.id, { ...m, isOpen: m.isOpen !== false }])
);

// Commission change audit logs synced with Firestore
const commissionAuditLogs: CommissionAuditLog[] = [];

// Firestore-backed transaction ledger mirror (keyed by orderId)
const transactionLedgerMap = new Map<string, TransactionFinancialBreakdown>();

// Firestore-backed monthly commission invoice records (keyed by "${month}_${merchantId}")
const monthlyInvoicesMap = new Map<string, MonthlyInvoiceRecord>();

export function getPlatformSettings(): PlatformSettings {
  return { ...currentPlatformSettings };
}

export async function updatePlatformSettings(
  updates: Partial<PlatformSettings>,
  updatedBy: string = 'admin'
): Promise<{ success: boolean; settings: PlatformSettings; error?: string }> {
  if (updates.defaultCommissionPercent !== undefined) {
    const check = validateCommissionRate(updates.defaultCommissionPercent);
    if (!check.valid) {
      return { success: false, settings: currentPlatformSettings, error: check.error };
    }
    updates.defaultCommissionPercent = check.sanitizedRate;
  }

  let validatedPlans: SubscriptionPlansConfig | undefined = currentPlatformSettings.subscriptionPlans;
  if (updates.subscriptionPlans !== undefined) {
    const plansCheck = validateAndSanitizeSubscriptionPlans(updates.subscriptionPlans);
    if (!plansCheck.valid || !plansCheck.plans) {
      return { success: false, settings: currentPlatformSettings, error: plansCheck.error };
    }
    validatedPlans = plansCheck.plans;
  }

  currentPlatformSettings = {
    ...currentPlatformSettings,
    ...updates,
    ...(validatedPlans ? { subscriptionPlans: validatedPlans } : {}),
    welcomeBonusPoints:
      typeof updates.welcomeBonusPoints === 'number' && Number.isFinite(updates.welcomeBonusPoints)
        ? Math.max(0, Math.min(10000, Math.round(updates.welcomeBonusPoints)))
        : currentPlatformSettings.welcomeBonusPoints,
    pointsPerAed:
      typeof updates.pointsPerAed === 'number' && Number.isFinite(updates.pointsPerAed)
        ? Math.max(1, Math.min(1000, Math.round(updates.pointsPerAed)))
        : currentPlatformSettings.pointsPerAed,
    supportPhoneE164:
      typeof updates.supportPhoneE164 === 'string'
        ? updates.supportPhoneE164.replace(/\s+/g, '')
        : currentPlatformSettings.supportPhoneE164,
  };

  try {
    await adminDb
      .collection('settings')
      .doc('global')
      .set(
        {
          ...currentPlatformSettings,
          updatedBy,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
  } catch {
    // Safe fallback if Firestore admin credentials are not active locally
  }

  return { success: true, settings: { ...currentPlatformSettings } };
}

export function getNextSequentialInvoiceNumber(): string {
  currentPlatformSettings.sequentialInvoiceCounter += 1;
  return formatSequentialInvoiceNumber(currentPlatformSettings.sequentialInvoiceCounter);
}

/**
 * Updates a merchant's commission rate with server-side validation (0–50%, never negative)
 * and logs who, when, old value, and new value to Firestore & memory.
 */
export async function updateMerchantCommissionRate(params: {
  merchantId: string;
  newCommissionPercent: number;
  changedBy: string;
}): Promise<{
  success: boolean;
  merchant?: MerchantPartner;
  auditLog?: CommissionAuditLog;
  error?: string;
}> {
  const { merchantId, newCommissionPercent, changedBy } = params;
  if (!merchantId) {
    return { success: false, error: 'merchantId is required' };
  }

  const validation = validateCommissionRate(newCommissionPercent);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const existingMerchant = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias',
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 1,
    rating: 4.8,
  };

  const oldValue = existingMerchant.commissionPercent;
  const newValue = validation.sanitizedRate;
  const nowIso = new Date().toISOString();

  const updatedMerchant: MerchantPartner = {
    ...existingMerchant,
    commissionPercent: newValue,
  };
  merchantCommissionsMap.set(merchantId, updatedMerchant);

  const auditLog: CommissionAuditLog = {
    id: `CLOG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    merchantId,
    merchantName: updatedMerchant.name,
    changedBy: (changedBy || 'admin').slice(0, 200),
    oldValue,
    newValue,
    timestamp: nowIso,
  };
  commissionAuditLogs.unshift(auditLog);

  try {
    await adminDb
      .collection('merchants_private')
      .doc(merchantId)
      .set(
        {
          merchantId,
          commissionPercent: newValue,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    await adminDb.collection('commission_logs').doc(auditLog.id).set(auditLog);
  } catch {
    // Graceful local test fallback
  }

  return {
    success: true,
    merchant: updatedMerchant,
    auditLog,
  };
}

export function getCommissionAuditLogs(): CommissionAuditLog[] {
  return [...commissionAuditLogs];
}

export function getAllMerchantPartners(): MerchantPartner[] {
  return Array.from(merchantCommissionsMap.values());
}

export async function getMerchantPartnerById(merchantId: string): Promise<MerchantPartner | null> {
  if (!merchantId) return null;
  const cached = merchantCommissionsMap.get(merchantId);
  try {
    const [pubSnap, privSnap] = await Promise.all([
      adminDb.collection('merchants').doc(merchantId).get().catch(() => null),
      adminDb.collection('merchants_private').doc(merchantId).get().catch(() => null),
    ]);
    const pub = pubSnap?.exists ? (pubSnap.data() as Partial<MerchantPartner>) : {};
    const priv = privSnap?.exists ? (privSnap.data() as Partial<MerchantPartner>) : {};
    if (pubSnap?.exists || privSnap?.exists) {
      const merged: MerchantPartner = {
        id: merchantId,
        name: pub.name || cached?.name || merchantId,
        nameAr: pub.nameAr || cached?.nameAr || pub.name || merchantId,
        category: (pub.category || cached?.category || 'restaurants_cafeterias') as MerchantPartner['category'],
        neighborhood: pub.neighborhood || cached?.neighborhood || 'Ras Al Khaimah',
        neighborhoodAr: pub.neighborhoodAr || cached?.neighborhoodAr || 'رأس الخيمة',
        isOpen: pub.isOpen !== undefined ? pub.isOpen !== false : (cached?.isOpen !== false),
        offersDelivery: Boolean(pub.offersDelivery ?? cached?.offersDelivery ?? false),
        deliveryFeeFils:
          typeof pub.deliveryFeeFils === 'number'
            ? Math.max(0, Math.round(pub.deliveryFeeFils))
            : cached?.deliveryFeeFils ?? 0,
        minDeliveryOrderFils:
          typeof pub.minDeliveryOrderFils === 'number'
            ? Math.max(0, Math.round(pub.minDeliveryOrderFils))
            : cached?.minDeliveryOrderFils ?? 0,
        acceptsCardAtRestaurant:
          typeof pub.acceptsCardAtRestaurant === 'boolean'
            ? pub.acceptsCardAtRestaurant
            : cached?.acceptsCardAtRestaurant !== false,
        isVerified: Boolean(pub.isVerified ?? cached?.isVerified ?? true),
        isSpotlight: Boolean(
          pub.isSpotlight ??
            cached?.isSpotlight ??
            ((priv.subscriptionTier ?? cached?.subscriptionTier) === 'max' && !(priv.disabled ?? cached?.disabled))
        ),
        activeListingsCount: pub.activeListingsCount ?? cached?.activeListingsCount ?? 0,
        rating: pub.rating ?? cached?.rating ?? 4.9,
        lat: pub.lat ?? cached?.lat,
        lng: pub.lng ?? cached?.lng,
        address: pub.address ?? cached?.address,
        addressAr: pub.addressAr ?? cached?.addressAr,
        avatar: pub.avatar ?? cached?.avatar,
        username: priv.username ?? cached?.username,
        disabled: priv.disabled !== undefined ? priv.disabled : cached?.disabled,
        phone: priv.phone ?? cached?.phone,
        notificationEmail:
          priv.notificationEmail !== undefined ? priv.notificationEmail : cached?.notificationEmail,
        iban: priv.iban ?? cached?.iban,
        commissionPercent:
          typeof priv.commissionPercent === 'number'
            ? priv.commissionPercent
            : cached?.commissionPercent ?? currentPlatformSettings.defaultCommissionPercent,
        totalSalesAed:
          typeof priv.totalSalesAed === 'number' ? priv.totalSalesAed : cached?.totalSalesAed ?? 0,
        totalSalesFils:
          typeof priv.totalSalesFils === 'number' ? priv.totalSalesFils : cached?.totalSalesFils,
        subscriptionTier: priv.subscriptionTier ?? cached?.subscriptionTier,
        subscriptionStatus: priv.subscriptionStatus ?? cached?.subscriptionStatus,
        subscriptionStartedAt: priv.subscriptionStartedAt ?? cached?.subscriptionStartedAt,
        subscriptionRenewsAt: priv.subscriptionRenewsAt ?? cached?.subscriptionRenewsAt,
        autoRenew: priv.autoRenew !== undefined ? priv.autoRenew : cached?.autoRenew,
        lastSubscriptionPaymentId:
          priv.lastSubscriptionPaymentId ?? cached?.lastSubscriptionPaymentId,
        lastSubscriptionAmountAed:
          typeof priv.lastSubscriptionAmountAed === 'number'
            ? priv.lastSubscriptionAmountAed
            : cached?.lastSubscriptionAmountAed,
        subscriptionPaymentProvider:
          priv.subscriptionPaymentProvider ?? cached?.subscriptionPaymentProvider,
        pushEnabled: priv.pushEnabled !== undefined ? priv.pushEnabled : cached?.pushEnabled,
        pushSubscriptionCount:
          typeof priv.pushSubscriptionCount === 'number'
            ? priv.pushSubscriptionCount
            : cached?.pushSubscriptionCount,
      };
      merchantCommissionsMap.set(merchantId, merged);
      return merged;
    }
  } catch {
    // Graceful fallback to memory cache
  }
  return cached ? { ...cached } : null;
}

const LEGACY_SERVER_PRIVATE_KEYS = [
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

/**
 * Safely migrates any legacy private fields still present on /merchants/{id}
 * into /merchants_private/{id} and rewrites /merchants/{id} with public storefront fields only.
 */
export async function migrateLegacyMerchantPrivateFieldsOnServer(): Promise<{
  scanned: number;
  migrated: number;
  alreadyClean: number;
  errors: string[];
}> {
  const result = { scanned: 0, migrated: 0, alreadyClean: 0, errors: [] as string[] };
  try {
    const snap = await adminDb.collection('merchants').get();
    const nowIso = new Date().toISOString();

    for (const docSnap of snap.docs) {
      result.scanned += 1;
      const raw = (docSnap.data() || {}) as Record<string, unknown>;
      const id = (typeof raw.id === 'string' && raw.id) || docSnap.id;
      const hasLegacyPrivate = LEGACY_SERVER_PRIVATE_KEYS.some(
        (k) => Object.prototype.hasOwnProperty.call(raw, k) && raw[k] !== undefined
      );

      const privRef = adminDb.collection('merchants_private').doc(id);
      const privSnap = await privRef.get().catch(() => null);
      const existingPriv = privSnap?.exists ? (privSnap.data() as Record<string, unknown>) : null;

      if (!hasLegacyPrivate && existingPriv) {
        result.alreadyClean += 1;
        continue;
      }

      try {
        const mergedPrivate: Record<string, unknown> = {
          merchantId: id,
          commissionPercent:
            typeof existingPriv?.commissionPercent === 'number'
              ? existingPriv.commissionPercent
              : typeof raw.commissionPercent === 'number'
                ? raw.commissionPercent
                : currentPlatformSettings.defaultCommissionPercent,
          totalSalesAed:
            typeof existingPriv?.totalSalesAed === 'number'
              ? existingPriv.totalSalesAed
              : typeof raw.totalSalesAed === 'number'
                ? raw.totalSalesAed
                : 0,
          totalSalesFils:
            typeof existingPriv?.totalSalesFils === 'number'
              ? existingPriv.totalSalesFils
              : typeof raw.totalSalesFils === 'number'
                ? raw.totalSalesFils
                : Math.round((typeof raw.totalSalesAed === 'number' ? raw.totalSalesAed : 0) * 100),
          updatedAt: nowIso,
        };

        const copyIfPresent = (key: string) => {
          const val = existingPriv?.[key] !== undefined ? existingPriv[key] : raw[key];
          if (val !== undefined) mergedPrivate[key] = val;
        };
        [
          'ownerUid',
          'username',
          'disabled',
          'phone',
          'notificationEmail',
          'iban',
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
        ].forEach(copyIfPresent);

        await privRef.set(mergedPrivate, { merge: true });

        if (hasLegacyPrivate) {
          const cleanPublic: Record<string, unknown> = {
            id,
            name: typeof raw.name === 'string' ? raw.name.slice(0, 160) : id,
            nameAr: typeof raw.nameAr === 'string' ? raw.nameAr.slice(0, 160) : String(raw.name || id),
            category: typeof raw.category === 'string' ? raw.category.slice(0, 64) : 'restaurants_cafeterias',
            neighborhood: typeof raw.neighborhood === 'string' ? raw.neighborhood.slice(0, 120) : 'Ras Al Khaimah',
            neighborhoodAr: typeof raw.neighborhoodAr === 'string' ? raw.neighborhoodAr.slice(0, 120) : 'رأس الخيمة',
            isOpen: raw.isOpen !== false,
            offersDelivery: Boolean(raw.offersDelivery ?? false),
            isVerified: Boolean(raw.isVerified ?? true),
            isSpotlight: Boolean(
              typeof raw.isSpotlight === 'boolean'
                ? raw.isSpotlight
                : mergedPrivate.subscriptionTier === 'max' && !mergedPrivate.disabled
            ),
            activeListingsCount: typeof raw.activeListingsCount === 'number' ? raw.activeListingsCount : 0,
            rating: typeof raw.rating === 'number' ? raw.rating : 4.9,
            updatedAt: nowIso,
          };
          if (typeof raw.lat === 'number') cleanPublic.lat = raw.lat;
          if (typeof raw.lng === 'number') cleanPublic.lng = raw.lng;
          if (typeof raw.address === 'string' && raw.address.trim()) cleanPublic.address = raw.address.slice(0, 240);
          if (typeof raw.addressAr === 'string' && raw.addressAr.trim()) cleanPublic.addressAr = raw.addressAr.slice(0, 240);
          if (typeof raw.avatar === 'string' && raw.avatar.trim()) cleanPublic.avatar = raw.avatar.slice(0, 1000);

          await adminDb.collection('merchants').doc(id).set(cleanPublic);
        }

        result.migrated += 1;
      } catch (err) {
        result.errors.push(`Server migrate ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
}

export function registerMerchantPartner(partner: MerchantPartner): MerchantPartner {
  const existing = merchantCommissionsMap.get(partner.id);
  const merged: MerchantPartner = {
    ...(existing || {
      id: partner.id,
      name: partner.name,
      nameAr: partner.nameAr || partner.name,
      category: 'restaurants_cafeterias',
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      commissionPercent: currentPlatformSettings.defaultCommissionPercent,
      isVerified: true,
      totalSalesAed: 0,
      activeListingsCount: 0,
      rating: 5.0,
    }),
    ...partner,
  };
  merchantCommissionsMap.set(partner.id, merged);
  return merged;
}

export function removeMerchantPartner(merchantId: string): void {
  merchantCommissionsMap.delete(merchantId);
}

export function getMerchantCommissionPercent(merchantId: string): number {
  const merchantPartner = merchantCommissionsMap.get(merchantId);
  return resolveEffectiveMerchantCommission(merchantPartner, currentPlatformSettings);
}

export function getMerchantSubscriptionTier(merchantId: string): MerchantSubscriptionTier | undefined {
  return merchantCommissionsMap.get(merchantId)?.subscriptionTier;
}

export function isMerchantStoreOpen(merchantId: string): boolean {
  const merchantPartner = merchantCommissionsMap.get(merchantId);
  if (!merchantPartner) return true;
  return merchantPartner.isOpen !== false;
}

async function fetchPublicMerchantNameFromFirestoreRest(
  merchantId: string
): Promise<{ nameAr?: string; name?: string } | null> {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (!cfg.projectId) return null;
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/merchants/${encodeURIComponent(merchantId)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, { stringValue?: string }> };
    if (!json.fields) return null;
    return {
      nameAr: json.fields.nameAr?.stringValue,
      name: json.fields.name?.stringValue,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves a partner store's fallback notification email, Web Push flag, and name for automatic order alerts.
 * Private contact info is read strictly from server memory or /merchants_private/{merchantId} via Admin SDK.
 */
export async function getMerchantContactForAlert(
  merchantId: string
): Promise<{
  phone?: string;
  notificationEmail?: string;
  pushEnabled?: boolean;
  nameAr?: string;
  name?: string;
} | null> {
  if (!merchantId) return null;
  const cached = merchantCommissionsMap.get(merchantId);
  if (cached && cached.notificationEmail) {
    return {
      phone: cached.phone?.trim(),
      notificationEmail: cached.notificationEmail.trim(),
      pushEnabled: Boolean(cached.pushEnabled),
      nameAr: cached.nameAr,
      name: cached.name,
    };
  }

  try {
    const [privSnap, pubSnap] = await Promise.all([
      adminDb.collection('merchants_private').doc(merchantId).get().catch(() => null),
      adminDb.collection('merchants').doc(merchantId).get().catch(() => null),
    ]);
    const priv = privSnap?.exists ? (privSnap.data() as Record<string, unknown>) : {};
    const pub = pubSnap?.exists ? (pubSnap.data() as Record<string, unknown>) : {};
    if (privSnap?.exists || pubSnap?.exists) {
      return {
        phone: typeof priv.phone === 'string' ? priv.phone.trim() : cached?.phone,
        notificationEmail:
          typeof priv.notificationEmail === 'string'
            ? priv.notificationEmail.trim()
            : cached?.notificationEmail,
        pushEnabled: Boolean(priv.pushEnabled ?? cached?.pushEnabled),
        nameAr: typeof pub.nameAr === 'string' ? pub.nameAr : cached?.nameAr,
        name: typeof pub.name === 'string' ? pub.name : cached?.name,
      };
    }
  } catch {
    // Firestore Admin unavailable on Starter Tier
  }

  const restName = await fetchPublicMerchantNameFromFirestoreRest(merchantId);
  if (cached || restName) {
    return {
      phone: cached?.phone,
      notificationEmail: cached?.notificationEmail,
      pushEnabled: Boolean(cached?.pushEnabled),
      nameAr: restName?.nameAr || cached?.nameAr,
      name: restName?.name || cached?.name,
    };
  }
  return null;
}

/**
 * Updates a restaurant/business's fallback notification email address.
 */
export async function updateMerchantNotificationEmail(params: {
  merchantId: string;
  notificationEmail: string;
}): Promise<{ success: boolean; notificationEmail?: string; merchant?: MerchantPartner; error?: string }> {
  const { merchantId } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };

  const cleanEmail = String(params.notificationEmail || '').trim().toLowerCase();
  if (cleanEmail && (!NOTIFICATION_EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 200)) {
    return {
      success: false,
      error: 'يرجى إدخال بريد إلكتروني صحيح للمطعم. Please enter a valid notification email address.',
    };
  }

  const nowIso = new Date().toISOString();
  const existing = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias' as const,
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isOpen: true,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 0,
    rating: 4.9,
  };

  const updated: MerchantPartner = {
    ...existing,
    notificationEmail: cleanEmail || undefined,
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        notificationEmail: cleanEmail,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local/Starter Tier fallback
  }

  return {
    success: true,
    notificationEmail: cleanEmail,
    merchant: updated,
  };
}

export async function updateMerchantSubscriptionTier(params: {
  merchantId: string;
  tier: MerchantSubscriptionTier;
  changedBy: string;
}): Promise<{ success: boolean; merchant?: MerchantPartner; error?: string }> {
  const { merchantId, tier } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };
  if (!['normal', 'pro', 'max', 'custom'].includes(tier)) {
    return { success: false, error: 'Invalid subscription tier' };
  }

  const existing = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias' as const,
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isOpen: true,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 0,
    rating: 4.9,
  };

  const tierCommission =
    tier !== 'custom' && currentPlatformSettings.subscriptionPlans?.[tier]
      ? currentPlatformSettings.subscriptionPlans[tier].commissionPercent
      : existing.commissionPercent;

  const updated: MerchantPartner = {
    ...existing,
    subscriptionTier: tier,
    commissionPercent: tierCommission,
    isSpotlight: tier === 'max' && !existing.disabled,
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    const nowIso = new Date().toISOString();
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        subscriptionTier: tier,
        commissionPercent: tierCommission,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        isSpotlight: tier === 'max' && !existing.disabled,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchant: updated };
}

/**
 * Activates or switches a partner store's subscription tier after verified payment (or 0 AED plan)
 * and persists billing metadata (+30 day renewal window, autoRenew flag, payment reference).
 * Historical orders retain their frozen commission snapshot; new commission applies only to future orders.
 */
export async function activateMerchantSubscription(params: {
  merchantId: string;
  tier: SubscriptionTierId;
  paymentId: string;
  amountAed: number;
  provider: 'ziina' | 'stripe' | 'sandbox' | 'admin';
  autoRenew?: boolean;
}): Promise<{ success: boolean; merchant?: MerchantPartner; error?: string }> {
  const { merchantId, tier, paymentId, amountAed, provider } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };
  if (!['normal', 'pro', 'max'].includes(tier)) {
    return { success: false, error: 'Invalid subscription tier' };
  }

  const existing = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias' as const,
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isOpen: true,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 0,
    rating: 4.9,
  };

  const livePlan = currentPlatformSettings.subscriptionPlans?.[tier];
  const tierCommission =
    typeof livePlan?.commissionPercent === 'number'
      ? livePlan.commissionPercent
      : existing.commissionPercent;

  const now = new Date();
  const nowIso = now.toISOString();
  const renewsAtIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const resolvedAutoRenew =
    typeof params.autoRenew === 'boolean'
      ? params.autoRenew
      : typeof existing.autoRenew === 'boolean'
        ? existing.autoRenew
        : true;

  const updated: MerchantPartner = {
    ...existing,
    subscriptionTier: tier,
    commissionPercent: tierCommission,
    subscriptionStatus: 'active',
    subscriptionStartedAt: nowIso,
    subscriptionRenewsAt: renewsAtIso,
    autoRenew: resolvedAutoRenew,
    lastSubscriptionPaymentId: paymentId.slice(0, 160),
    lastSubscriptionAmountAed: Number(Math.max(0, amountAed).toFixed(2)),
    subscriptionPaymentProvider: provider,
    isSpotlight: tier === 'max' && !existing.disabled,
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        subscriptionTier: tier,
        commissionPercent: tierCommission,
        subscriptionStatus: 'active',
        subscriptionStartedAt: nowIso,
        subscriptionRenewsAt: renewsAtIso,
        autoRenew: resolvedAutoRenew,
        lastSubscriptionPaymentId: updated.lastSubscriptionPaymentId,
        lastSubscriptionAmountAed: updated.lastSubscriptionAmountAed,
        subscriptionPaymentProvider: provider,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        isSpotlight: tier === 'max' && !existing.disabled,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchant: updated };
}

/**
 * Updates a partner store's monthly auto-renewal preference in memory and Firestore.
 */
export async function setMerchantAutoRenew(params: {
  merchantId: string;
  autoRenew: boolean;
}): Promise<{ success: boolean; merchant?: MerchantPartner; error?: string }> {
  const { merchantId, autoRenew } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };
  const cleanAutoRenew = Boolean(autoRenew);
  const nowIso = new Date().toISOString();

  const existing = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias' as const,
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isOpen: true,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 0,
    rating: 4.9,
  };

  const updated: MerchantPartner = {
    ...existing,
    autoRenew: cleanAutoRenew,
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        autoRenew: cleanAutoRenew,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchant: updated };
}

export interface MerchantBillingProviderRecord {
  merchantId: string;
  tier: SubscriptionTierId;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  autoRenew: boolean;
  updatedAt: string;
}

const merchantBillingRecords = new Map<string, MerchantBillingProviderRecord>();

export async function getMerchantBillingProviderRecord(
  merchantId: string
): Promise<MerchantBillingProviderRecord | null> {
  if (!merchantId) return null;
  const cached = merchantBillingRecords.get(merchantId);
  if (cached) return { ...cached };
  try {
    const snap = await adminDb.collection('merchant_subscriptions').doc(merchantId).get();
    if (snap.exists) {
      const data = snap.data() as Partial<MerchantBillingProviderRecord>;
      const record: MerchantBillingProviderRecord = {
        merchantId,
        tier:
          data.tier === 'normal' || data.tier === 'pro' || data.tier === 'max'
            ? data.tier
            : 'normal',
        stripeCustomerId: typeof data.stripeCustomerId === 'string' ? data.stripeCustomerId : undefined,
        stripeSubscriptionId:
          typeof data.stripeSubscriptionId === 'string' ? data.stripeSubscriptionId : undefined,
        autoRenew: data.autoRenew !== false,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
      };
      merchantBillingRecords.set(merchantId, record);
      return { ...record };
    }
  } catch {
    // Graceful local fallback
  }
  return null;
}

export async function saveMerchantBillingProviderRecord(params: {
  merchantId: string;
  tier: SubscriptionTierId;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  autoRenew?: boolean;
}): Promise<MerchantBillingProviderRecord> {
  const existing = await getMerchantBillingProviderRecord(params.merchantId);
  const record: MerchantBillingProviderRecord = {
    merchantId: params.merchantId,
    tier: params.tier,
    stripeCustomerId: params.stripeCustomerId || existing?.stripeCustomerId,
    stripeSubscriptionId: params.stripeSubscriptionId || existing?.stripeSubscriptionId,
    autoRenew: typeof params.autoRenew === 'boolean' ? params.autoRenew : true,
    updatedAt: new Date().toISOString(),
  };
  merchantBillingRecords.set(params.merchantId, record);
  try {
    await adminDb.collection('merchant_subscriptions').doc(params.merchantId).set(record, { merge: true });
  } catch {
    // Graceful local fallback
  }
  return record;
}

/**
 * Stops monthly auto-renewal and marks the merchant subscription as cancelled for the next cycle.
 */
export async function cancelMerchantSubscription(params: {
  merchantId: string;
}): Promise<{ success: boolean; merchant?: MerchantPartner; error?: string }> {
  const { merchantId } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };
  const nowIso = new Date().toISOString();

  const existing = merchantCommissionsMap.get(merchantId) || {
    id: merchantId,
    name: merchantId,
    nameAr: merchantId,
    category: 'restaurants_cafeterias' as const,
    neighborhood: 'Ras Al Khaimah',
    neighborhoodAr: 'رأس الخيمة',
    commissionPercent: currentPlatformSettings.defaultCommissionPercent,
    isOpen: true,
    isVerified: true,
    totalSalesAed: 0,
    activeListingsCount: 0,
    rating: 4.9,
  };

  const updated: MerchantPartner = {
    ...existing,
    autoRenew: false,
    subscriptionStatus: 'cancelled',
  };
  merchantCommissionsMap.set(merchantId, updated);

  const billingRec = merchantBillingRecords.get(merchantId);
  if (billingRec) {
    merchantBillingRecords.set(merchantId, { ...billingRec, autoRenew: false, updatedAt: nowIso });
  }

  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        autoRenew: false,
        subscriptionStatus: 'cancelled',
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await adminDb.collection('merchant_subscriptions').doc(merchantId).set(
      {
        autoRenew: false,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchant: updated };
}

/**
 * Marks a partner store's 30-day subscription as expired once subscriptionRenewsAt has passed.
 */
export async function markMerchantSubscriptionExpired(
  merchantId: string
): Promise<MerchantPartner | null> {
  if (!merchantId) return null;
  const existing = merchantCommissionsMap.get(merchantId);
  if (!existing) return null;
  if (existing.subscriptionStatus === 'expired') return existing;

  const nowIso = new Date().toISOString();
  const updated: MerchantPartner = {
    ...existing,
    subscriptionStatus: 'expired',
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants_private').doc(merchantId).set(
      {
        merchantId,
        subscriptionStatus: 'expired',
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        isSpotlight: false,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return updated;
}

export async function updateMerchantOpenStatus(params: {
  merchantId: string;
  isOpen: boolean;
}): Promise<{ success: boolean; merchantId: string; isOpen: boolean; error?: string }> {
  const { merchantId, isOpen } = params;
  if (!merchantId) return { success: false, merchantId: '', isOpen: true, error: 'merchantId is required' };
  const cleanOpen = Boolean(isOpen);

  const existing = merchantCommissionsMap.get(merchantId);
  if (existing) {
    merchantCommissionsMap.set(merchantId, { ...existing, isOpen: cleanOpen });
  } else {
    merchantCommissionsMap.set(merchantId, {
      id: merchantId,
      name: merchantId,
      nameAr: merchantId,
      category: 'restaurants_cafeterias',
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      commissionPercent: currentPlatformSettings.defaultCommissionPercent,
      isOpen: cleanOpen,
      isVerified: true,
      totalSalesAed: 0,
      activeListingsCount: 0,
      rating: 4.9,
    });
  }

  try {
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        isOpen: cleanOpen,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchantId, isOpen: cleanOpen };
}

export async function updateMerchantDeliverySettings(params: {
  merchantId: string;
  offersDelivery: boolean;
  deliveryFeeFils?: number;
  minDeliveryOrderFils?: number;
  acceptsCardAtRestaurant?: boolean;
}): Promise<{
  success: boolean;
  merchantId: string;
  offersDelivery: boolean;
  deliveryFeeFils: number;
  minDeliveryOrderFils: number;
  acceptsCardAtRestaurant: boolean;
  error?: string;
}> {
  const { merchantId } = params;
  if (!merchantId) {
    return {
      success: false,
      merchantId: '',
      offersDelivery: false,
      deliveryFeeFils: 0,
      minDeliveryOrderFils: 0,
      acceptsCardAtRestaurant: true,
      error: 'merchantId is required',
    };
  }
  const cleanDelivery = Boolean(params.offersDelivery);
  const cleanFeeFils = Math.max(0, Math.min(20000, Math.round(Number(params.deliveryFeeFils) || 0)));
  const cleanMinOrderFils = Math.max(
    0,
    Math.min(100000, Math.round(Number(params.minDeliveryOrderFils) || 0))
  );
  const cleanAcceptsCard = params.acceptsCardAtRestaurant !== false;

  const existing = merchantCommissionsMap.get(merchantId);
  if (existing) {
    merchantCommissionsMap.set(merchantId, {
      ...existing,
      offersDelivery: cleanDelivery,
      deliveryFeeFils: cleanFeeFils,
      minDeliveryOrderFils: cleanMinOrderFils,
      acceptsCardAtRestaurant: cleanAcceptsCard,
    });
  } else {
    merchantCommissionsMap.set(merchantId, {
      id: merchantId,
      name: merchantId,
      nameAr: merchantId,
      category: 'restaurants_cafeterias',
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      commissionPercent: currentPlatformSettings.defaultCommissionPercent,
      isOpen: true,
      offersDelivery: cleanDelivery,
      deliveryFeeFils: cleanFeeFils,
      minDeliveryOrderFils: cleanMinOrderFils,
      acceptsCardAtRestaurant: cleanAcceptsCard,
      isVerified: true,
      totalSalesAed: 0,
      activeListingsCount: 0,
      rating: 4.9,
    });
  }

  try {
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        offersDelivery: cleanDelivery,
        deliveryFeeFils: cleanFeeFils,
        minDeliveryOrderFils: cleanMinOrderFils,
        acceptsCardAtRestaurant: cleanAcceptsCard,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return {
    success: true,
    merchantId,
    offersDelivery: cleanDelivery,
    deliveryFeeFils: cleanFeeFils,
    minDeliveryOrderFils: cleanMinOrderFils,
    acceptsCardAtRestaurant: cleanAcceptsCard,
  };
}

export async function getMerchantDeliverySettings(merchantId: string): Promise<{
  offersDelivery: boolean;
  deliveryFeeFils: number;
  minDeliveryOrderFils: number;
  acceptsCardAtRestaurant: boolean;
}> {
  const cached = merchantCommissionsMap.get(merchantId);
  try {
    const snap = await adminDb.collection('merchants').doc(merchantId).get();
    if (snap.exists) {
      const d = snap.data() as Record<string, unknown>;
      return {
        offersDelivery: Boolean(d.offersDelivery ?? cached?.offersDelivery ?? false),
        deliveryFeeFils:
          typeof d.deliveryFeeFils === 'number'
            ? Math.max(0, Math.round(d.deliveryFeeFils))
            : cached?.deliveryFeeFils ?? 0,
        minDeliveryOrderFils:
          typeof d.minDeliveryOrderFils === 'number'
            ? Math.max(0, Math.round(d.minDeliveryOrderFils))
            : cached?.minDeliveryOrderFils ?? 0,
        acceptsCardAtRestaurant:
          typeof d.acceptsCardAtRestaurant === 'boolean'
            ? d.acceptsCardAtRestaurant
            : cached?.acceptsCardAtRestaurant !== false,
      };
    }
  } catch {
    // Fallback to memory cache
  }
  return {
    offersDelivery: Boolean(cached?.offersDelivery ?? false),
    deliveryFeeFils: cached?.deliveryFeeFils ?? 0,
    minDeliveryOrderFils: cached?.minDeliveryOrderFils ?? 0,
    acceptsCardAtRestaurant: cached?.acceptsCardAtRestaurant !== false,
  };
}

/**
 * Calculates exact integer Fils breakdown for any pay-at-restaurant / restaurant-delivery order.
 * Commission is calculated STRICTLY on food subtotal ONLY (never on restaurant delivery fee).
 */
export function calculateOrderFinancials(params: {
  orderId: string;
  customerId?: string;
  merchantId: string;
  merchantName?: string;
  subtotalFils: number;
  serviceFeeFils?: number;
  deliveryFeeFils?: number;
  pointsDiscountFils?: number;
  commissionRatePercent?: number;
  paymentMethod?: string;
  invoiceNumber?: string;
  orderStatus?: string;
  completedAt?: string;
}): TransactionFinancialBreakdown {
  const merchantPartner = merchantCommissionsMap.get(params.merchantId);
  const rawRate =
    params.commissionRatePercent ??
    merchantPartner?.commissionPercent ??
    currentPlatformSettings.defaultCommissionPercent;
  const rateCheck = validateCommissionRate(rawRate);
  const rate = rateCheck.valid ? rateCheck.sanitizedRate : 15;

  const subtotalFils = Math.round(params.subtotalFils);
  const serviceFeeFils =
    typeof params.serviceFeeFils === 'number' && params.serviceFeeFils >= 0
      ? Math.round(params.serviceFeeFils)
      : CUSTOMER_SERVICE_FEE_FILS;
  const deliveryFeeFils =
    typeof params.deliveryFeeFils === 'number' && params.deliveryFeeFils > 0
      ? Math.round(params.deliveryFeeFils)
      : 0;
  // IMPORTANT: Flaster commission is charged strictly on food subtotal ONLY (never on delivery fee)
  const platformCommissionFils = Math.round((subtotalFils * rate) / 100);
  const merchantNetEarningsFils = Math.max(0, subtotalFils - platformCommissionFils);
  const pointsDiscountFils = Math.max(0, Math.round(params.pointsDiscountFils || 0));
  const totalCustomerPaidFils = Math.max(
    0,
    subtotalFils + serviceFeeFils + deliveryFeeFils - pointsDiscountFils
  );

  // Pay-at-restaurant settlement math (delivery fee belongs 100% to the restaurant):
  // Net owed to Flaster = commission - pointsDiscount (if positive); if negative, Flaster owes restaurant the loyalty subsidy difference.
  const merchantOwesPlatformFils = Math.max(0, platformCommissionFils - pointsDiscountFils);
  const platformOwesMerchantFils = Math.max(0, pointsDiscountFils - platformCommissionFils);

  const nowIso = new Date().toISOString();
  const orderStatus = params.orderStatus || 'placed';
  const resolvedMerchantName =
    params.merchantName || merchantPartner?.nameAr || merchantPartner?.name || params.merchantId;

  const record: TransactionFinancialBreakdown = {
    orderId: params.orderId,
    invoiceNumber: params.invoiceNumber || getNextSequentialInvoiceNumber(),
    customerId: params.customerId,
    merchantId: params.merchantId,
    merchantName: resolvedMerchantName,
    subtotalFils,
    serviceFeeFils,
    deliveryFeeFils,
    totalCustomerPaidFils,
    commissionRatePercent: rate,
    platformCommissionFils,
    merchantNetPayoutFils: merchantNetEarningsFils,
    merchantNetEarningsFils,
    merchantOwesPlatformFils,
    platformOwesMerchantFils,
    logisticsPayoutFils: 0,
    platformLoyaltyFundedFils: pointsDiscountFils,
    pointsDiscountFils,
    paymentMethod: 'pickup_cash',
    isCashPayment: true,
    orderStatus,
    ...(params.completedAt ? { completedAt: params.completedAt } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  transactionLedgerMap.set(params.orderId, record);

  // Persist to Firestore /transaction_ledger/{orderId} (never memory-only)
  const firestorePayload: TransactionLedgerEntry = {
    orderId: record.orderId,
    invoiceNumber: record.invoiceNumber,
    ...(record.customerId ? { customerId: record.customerId } : {}),
    merchantId: record.merchantId,
    merchantName: resolvedMerchantName,
    subtotalFils: record.subtotalFils,
    serviceFeeFils: record.serviceFeeFils,
    deliveryFeeFils: record.deliveryFeeFils,
    pointsDiscountFils: record.pointsDiscountFils,
    totalCustomerPaidFils: record.totalCustomerPaidFils,
    commissionRatePercent: record.commissionRatePercent,
    platformCommissionFils: record.platformCommissionFils,
    merchantNetEarningsFils: record.merchantNetEarningsFils,
    merchantOwesPlatformFils: record.merchantOwesPlatformFils,
    platformOwesMerchantFils: record.platformOwesMerchantFils,
    paymentMethod: 'pickup_cash',
    orderStatus: record.orderStatus,
    ...(record.completedAt ? { completedAt: record.completedAt } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };

  void adminDb
    .collection('transaction_ledger')
    .doc(record.orderId)
    .set(firestorePayload, { merge: true })
    .catch(() => {
      // Firestore Admin unavailable locally; client-side sync also persists /transaction_ledger
    });

  return record;
}

/**
 * Updates an order's lifecycle status inside Firestore /transaction_ledger/{orderId}
 */
export async function updateTransactionLedgerStatus(
  orderId: string,
  newStatus: string,
  completedAt?: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const normalized =
    newStatus === 'collected' || newStatus === 'delivered' || newStatus === 'completed'
      ? 'completed'
      : newStatus;
  const existing = transactionLedgerMap.get(orderId);
  if (existing) {
    existing.orderStatus = normalized;
    existing.updatedAt = nowIso;
    if (normalized === 'completed') {
      existing.completedAt = completedAt || nowIso;
    }
    transactionLedgerMap.set(orderId, existing);
  }
  try {
    await adminDb
      .collection('transaction_ledger')
      .doc(orderId)
      .set(
        {
          orderId,
          orderStatus: normalized,
          ...(normalized === 'completed' ? { completedAt: completedAt || nowIso } : {}),
          updatedAt: nowIso,
        },
        { merge: true }
      );
  } catch {
    // Firestore Admin unavailable locally
  }
}

export async function getTransactionLedgerSynced(
  merchantId?: string
): Promise<TransactionFinancialBreakdown[]> {
  try {
    const baseCol = adminDb.collection('transaction_ledger');
    const snap = merchantId
      ? await baseCol.where('merchantId', '==', merchantId).get()
      : await baseCol.get();
    snap.forEach((docSnap: any) => {
      const d = docSnap.data() as Partial<TransactionFinancialBreakdown>;
      const id = d.orderId || docSnap.id;
      if (id && d.merchantId) {
        transactionLedgerMap.set(id, {
          orderId: id,
          invoiceNumber: d.invoiceNumber || '',
          customerId: d.customerId,
          merchantId: d.merchantId,
          merchantName: d.merchantName,
          subtotalFils: Math.round(d.subtotalFils || 0),
          serviceFeeFils: Math.round(d.serviceFeeFils || 0),
          deliveryFeeFils: Math.round(d.deliveryFeeFils || 0),
          totalCustomerPaidFils: Math.round(d.totalCustomerPaidFils || 0),
          commissionRatePercent: Number(d.commissionRatePercent ?? currentPlatformSettings.defaultCommissionPercent),
          platformCommissionFils: Math.round(d.platformCommissionFils || 0),
          merchantNetPayoutFils: Math.round(d.merchantNetEarningsFils ?? d.merchantNetPayoutFils ?? 0),
          merchantNetEarningsFils: Math.round(d.merchantNetEarningsFils ?? d.merchantNetPayoutFils ?? 0),
          merchantOwesPlatformFils: Math.round(d.merchantOwesPlatformFils || 0),
          platformOwesMerchantFils: Math.round(d.platformOwesMerchantFils || 0),
          logisticsPayoutFils: 0,
          platformLoyaltyFundedFils: Math.round(d.pointsDiscountFils ?? d.platformLoyaltyFundedFils ?? 0),
          pointsDiscountFils: Math.round(d.pointsDiscountFils ?? d.platformLoyaltyFundedFils ?? 0),
          paymentMethod: d.paymentMethod || 'pickup_cash',
          isCashPayment: true,
          orderStatus: d.orderStatus || 'placed',
          completedAt: d.completedAt,
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt || d.createdAt || new Date().toISOString(),
        });
      }
    });
  } catch {
    // Fallback to in-memory mirror synced on boot
  }
  const all = Array.from(transactionLedgerMap.values());
  const filtered = merchantId ? all.filter((t) => t.merchantId === merchantId) : all;
  return filtered.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function getMonthlyInvoicesSynced(
  merchantId?: string
): Promise<MonthlyInvoiceRecord[]> {
  try {
    const baseCol = adminDb.collection('monthly_invoices');
    const snap = merchantId
      ? await baseCol.where('merchantId', '==', merchantId).get()
      : await baseCol.get();
    snap.forEach((docSnap: any) => {
      const inv = docSnap.data() as MonthlyInvoiceRecord;
      const id = inv?.id || docSnap.id;
      if (id && inv?.month && inv?.merchantId) {
        monthlyInvoicesMap.set(id, { ...inv, id });
      }
    });
  } catch {
    // Fallback to mirror
  }
  const all = Array.from(monthlyInvoicesMap.values());
  const filtered = merchantId ? all.filter((i) => i.merchantId === merchantId) : all;
  return filtered.sort((a, b) => b.month.localeCompare(a.month));
}

export async function upsertMonthlyInvoiceRecord(params: {
  month: string;
  merchantId: string;
  merchantName: string;
  status: 'pending' | 'invoiced' | 'paid';
  ordersCount: number;
  grossSalesFils: number;
  commissionRatePercent: number;
  grossCommissionFils: number;
  pointsDiscountFils: number;
  netAmountDueFils: number;
  invoicedAt?: string;
  paidAt?: string;
  note?: string;
  updatedBy: string;
}): Promise<{ success: boolean; invoice?: MonthlyInvoiceRecord; error?: string }> {
  const cleanMonth = String(params.month || '').trim();
  const cleanMerchantId = String(params.merchantId || '').trim();
  if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
    return { success: false, error: 'Month must be in YYYY-MM format' };
  }
  if (!cleanMerchantId || !/^[a-zA-Z0-9_\-]+$/.test(cleanMerchantId)) {
    return { success: false, error: 'Valid merchantId is required' };
  }
  if (!['pending', 'invoiced', 'paid'].includes(params.status)) {
    return { success: false, error: 'Status must be pending, invoiced, or paid' };
  }

  const id = `${cleanMonth}_${cleanMerchantId}`;
  const nowIso = new Date().toISOString();
  const existing = monthlyInvoicesMap.get(id);
  const record: MonthlyInvoiceRecord = {
    id,
    month: cleanMonth,
    merchantId: cleanMerchantId,
    merchantName: String(params.merchantName || cleanMerchantId).trim().slice(0, 160),
    status: params.status,
    ordersCount: Math.max(0, Math.round(Number(params.ordersCount) || 0)),
    grossSalesFils: Math.max(0, Math.round(Number(params.grossSalesFils) || 0)),
    commissionRatePercent: Math.max(0, Math.min(100, Number(params.commissionRatePercent) || 0)),
    grossCommissionFils: Math.max(0, Math.round(Number(params.grossCommissionFils) || 0)),
    pointsDiscountFils: Math.max(0, Math.round(Number(params.pointsDiscountFils) || 0)),
    netAmountDueFils: Math.round(Number(params.netAmountDueFils) || 0),
    ...(params.invoicedAt ? { invoicedAt: String(params.invoicedAt).trim().slice(0, 64) } : {}),
    ...(params.paidAt ? { paidAt: String(params.paidAt).trim().slice(0, 64) } : {}),
    ...(params.note !== undefined ? { note: String(params.note).trim().slice(0, 500) } : {}),
    updatedBy: String(params.updatedBy || 'admin').trim().slice(0, 200),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  monthlyInvoicesMap.set(id, record);
  try {
    await adminDb.collection('monthly_invoices').doc(id).set(record, { merge: true });
  } catch {
    // Client-side admin write also persists /monthly_invoices
  }
  return { success: true, invoice: record };
}

export function getMerchantSettlementStatement(
  merchantId: string,
  merchantName?: string
): MerchantSettlementStatement {
  const merchantTransactions = Array.from(transactionLedgerMap.values()).filter(
    (t) => t.merchantId === merchantId
  );
  const completedTxns = merchantTransactions.filter((t) => t.orderStatus === 'completed');

  const grossSalesFils = completedTxns.reduce((sum, t) => sum + t.subtotalFils, 0);
  const totalPlatformCommissionFils = completedTxns.reduce(
    (sum, t) => sum + t.platformCommissionFils,
    0
  );
  const totalPointsDiscountFils = completedTxns.reduce(
    (sum, t) => sum + (t.pointsDiscountFils ?? t.platformLoyaltyFundedFils ?? 0),
    0
  );

  const netFils = totalPlatformCommissionFils - totalPointsDiscountFils;
  const netCommissionDueToFlasterFils = Math.max(0, netFils);
  const flasterOwesMerchantFils = Math.max(0, -netFils);

  const registeredPartner = merchantCommissionsMap.get(merchantId);
  const currentMonth = new Date().toISOString().slice(0, 7);

  return {
    merchantId,
    merchantName:
      merchantName ||
      registeredPartner?.nameAr ||
      registeredPartner?.name ||
      merchantId,
    statementPeriod: currentMonth,
    settlementFrequency: 'MONTHLY_COMMISSION_INVOICE',
    totalOrdersCount: merchantTransactions.length,
    completedOrdersCount: completedTxns.length,
    grossSalesFils,
    grossSalesAed: filsToAed(grossSalesFils),
    totalPlatformCommissionFils,
    totalPlatformCommissionAed: filsToAed(totalPlatformCommissionFils),
    totalPointsDiscountFils,
    totalPointsDiscountAed: filsToAed(totalPointsDiscountFils),
    netCommissionDueToFlasterFils,
    netCommissionDueToFlasterAed: filsToAed(netCommissionDueToFlasterFils),
    flasterOwesMerchantFils,
    flasterOwesMerchantAed: filsToAed(flasterOwesMerchantFils),
    settlementStatus: 'MONTHLY_INVOICE_PENDING',
    generatedAt: new Date().toISOString(),
  };
}

export function getPlatformFinancialSummary() {
  const allEntries = Array.from(transactionLedgerMap.values());
  const completedEntries = allEntries.filter((t) => t.orderStatus === 'completed');

  const totalOrdersCount = allEntries.length;
  const completedOrdersCount = completedEntries.length;
  const totalGmvFils = completedEntries.reduce((sum, t) => sum + t.subtotalFils, 0);
  const totalGrossCommissionFils = completedEntries.reduce(
    (sum, t) => sum + t.platformCommissionFils,
    0
  );
  const totalLoyaltyFundedFils = completedEntries.reduce(
    (sum, t) => sum + (t.pointsDiscountFils ?? t.platformLoyaltyFundedFils ?? 0),
    0
  );
  const totalNetCommissionFils = totalGrossCommissionFils - totalLoyaltyFundedFils;

  const paidInvoices = Array.from(monthlyInvoicesMap.values()).filter((inv) => inv.status === 'paid');
  const commissionCollectedFils = paidInvoices.reduce(
    (sum, inv) => sum + Math.max(0, inv.netAmountDueFils),
    0
  );
  const commissionReceivableFils = Math.max(0, totalNetCommissionFils - commissionCollectedFils);

  return {
    currency: 'AED / Fils',
    totalOrdersCount,
    completedOrdersCount,
    totalGmvFils,
    totalGmvAed: filsToAed(totalGmvFils),
    totalServiceFeesFils: 0,
    totalServiceFeesAed: 0,
    totalPlatformCommissionFils: totalGrossCommissionFils,
    totalPlatformCommissionAed: filsToAed(totalGrossCommissionFils),
    commissionReceivableFils,
    commissionReceivableAed: filsToAed(commissionReceivableFils),
    commissionCollectedFils,
    commissionCollectedAed: filsToAed(commissionCollectedFils),
    totalPlatformLoyaltyExpenseFils: totalLoyaltyFundedFils,
    totalPlatformLoyaltyExpenseAed: filsToAed(totalLoyaltyFundedFils),
    commissionModel: 'Per-Store Commission Rate (Completed Orders Only • 0.00 AED Customer Fee)',
    paymentModel: 'Pay Directly at Restaurant (Cash or Restaurant Card Machine)',
    fulfillmentModel: 'Collect Directly at Restaurant',
    settlementModel: 'Monthly Commission Invoice (Restaurant Pays Flaster Monthly)',
    loyaltyFundingModel: '100% Platform Funded by Flaster (Offset Against Monthly Commission)',
    settings: currentPlatformSettings,
    commissionLogs: commissionAuditLogs.slice(0, 50),
  };
}
