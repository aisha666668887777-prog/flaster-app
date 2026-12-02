/**
 * Flaster • SMART SAVING. LESS WASTE.
 * Financial Accounting, Commissions (0-50% Validated + Audit Log), Integer Fils & VAT (5/105)
 */

import { adminDb } from './adminAuth.ts';
import {
  CUSTOMER_SERVICE_FEE_FILS,
  DEFAULT_PLATFORM_SETTINGS,
  type MerchantSubscriptionTier,
  type PlatformSettings,
  type SubscriptionPlansConfig,
  type SubscriptionTierId,
  calculateIncludedVatFils,
  filsToAed,
  formatSequentialInvoiceNumber,
  resolveEffectiveMerchantCommission,
  validateCommissionRate,
} from '../config/platformConfig.ts';
import fs from 'fs';
import path from 'path';
import { INITIAL_MERCHANT_PARTNERS } from '../data/mockData.ts';
import type { CommissionAuditLog, MerchantPartner } from '../types/index.ts';

const NOTIFICATION_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface TransactionFinancialBreakdown {
  orderId: string;
  invoiceNumber: string;
  merchantId: string;
  subtotalFils: number;
  serviceFeeFils: number;
  deliveryFeeFils: number;
  vatFils: number; // Included 5% VAT = Math.round(totalCustomerPaidFils * 5 / 105)
  totalCustomerPaidFils: number;
  commissionRatePercent: number;
  platformCommissionFils: number;
  merchantNetPayoutFils: number;
  logisticsPayoutFils: number;
  platformLoyaltyFundedFils: number;
  paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash' | string;
  isCashPayment: boolean;
  createdAt: string;
}

export interface MerchantSettlementStatement {
  merchantId: string;
  merchantName: string;
  statementPeriod: string;
  settlementFrequency: 'WEEKLY_SUNDAY_DISBURSEMENT';
  totalOrdersCount: number;
  electronicOrdersCount: number;
  cashOrdersCount: number;
  grossSalesFils: number;
  grossSalesAed: number;
  electronicSalesAed: number;
  cashSalesAed: number;
  totalPlatformCommissionFils: number;
  totalPlatformCommissionAed: number;
  cashRetainedByMerchantAed: number;
  netBankTransferPayableFils: number;
  netBankTransferPayableAed: number;
  bankName: string;
  bankIban: string;
  settlementStatus: 'READY_FOR_DISBURSEMENT' | 'PROCESSED' | 'TRANSFERRED';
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
        trn: typeof data.trn === 'string' ? data.trn : currentPlatformSettings.trn,
        supportPhoneE164: typeof data.supportPhoneE164 === 'string' ? data.supportPhoneE164 : currentPlatformSettings.supportPhoneE164,
        defaultCommissionPercent:
          typeof data.defaultCommissionPercent === 'number'
            ? data.defaultCommissionPercent
            : currentPlatformSettings.defaultCommissionPercent,
        sequentialInvoiceCounter:
          typeof data.sequentialInvoiceCounter === 'number'
            ? data.sequentialInvoiceCounter
            : currentPlatformSettings.sequentialInvoiceCounter,
        ...(plansCheck?.valid && plansCheck.plans ? { subscriptionPlans: plansCheck.plans } : {}),
      };
    }
    const merchantsSnap = await adminDb.collection('merchants').get();
    merchantsSnap.forEach((docSnap: any) => {
      const data = docSnap.data() as Partial<MerchantPartner>;
      if (data && (data.id || docSnap.id)) {
        const id = data.id || docSnap.id;
        merchantCommissionsMap.set(id, {
          id,
          name: data.name || id,
          nameAr: data.nameAr || data.name || id,
          category: (data.category as MerchantPartner['category']) || 'restaurants_cafeterias',
          neighborhood: data.neighborhood || 'Ras Al Khaimah',
          neighborhoodAr: data.neighborhoodAr || 'رأس الخيمة',
          commissionPercent: typeof data.commissionPercent === 'number' ? data.commissionPercent : currentPlatformSettings.defaultCommissionPercent,
          subscriptionTier: data.subscriptionTier,
          subscriptionStatus: data.subscriptionStatus,
          subscriptionStartedAt: data.subscriptionStartedAt,
          subscriptionRenewsAt: data.subscriptionRenewsAt,
          autoRenew: typeof data.autoRenew === 'boolean' ? data.autoRenew : undefined,
          lastSubscriptionPaymentId: data.lastSubscriptionPaymentId,
          lastSubscriptionAmountAed:
            typeof data.lastSubscriptionAmountAed === 'number' ? data.lastSubscriptionAmountAed : undefined,
          subscriptionPaymentProvider: data.subscriptionPaymentProvider,
          isOpen: data.isOpen !== false,
          offersDelivery: Boolean(data.offersDelivery ?? false),
          isVerified: Boolean(data.isVerified ?? true),
          totalSalesAed: data.totalSalesAed || 0,
          activeListingsCount: data.activeListingsCount || 0,
          rating: data.rating || 4.9,
          phone: data.phone,
          notificationEmail:
            typeof data.notificationEmail === 'string' ? data.notificationEmail : undefined,
          pushEnabled: Boolean(data.pushEnabled ?? false),
          pushSubscriptionCount:
            typeof data.pushSubscriptionCount === 'number' ? data.pushSubscriptionCount : 0,
          iban: data.iban,
        });
      }
    });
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

