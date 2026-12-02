/**
 * Flaster • SMART SAVING. LESS WASTE.
 * Central Platform Configuration, Money (Fils) Utilities & Support Settings
 */

export type SubscriptionTierId = 'normal' | 'pro' | 'max';
export type MerchantSubscriptionTier = SubscriptionTierId | 'custom';

export interface SubscriptionPlanConfig {
  id: SubscriptionTierId;
  name: string;
  priceAed: number;
  commissionPercent: number;
  taglineAr?: string;
  taglineEn?: string;
  featuresAr?: string[];
  featuresEn?: string[];
  includesManagedSetup?: boolean;
  includesHomeSpotlight?: boolean;
}

export interface SubscriptionPlansConfig {
  normal: SubscriptionPlanConfig;
  pro: SubscriptionPlanConfig;
  max: SubscriptionPlanConfig;
}

export interface SubscriptionTierDefaultMeta {
  id: SubscriptionTierId;
  name: string;
  taglineAr: string;
  taglineEn: string;
  featuresAr: string[];
  featuresEn: string[];
  includesManagedSetup: boolean;
  includesHomeSpotlight: boolean;
}

export const SUBSCRIPTION_TIER_META: Record<SubscriptionTierId, SubscriptionTierDefaultMeta> = {
  normal: {
    id: 'normal',
    name: 'Normal',
    taglineAr: 'تخفيض نسبة العمولة فقط',
    taglineEn: 'Reduced commission rate only',
    featuresAr: [
      'تخفيض نسبة العمولة على الطلبات الجديدة',
      'لوحة تحكم كاملة لإدارة منتجاتك وعروضك بنفسك',
      'إشعارات فورية للطلبات (Web Push بصوت واهتزاز) مع بريد إلكتروني احتياطي',
    ],
    featuresEn: [
      'Reduced platform commission rate on new orders',
      'Full self-service portal to manage your products and offers',
      'Instant Web Push order alerts (sound & vibration) + email fallback',
    ],
    includesManagedSetup: false,
    includesHomeSpotlight: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    taglineAr: 'إضافة متجرك ورفع صور منتجاتك بالكامل من فريقنا',
    taglineEn: 'Full managed store setup & product photo uploads by our team',
    featuresAr: [
      'فريق فلاستر يضيف متجرك بالكامل ويجهّز حسابك نيابةً عنك',
      'رفع وتنسيق صور منتجاتك وعروضك الحقيقية من قِبل فريقنا',
      'أولوية في الدعم الفني وتحديث العروض عند الحاجة',
    ],
    featuresEn: [
      'Flaster team adds and sets up your entire store for you',
      'Our team uploads and formats your real product photos',
      'Priority partner onboarding & catalog support',
    ],
    includesManagedSetup: true,
    includesHomeSpotlight: false,
  },
  max: {
    id: 'max',
    name: 'Max',
    taglineAr: 'ظهور متجرك وعروضك في الواجهة الإعلانية الرئيسية للتطبيق',
    taglineEn: 'Main homepage advertising showcase for your store & items',
    featuresAr: [
      'عرض متجرك ومنتجاتك في الواجهة الرئيسية الإعلانية للتطبيق أمام جميع الزبائن',
      'إضافة المتجر بالكامل ورفع صور المنتجات من قِبل فريق فلاستر',
      'أعلى أولوية ظهور في التطبيق لجذب أكبر عدد من الطلبات والمبيعات',
    ],
    featuresEn: [
      'Featured store & items spotlight on the app main homepage showcase',
      'Full store setup & product photo uploads handled by Flaster team',
      'Top promotional visibility across the app to maximize orders',
    ],
    includesManagedSetup: true,
    includesHomeSpotlight: true,
  },
};

export function getPlanDisplayDetails(
  tier: SubscriptionTierId,
  plan?: SubscriptionPlanConfig | null
): SubscriptionTierDefaultMeta & { priceAed?: number; commissionPercent?: number } {
  const base = SUBSCRIPTION_TIER_META[tier];
  return {
    ...base,
    name: plan?.name?.trim() || base.name,
    taglineAr: plan?.taglineAr?.trim() || base.taglineAr,
    taglineEn: plan?.taglineEn?.trim() || base.taglineEn,
    featuresAr:
      Array.isArray(plan?.featuresAr) && plan.featuresAr.length > 0
        ? plan.featuresAr
        : base.featuresAr,
    featuresEn:
      Array.isArray(plan?.featuresEn) && plan.featuresEn.length > 0
        ? plan.featuresEn
        : base.featuresEn,
    includesManagedSetup:
      typeof plan?.includesManagedSetup === 'boolean'
        ? plan.includesManagedSetup
        : base.includesManagedSetup,
    includesHomeSpotlight:
      typeof plan?.includesHomeSpotlight === 'boolean'
        ? plan.includesHomeSpotlight
        : base.includesHomeSpotlight,
    priceAed: typeof plan?.priceAed === 'number' ? plan.priceAed : undefined,
    commissionPercent:
      typeof plan?.commissionPercent === 'number' ? plan.commissionPercent : undefined,
  };
}

export interface PlatformSettings {
  businessName: string;
  businessNameEn?: string;
  businessNameAr: string;
  trn: string; // UAE Tax Registration Number (15 digits). Empty string if not registered yet.
  supportPhoneE164: string; // e.g. "+971504116994" (no spaces for tel: links)
  supportWhatsappDigits: string; // e.g. "971504116994"
  supportEmail: string;
  vatRatePercent: number; // 5% UAE VAT included in prices
  defaultCommissionPercent: number; // Default fallback commission %
  minCommissionPercent: number; // 0%
  maxCommissionPercent: number; // 100%
  welcomeBonusPoints: number; // 90 points awarded upon signup
  pointsPerAed: number; // 100 points = 1 AED (1 point = 1 fil)
  sequentialInvoiceCounter: number;
  /**
   * Subscription tiers (Normal / Pro / Max) loaded strictly from Firestore /settings/global.
   * Undefined until configured & saved by Admin in the database (never hardcoded in logic).
   */
  subscriptionPlans?: SubscriptionPlansConfig;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  businessName: 'Flaster',
  businessNameEn: 'Flaster Smart Food Rescue LLC',
  businessNameAr: 'فلاستر',
  trn: '', // When empty -> label receipt as "Receipt" instead of "Tax Invoice"
  supportPhoneE164: '+971504116994',
  supportWhatsappDigits: '971504116994',
  supportEmail: 'support@flaster.ae',
  vatRatePercent: 5,
  defaultCommissionPercent: 15,
  minCommissionPercent: 0,
  maxCommissionPercent: 100,
  welcomeBonusPoints: 90,
  pointsPerAed: 100,
  sequentialInvoiceCounter: 1001,
};

/**
 * Resolves a merchant's effective commission percentage for NEW orders:
 * - If assigned to a subscription tier (normal / pro / max) AND that tier exists in live DB settings,
 *   uses the live tier commissionPercent from Firestore.
 * - Otherwise falls back to the merchant's custom commissionPercent or platform default.
 */
export function resolveEffectiveMerchantCommission(
  merchant: { subscriptionTier?: MerchantSubscriptionTier; commissionPercent?: number } | null | undefined,
  settings?: PlatformSettings | null
): number {
  const tier = merchant?.subscriptionTier;
  if (tier && tier !== 'custom' && settings?.subscriptionPlans?.[tier]) {
    const tierRate = settings.subscriptionPlans[tier].commissionPercent;
    if (typeof tierRate === 'number' && Number.isFinite(tierRate) && tierRate >= 0 && tierRate <= 100) {
      return Number(tierRate.toFixed(2));
    }
  }
  if (
    typeof merchant?.commissionPercent === 'number' &&
    Number.isFinite(merchant.commissionPercent) &&
    merchant.commissionPercent >= 0 &&
    merchant.commissionPercent <= 100
  ) {
    return Number(merchant.commissionPercent.toFixed(2));
  }
  return settings?.defaultCommissionPercent ?? DEFAULT_PLATFORM_SETTINGS.defaultCommissionPercent;
}