// Transaction ledger synced with Firestore (clean slate for production)
const transactionLedger: TransactionFinancialBreakdown[] = [];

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
    trn: typeof updates.trn === 'string' ? updates.trn.trim().slice(0, 32) : currentPlatformSettings.trn,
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
      .collection('merchants')
      .doc(merchantId)
      .set(
        {
          ...updatedMerchant,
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

async function fetchPublicMerchantFromFirestoreRest(
  merchantId: string
): Promise<Record<string, unknown> | null> {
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
    const json = (await res.json()) as { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
    if (!json.fields) return null;
    return {
      phone: json.fields.phone?.stringValue,
      notificationEmail: json.fields.notificationEmail?.stringValue,
      pushEnabled: json.fields.pushEnabled?.booleanValue,
      nameAr: json.fields.nameAr?.stringValue,
      name: json.fields.name?.stringValue,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves a partner store's fallback notification email, Web Push flag, and name for automatic order alerts.
 * Checks in-memory registry first, then falls back to Firestore Admin SDK and public Firestore REST read.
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
    const merchantSnap = await adminDb.collection('merchants').doc(merchantId).get();
    if (merchantSnap.exists) {
      const data = merchantSnap.data() as Record<string, unknown>;
      return {
        phone: typeof data.phone === 'string' ? data.phone.trim() : cached?.phone,
        notificationEmail:
          typeof data.notificationEmail === 'string'
            ? data.notificationEmail.trim()
            : cached?.notificationEmail,
        pushEnabled: Boolean(data.pushEnabled ?? cached?.pushEnabled),
        nameAr: typeof data.nameAr === 'string' ? data.nameAr : cached?.nameAr,
        name: typeof data.name === 'string' ? data.name : cached?.name,
      };
    }
  } catch {
    // Firestore Admin unavailable on Starter Tier; fall back to public REST read of /merchants/{id}
  }

  const restDoc = await fetchPublicMerchantFromFirestoreRest(merchantId);
  if (restDoc) {
    return {
      phone: typeof restDoc.phone === 'string' ? restDoc.phone.trim() : cached?.phone,
      notificationEmail:
        typeof restDoc.notificationEmail === 'string'
          ? restDoc.notificationEmail.trim()
          : cached?.notificationEmail,
      pushEnabled: Boolean(restDoc.pushEnabled ?? cached?.pushEnabled),
      nameAr: typeof restDoc.nameAr === 'string' ? restDoc.nameAr : cached?.nameAr,
      name: typeof restDoc.name === 'string' ? restDoc.name : cached?.name,
    };
  }

  return cached
    ? {
        phone: cached.phone,
        notificationEmail: cached.notificationEmail,
        pushEnabled: Boolean(cached.pushEnabled),
        nameAr: cached.nameAr,
        name: cached.name,
      }
    : null;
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
    await adminDb.collection('merchants').doc(merchantId).set(
      {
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
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        subscriptionTier: tier,
        commissionPercent: tierCommission,
        updatedAt: new Date().toISOString(),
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
  };
  merchantCommissionsMap.set(merchantId, updated);

  try {
    await adminDb.collection('merchants').doc(merchantId).set(
      {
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
    await adminDb.collection('merchants').doc(merchantId).set(
      {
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
    await adminDb.collection('merchants').doc(merchantId).set(
      {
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
    await adminDb.collection('merchants').doc(merchantId).set(
      {
        subscriptionStatus: 'expired',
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

export async function updateMerchantDeliveryStatus(params: {
  merchantId: string;
  offersDelivery: boolean;
}): Promise<{ success: boolean; merchantId: string; offersDelivery: boolean; error?: string }> {
  const { merchantId, offersDelivery } = params;
  if (!merchantId) return { success: false, merchantId: '', offersDelivery: false, error: 'merchantId is required' };
  const cleanDelivery = Boolean(offersDelivery);

  const existing = merchantCommissionsMap.get(merchantId);
  if (existing) {
    merchantCommissionsMap.set(merchantId, { ...existing, offersDelivery: cleanDelivery });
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
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Graceful local fallback
  }

  return { success: true, merchantId, offersDelivery: cleanDelivery };
}

/**
 * Calculates exact integer Fils breakdown for any order including 5% VAT (total * 5 / 105)
 */
export function calculateOrderFinancials(params: {
  orderId: string;
  merchantId: string;
  subtotalFils: number;
  serviceFeeFils?: number;
  deliveryFeeFils?: number;
  pointsDiscountFils?: number;
  commissionRatePercent?: number;
  paymentMethod?: string;
  invoiceNumber?: string;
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
  const deliveryFeeFils = 0;
  const platformCommissionFils = Math.round((subtotalFils * rate) / 100);
  const merchantNetPayoutFils = subtotalFils - platformCommissionFils;
  const platformLoyaltyFundedFils = Math.round(params.pointsDiscountFils || 0);
  const totalCustomerPaidFils = Math.max(
    0,
    subtotalFils + serviceFeeFils - platformLoyaltyFundedFils
  );

  // Prices include 5% VAT -> VAT = total * 5 / 105
  const vatFils = calculateIncludedVatFils(totalCustomerPaidFils);
  const isCashPayment = params.paymentMethod === 'pickup_cash';

  const record: TransactionFinancialBreakdown = {
    orderId: params.orderId,
    invoiceNumber: params.invoiceNumber || getNextSequentialInvoiceNumber(),
    merchantId: params.merchantId,
    subtotalFils,
    serviceFeeFils,
    deliveryFeeFils,
    vatFils,
    totalCustomerPaidFils,
    commissionRatePercent: rate,
    platformCommissionFils,
    merchantNetPayoutFils,
    logisticsPayoutFils: 0,
    platformLoyaltyFundedFils,
    paymentMethod: params.paymentMethod || 'apple_pay',
    isCashPayment,
    createdAt: new Date().toISOString(),
  };

  transactionLedger.push(record);
  return record;
}

export function getMerchantSettlementStatement(
  merchantId: string,
  merchantName?: string
): MerchantSettlementStatement {
  const merchantTransactions = transactionLedger.filter((t) => t.merchantId === merchantId);

  const totalOrdersCount = merchantTransactions.length;
  const electronicTxns = merchantTransactions.filter((t) => !t.isCashPayment);
  const cashTxns = merchantTransactions.filter((t) => t.isCashPayment);

  const grossSalesFils = merchantTransactions.reduce((sum, t) => sum + t.subtotalFils, 0);
  const totalPlatformCommissionFils = merchantTransactions.reduce(
    (sum, t) => sum + t.platformCommissionFils,
    0
  );

  const electronicSalesFils = electronicTxns.reduce((sum, t) => sum + t.subtotalFils, 0);
  const cashSalesFils = cashTxns.reduce((sum, t) => sum + t.subtotalFils, 0);

  const netBankTransferPayableFils = Math.max(
    0,
    electronicSalesFils - totalPlatformCommissionFils
  );

  const registeredPartner = merchantCommissionsMap.get(merchantId);
  const defaultIban = registeredPartner?.iban || '';

  return {
    merchantId,
    merchantName:
      merchantName ||
      registeredPartner?.nameAr ||
      registeredPartner?.name ||
      merchantId,
    statementPeriod: `الأسبوع الحالي (${new Date().toLocaleDateString('ar-AE', {
      day: 'numeric',
      month: 'short',
    })} - الأحد القادم)`,
    settlementFrequency: 'WEEKLY_SUNDAY_DISBURSEMENT',
    totalOrdersCount,
    electronicOrdersCount: electronicTxns.length,
    cashOrdersCount: cashTxns.length,
    grossSalesFils,
    grossSalesAed: filsToAed(grossSalesFils),
    electronicSalesAed: filsToAed(electronicSalesFils),
    cashSalesAed: filsToAed(cashSalesFils),
    totalPlatformCommissionFils,
    totalPlatformCommissionAed: filsToAed(totalPlatformCommissionFils),
    cashRetainedByMerchantAed: filsToAed(cashSalesFils),
    netBankTransferPayableFils,
    netBankTransferPayableAed: filsToAed(netBankTransferPayableFils),
    bankName: 'Wio Bank PJSC - Wio Business UAE',
    bankIban: defaultIban,
    settlementStatus: 'READY_FOR_DISBURSEMENT',
    generatedAt: new Date().toISOString(),
  };
}

export function getPlatformFinancialSummary() {
  const totalOrdersCount = transactionLedger.length;
  const totalGmvFils = transactionLedger.reduce((sum, t) => sum + t.totalCustomerPaidFils, 0);
  const totalVatFils = transactionLedger.reduce((sum, t) => sum + t.vatFils, 0);
  const totalCommissionFils = transactionLedger.reduce(
    (sum, t) => sum + t.platformCommissionFils,
    0
  );
  const totalServiceFeesFils = transactionLedger.reduce(
    (sum, t) => sum + (t.serviceFeeFils ?? CUSTOMER_SERVICE_FEE_FILS),
    0
  );
  const totalPlatformRevenueFils = totalCommissionFils + totalServiceFeesFils;
  const totalMerchantPayoutsFils = transactionLedger.reduce(
    (sum, t) => sum + t.merchantNetPayoutFils,
    0
  );
  const totalLogisticsFeesFils = 0;
  const totalLoyaltyFundedFils = transactionLedger.reduce(
    (sum, t) => sum + t.platformLoyaltyFundedFils,
    0
  );

  const electronicCount = transactionLedger.filter((t) => !t.isCashPayment).length;
  const cashCount = transactionLedger.filter((t) => t.isCashPayment).length;

  return {
    currency: 'AED / Fils',
    totalOrdersCount,
    electronicOrdersCount: electronicCount,
    cashOrdersCount: cashCount,
    totalGmvFils,
    totalGmvAed: filsToAed(totalGmvFils),
    totalVatFils,
    totalVatAed: filsToAed(totalVatFils),
    totalServiceFeesFils,
    totalServiceFeesAed: filsToAed(totalServiceFeesFils),
    totalPlatformRevenueFils,
    totalPlatformRevenueAed: filsToAed(totalPlatformRevenueFils),
    totalMerchantNetPayableFils: totalMerchantPayoutsFils,
    totalMerchantNetPayableAed: filsToAed(totalMerchantPayoutsFils),
    totalJeeblyLogisticsPaidAed: filsToAed(totalLogisticsFeesFils),
    totalPlatformLoyaltyExpenseAed: filsToAed(totalLoyaltyFundedFils),
    commissionModel: '0-100% Flexible Per-Merchant Commission + Fixed 1.50 AED Customer Service Fee',
    logisticsModel: 'Self-Pickup Only at Restaurant Counter (No Delivery)',
    settlementPartner: 'Wio Bank PJSC - Wio Business Corporate IBAN Settlement',
    loyaltyFundingModel: '100% Platform Funded by Flaster (Zero Merchant Deductions)',
    settings: currentPlatformSettings,
    commissionLogs: commissionAuditLogs.slice(0, 50),
  };
}