// Platform Pricing & Fee Rules
export const MIN_MERCHANT_ITEM_PRICE_AED = 0.01;
export const MIN_MERCHANT_ITEM_PRICE_FILS = 1; // Any positive price (> 0 AED) — full pricing freedom for merchants
// Online payment in the customer storefront is temporarily disabled for launch (all backend APIs/keys preserved).
// Consequently, customer service fee is 0.00 AED (can be restored anytime when online payment is re-enabled).
export const ONLINE_PAYMENTS_ENABLED_FOR_CUSTOMERS = false;
export const CUSTOMER_SERVICE_FEE_AED = 0;
export const CUSTOMER_SERVICE_FEE_FILS = 0;
export const MIN_REDEMPTION_POINTS = 500; // 500 points = 5.00 AED minimum redemption

// Official Flaster Social Hub (Linktree) & Follow-for-Points Rewards (6 platforms x 5 pts = 30 pts, Admin-verified)
export const SOCIAL_LINKTREE_URL = 'https://linktr.ee/flaster';
export const SOCIAL_FOLLOW_POINTS_PER_PAGE = 5;
export const SOCIAL_FOLLOW_PAGES = [
  {
    id: 'instagram',
    nameAr: 'إنستغرام',
    nameEn: 'Instagram',
    handle: 'flaster.ae',
    url: 'https://www.instagram.com/flaster.ae/',
  },
  {
    id: 'tiktok',
    nameAr: 'تيك توك',
    nameEn: 'TikTok',
    handle: '@flaster.ae',
    url: 'https://www.tiktok.com/@flaster.ae',
  },
  {
    id: 'facebook',
    nameAr: 'فيسبوك',
    nameEn: 'Facebook',
    handle: 'Flaster App',
    url: 'https://www.facebook.com/search/top?q=Flaster%20App',
  },
  {
    id: 'x',
    nameAr: 'إكس (X)',
    nameEn: 'X',
    handle: '@FLASTERae',
    url: 'https://x.com/FLASTERae',
  },
  {
    id: 'youtube',
    nameAr: 'يوتيوب',
    nameEn: 'YouTube',
    handle: '@FLASTER-v2o',
    url: 'https://www.youtube.com/@FLASTER-v2o',
  },
  {
    id: 'threads',
    nameAr: 'ثريدز (Threads)',
    nameEn: 'Threads',
    handle: 'flaster.ae',
    url: 'https://www.threads.net/@flaster.ae',
  },
] as const;

export type SocialFollowPageId = (typeof SOCIAL_FOLLOW_PAGES)[number]['id'];

const BLOCKED_FAKE_SOCIAL_HANDLES = new Set([
  'flaster',
  'flaster.ae',
  'flasterae',
  'flaster_ae',
  'flasterapp',
  'flaster-v2o',
  'test',
  'testing',
  'tester',
  'user',
  'username',
  'admin',
  'asdf',
  'asdfg',
  'qwerty',
  'zxcvb',
  'abc',
  'abcd',
  'abcde',
  'abcdef',
  '123',
  '1234',
  '12345',
  '123456',
  '1234567',
  '12345678',
  'none',
  'null',
  'fake',
  'random',
  'follow',
  'followed',
  'done',
  'ok',
  'yes',
  'account',
  'myaccount',
  'تم',
  'متابع',
  'تابعت',
  'تست',
  'تجربة',
  'تجربه',
  'حساب',
  'حسابي',
  'اسم',
  'مستخدم',
]);

/**
 * Validates that a customer entered a plausible real social handle (not blank, not random filler,
 * and not Flaster's own official account handle).
 */
export function validateCustomerSocialHandle(
  pageId: string,
  rawInput: string
): { valid: boolean; normalizedHandle: string; errorAr?: string; errorEn?: string } {
  const trimmed = String(rawInput || '').trim();
  const strippedAt = trimmed.replace(/^@+/, '').trim();
  const lowerCompact = strippedAt.toLowerCase().replace(/\s+/g, '');

  if (strippedAt.length < 3 || strippedAt.length > 45) {
    return {
      valid: false,
      normalizedHandle: '',
      errorAr: 'أدخل اسم حسابك الحقيقي بشكل صحيح (على الأقل 3 أحرف).',
      errorEn: 'Please enter your real account username (at least 3 characters).',
    };
  }

  if (
    BLOCKED_FAKE_SOCIAL_HANDLES.has(lowerCompact) ||
    BLOCKED_FAKE_SOCIAL_HANDLES.has(strippedAt.toLowerCase()) ||
    lowerCompact.includes('flaster')
  ) {
    return {
      valid: false,
      normalizedHandle: '',
      errorAr: 'يرجى إدخال اسم حسابك الشخصي الحقيقي (وليس اسم حساب فلاستر أو اسماً عشوائياً).',
      errorEn: 'Please enter your own real social handle (not Flaster’s handle or a placeholder).',
    };
  }

  // Reject single repeated character like "aaaaa" or "11111"
  if (/^(.)\1+$/u.test(lowerCompact)) {
    return {
      valid: false,
      normalizedHandle: '',
      errorAr: 'اسم الحساب غير صالح — يرجى إدخال اسم حسابك الحقيقي الذي تابعت به صفحتنا.',
      errorEn: 'Invalid handle — please enter the real account you used to follow our page.',
    };
  }

  if (pageId === 'facebook') {
    // Facebook allows display names (Arabic/English with spaces) or @username
    const fbClean = strippedAt.replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N}._\- ]{3,45}$/u.test(fbClean) || !/\p{L}{2}/u.test(fbClean)) {
      return {
        valid: false,
        normalizedHandle: '',
        errorAr: 'أدخل اسم حسابك الحقيقي على فيسبوك كما يظهر في صفحتك.',
        errorEn: 'Enter your real Facebook profile name or username.',
      };
    }
    return {
      valid: true,
      normalizedHandle: trimmed.startsWith('@') ? `@${fbClean.replace(/\s+/g, '')}` : fbClean,
    };
  }

  // Instagram, TikTok, X, YouTube, Threads handles: no spaces, valid handle characters, must contain a letter
  if (/\s/.test(strippedAt) || !/^[a-zA-Z0-9._-]{3,35}$/.test(strippedAt) || !/[a-zA-Z]/.test(strippedAt)) {
    return {
      valid: false,
      normalizedHandle: '',
      errorAr: 'اسم المستخدم يجب أن يكون بحروف إنجليزية وأرقام فقط بدون مسافات (مثال: @ahmed.uae).',
      errorEn: 'Username must contain English letters/numbers with no spaces (e.g. @ahmed.uae).',
    };
  }

  return {
    valid: true,
    normalizedHandle: `@${strippedAt}`,
  };
}

/**
 * Returns the final customer-facing item price in integer Fils (merchant price + optional customer service fee).
 */
export function getCustomerItemPriceFils(merchantPriceFils: number): number {
  if (!Number.isFinite(merchantPriceFils) || merchantPriceFils <= 0) return CUSTOMER_SERVICE_FEE_FILS;
  return Math.round(merchantPriceFils) + CUSTOMER_SERVICE_FEE_FILS;
}

/**
 * Returns the final customer-facing item price in AED (merchant price + optional customer service fee).
 */
export function getCustomerItemPriceAed(merchantPriceAed: number): number {
  if (!Number.isFinite(merchantPriceAed) || merchantPriceAed <= 0) return CUSTOMER_SERVICE_FEE_AED;
  return Number(((Math.round(merchantPriceAed * 100) + CUSTOMER_SERVICE_FEE_FILS) / 100).toFixed(2));
}

export const REFUND_POLICY_TEXT = {
  ar: 'سياسة الإلغاء والاسترداد: يُسمح بإلغاء الطلب واسترداد المبلغ كاملاً فقط طالما أن الطلب في حالة "تم الإرسال" (قبل قيام المتجر بقبول الطلب أو البدء في تحضيره). لا يُسمح بالإلغاء أو الاسترداد بعد قبول المتجر للطلب أو تحضيره أو استلامه.',
  en: 'Cancellation & Refund Policy: Full order cancellation and refund are permitted strictly while the order is in "Placed" status (before the merchant accepts or starts preparing the order). Refunds are blocked once accepted, prepared, or picked up.',
};

// Bootstrapped Admin Emails (Server & Client RBAC guard)
export const ADMIN_EMAIL_ALLOWLIST: string[] = [
  'flaster.ae@gmail.com',
  'aisha666668887777@gmail.com',
];

/**
 * Converts AED amount to integer UAE Fils (1 AED = 100 Fils).
 * Rounds safely to avoid floating-point drift.
 */
export function aedToFils(aed: number): number {
  if (!Number.isFinite(aed)) return 0;
  return Math.round(aed * 100);
}

/**
 * Converts integer UAE Fils to AED number for display only.
 */
export function filsToAed(fils: number): number {
  if (!Number.isFinite(fils)) return 0;
  return Number((Math.round(fils) / 100).toFixed(2));
}

/**
 * Formats integer UAE Fils as a two-decimal AED string (e.g., 3500 -> "35.00")
 */
export function formatFilsToAedString(fils: number): string {
  if (!Number.isFinite(fils)) return '0.00';
  return (Math.round(fils) / 100).toFixed(2);
}

/**
 * Prices include 5% UAE VAT:
 * VAT = totalFils * 5 / 105 (rounded to nearest integer fil)
 */
export function calculateIncludedVatFils(totalFils: number, vatRatePercent: number = 5): number {
  if (!Number.isFinite(totalFils) || totalFils <= 0) return 0;
  return Math.round((Math.round(totalFils) * vatRatePercent) / (100 + vatRatePercent));
}

/**
 * Net amount excluding 5% included VAT in integer fils
 */
export function calculateNetExclVatFils(totalFils: number): number {
  if (!Number.isFinite(totalFils) || totalFils <= 0) return 0;
  const roundedTotal = Math.round(totalFils);
  return roundedTotal - calculateIncludedVatFils(roundedTotal);
}

/**
 * Validates merchant commission rate: must be a number between 0 and 100 inclusive, never negative.
 */
export function validateCommissionRate(rate: number): { valid: boolean; sanitizedRate: number; error?: string } {
  if (typeof rate !== 'number' || Number.isNaN(rate) || !Number.isFinite(rate)) {
    return { valid: false, sanitizedRate: 15, error: 'Commission rate must be a valid number' };
  }
  if (rate < 0) {
    return { valid: false, sanitizedRate: 0, error: 'Commission rate cannot be negative (minimum 0%)' };
  }
  if (rate > 100) {
    return { valid: false, sanitizedRate: 100, error: 'Commission rate cannot exceed 100% (allowed range: 0–100%)' };
  }
  return { valid: true, sanitizedRate: Number(rate.toFixed(2)) };
}

/**
 * Generates a sequential invoice number formatted as INV-YYYY-XXXX
 */
export function formatSequentialInvoiceNumber(seq: number, date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const padded = String(Math.max(1, Math.floor(seq))).padStart(5, '0');
  return `INV-${year}-${padded}`;
}
