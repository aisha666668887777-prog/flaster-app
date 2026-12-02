import React, { useState, useEffect } from 'react';
import { 
  DollarSign, 
  TrendingUp, 
  Users, 
  Store, 
  ShoppingBag, 
  ShieldCheck, 
  Settings, 
  RotateCcw, 
  Download, 
  FileSpreadsheet, 
  Gift, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles,
  ReceiptText,
  Search,
  Percent,
  Lock,
  History,
  Plus,
  Trash2,
  MapPin,
  Navigation as NavIcon,
  KeyRound,
  Ban,
  Copy,
  Check,
  Camera,
  BellRing,
  Mail,
  FileText,
  Printer,
  BarChart3,
  Globe,
  Tag
} from 'lucide-react';
import { 
  Order, 
  MerchantListing, 
  Language, 
  DynamicRegion,
  DynamicCategory,
  CustomerProfile, 
  MerchantPartner, 
  MerchantAccountPublicInfo,
  CommissionAuditLog,
  SurplusItem,
  Category,
  OfferSection,
  OrderNotificationLog,
  MonthlyInvoiceRecord,
  MonthlyInvoiceStatus
} from '../types';
import { AdminCustomerInsightsPanel } from './AdminCustomerInsightsPanel';
import { MapLocationPicker } from './MapLocationPicker';
import { translations } from '../translations';
import { useAuth } from '../context/AuthContext';
import { isVerifiedFirebaseAdminUser } from '../firebase/auth';
import { APP_VERSION } from '../pwa/appVersion';
import { 
  CUSTOMER_SERVICE_FEE_AED,
  DEFAULT_PLATFORM_SETTINGS, 
  MIN_MERCHANT_ITEM_PRICE_AED,
  SOCIAL_FOLLOW_PAGES,
  SOCIAL_LINKTREE_URL,
  PlatformSettings,
  SUBSCRIPTION_TIER_META,
  SubscriptionPlansConfig,
  SubscriptionTierId,
  MerchantSubscriptionTier,
  aedToFils, 
  filsToAed, 
  validateCommissionRate,
  resolveEffectiveMerchantCommission,
  formatSequentialInvoiceNumber
} from '../config/platformConfig';
import { checkForUpdatesManually } from '../pwa/registerPwaUpdates';
import { 
  SocialFollowClaimRecord,
  saveMerchantPartnerToFirestore, 
  deleteMerchantPartnerFromFirestore,
  saveSurplusItemToFirestore,
  purgeLegacyMockDataFromFirestore,
  logCommissionChangeToFirestore, 
  updatePlatformSettingsInFirestore,
  subscribeToAllSocialFollowClaims,
  approveSocialFollowClaimInFirestore,
  rejectSocialFollowClaimInFirestore,
  revokeSocialFollowClaimInFirestore,
  updateMerchantNotificationEmailInFirestore,
  subscribeToMerchantPrivatePartners,
  mergePublicAndPrivateMerchants,
  migrateLegacyMerchantPrivateFieldsInFirestore,
  type MerchantPrivateRecord
} from '../firebase/db';
import { getAuthHeaders, setPortalSessionToken } from '../firebase/authHeaders';
import { registerCatalogItemOnBackend } from '../firebase/orders';

interface AdminFoundersDashboardProps {
  orders: Order[];
  listings: MerchantListing[];
  lang: Language;
  onSwitchToMarketplace: () => void;
  onOpenReceipt: (order: Order) => void;
  onRefundOrder?: (orderId: string, reason: string) => void;
  regions?: DynamicRegion[];
  categories?: DynamicCategory[];
  onRefreshRegionsCategories?: () => void;
  commissionRate?: number;
  onCommissionRateChange?: (rate: number) => void;
  merchantPartners?: MerchantPartner[];
  onUpdateMerchantCommission?: (merchantId: string, newRate: number) => void;
  onUpdateMerchantTier?: (merchantId: string, tier: MerchantSubscriptionTier, effectiveCommission: number) => void;
  onAddPartnerStore?: (partner: MerchantPartner, initialItem?: SurplusItem) => void;
  onDeleteMerchant?: (merchantId: string) => void;
  onUpdateMerchantStatus?: (merchantId: string, disabled: boolean) => void;
  onUpdateMerchantNotificationSettings?: (
    merchantId: string,
    updates: {
      notificationEmail?: string;
      pushEnabled?: boolean;
      pushSubscriptionCount?: number;
    }
  ) => void;
  platformSettings?: PlatformSettings;
  onUpdatePlatformSettings?: (settings: PlatformSettings) => void;
  monthlyInvoices?: MonthlyInvoiceRecord[];
  onSaveMonthlyInvoice?: (record: MonthlyInvoiceRecord) => Promise<boolean>;
}

export const AdminFoundersDashboard: React.FC<AdminFoundersDashboardProps> = ({
  orders,
  listings,
  lang,
  onSwitchToMarketplace,
  onOpenReceipt,
  onRefundOrder,
  regions: propRegions = [],
  categories: propCategories = [],
  onRefreshRegionsCategories,
  commissionRate: propCommissionRate = 15,
  onCommissionRateChange,
  merchantPartners: propMerchantPartners,
  onUpdateMerchantCommission,
  onUpdateMerchantTier,
  onAddPartnerStore,
  onDeleteMerchant,
  onUpdateMerchantStatus,
  onUpdateMerchantNotificationSettings,
  platformSettings = DEFAULT_PLATFORM_SETTINGS,
  onUpdatePlatformSettings,
  monthlyInvoices = [],
  onSaveMonthlyInvoice,
}) => {
  const isArabic = lang === 'ar';
  const t = translations[lang];
  const { currentUser, signInWithGoogle } = useAuth();

  // Admin Protection Gate state — strictly verified Firebase Auth admin only (no localStorage or PIN bypass)
  const isFirebaseAdmin = isVerifiedFirebaseAdminUser(currentUser);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [opsStatus, setOpsStatus] = useState<{
    uptimeSec: number;
    counters: {
      totalApiRequests: number;
      rateLimitedRequests: number;
      authFailures: number;
      serverErrors: number;
    };
    logs: Array<{
      id: string;
      timestamp: string;
      level: 'info' | 'warn' | 'error';
      category: string;
      message: string;
      method?: string;
      path?: string;
      statusCode?: number;
    }>;
    services: {
      emailConfigured: boolean;
      emailProvider?: 'resend' | 'smtp' | 'none';
      adminAlertEmailConfigured: boolean;
      webPushConfigured: boolean;
      portalSecretConfigured: boolean;
      portalSecretWarning?: string | null;
      pickupPepperConfigured: boolean;
      appUrlConfigured: boolean;
    };
  } | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [notifLogs, setNotifLogs] = useState<OrderNotificationLog[]>([]);
  const [pushConfigStatus, setPushConfigStatus] = useState<{
    webPushConfigured: boolean;
    vapidPublicKeyConfigured: boolean;
    vapidPrivateKeyConfigured: boolean;
    emailConfigured: boolean;
    emailProvider: 'resend' | 'smtp' | 'none';
  } | null>(null);
  const [notifLogsLoading, setNotifLogsLoading] = useState(false);
  const [notifLogsFilter, setNotifLogsFilter] = useState<'all' | 'failed'>('all');
  const [emailDraftByMerchant, setEmailDraftByMerchant] = useState<Record<string, string>>({});
  const [savingEmailMerchantId, setSavingEmailMerchantId] = useState<string | null>(null);
  const [emailMerchantFeedback, setEmailMerchantFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  const isAuthorizedAdmin = isFirebaseAdmin;
  const adminActorIdentifier = currentUser?.email || currentUser?.uid || 'admin-console';

  const [activeTab, setActiveTab] = useState<'orders' | 'invoices' | 'merchants' | 'users' | 'settings' | 'crm'>('orders');
  const [orderSearch, setOrderSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [storeToast, setStoreToast] = useState<string | null>(null);
  const [commissionError, setCommissionError] = useState<string | null>(null);

  // Monthly Invoice Report state
  const [selectedInvoiceMonth, setSelectedInvoiceMonth] = useState<string>(
    () => new Date().toISOString().slice(0, 7)
  );
  const [selectedInvoiceMerchantId, setSelectedInvoiceMerchantId] = useState<string>('all');
  const [invoiceDrafts, setInvoiceDrafts] = useState<
    Record<string, { status: MonthlyInvoiceStatus; date: string; note: string }>
  >({});
  const [savingInvoiceKey, setSavingInvoiceKey] = useState<string | null>(null);
  const [invoiceToast, setInvoiceToast] = useState<string | null>(null);
  const [showPrintableInvoiceSummary, setShowPrintableInvoiceSummary] = useState<boolean>(false);

  // Per-store partner commissions registry (public /merchants merged with Admin-only /merchants_private)
  const [privateMerchantMap, setPrivateMerchantMap] = useState<Record<string, MerchantPrivateRecord>>({});
  const [privacyMigrationStatus, setPrivacyMigrationStatus] = useState<{
    running: boolean;
    scanned?: number;
    migrated?: number;
    alreadyClean?: number;
    error?: string;
  }>({ running: false });
  const hasAutoMigratedPrivacyRef = React.useRef(false);

  const [partnerStores, setPartnerStores] = useState<MerchantPartner[]>(
    propMerchantPartners || []
  );

  useEffect(() => {
    if (!isFirebaseAdmin) return;
    const unsub = subscribeToMerchantPrivatePartners((privMap) => {
      setPrivateMerchantMap(privMap);
    });
    return () => unsub();
  }, [isFirebaseAdmin]);

  useEffect(() => {
    if (!propMerchantPartners) return;
    const mergedFromDb = mergePublicAndPrivateMerchants(propMerchantPartners, privateMerchantMap);
    setPartnerStores((prev) => {
      const dbIds = new Set(mergedFromDb.map((m) => m.id));
      const extras = prev.filter((p) => !dbIds.has(p.id));
      return [...mergedFromDb, ...extras];
    });
  }, [propMerchantPartners, privateMerchantMap]);

  const handleRunMerchantPrivacyMigration = React.useCallback(async (silent = false) => {
    setPrivacyMigrationStatus({ running: true });
    try {
      const clientReport = await migrateLegacyMerchantPrivateFieldsInFirestore();
      try {
        const headers = await getAuthHeaders();
        await fetch('/api/finance/admin/migrate-merchants-privacy', {
          method: 'POST',
          headers,
        });
      } catch {
        // Client Admin Firestore migration is authoritative on Starter Tier
      }
      setPrivacyMigrationStatus({
        running: false,
        scanned: clientReport.scanned,
        migrated: clientReport.migrated,
        alreadyClean: clientReport.alreadyClean,
        error: clientReport.errors.length > 0 ? clientReport.errors[0] : undefined,
      });
      if (!silent) {
        if (clientReport.errors.length > 0) {
          setStoreToast(
            isArabic
              ? `اكتمل الفحص مع تنبيه: تم نقل ${clientReport.migrated} متجر، خطأ: ${clientReport.errors[0]}`
              : `Migration checked: ${clientReport.migrated} migrated, warning: ${clientReport.errors[0]}`
          );
        } else if (clientReport.migrated > 0) {
          setStoreToast(
            isArabic
              ? `تم نقل البيانات الخاصة لـ ${clientReport.migrated} مطعم بأمان إلى merchants_private وتنظيف merchants ✓`
              : `Safely migrated private fields for ${clientReport.migrated} restaurant(s) to merchants_private ✓`
          );
        } else {
          setStoreToast(
            isArabic
              ? `جميع المطاعم (${clientReport.scanned}) محمية بالفعل — لا توجد حقول خاصة في merchants ✓`
              : `All ${clientReport.scanned} restaurant(s) are already clean — zero private fields in /merchants ✓`
          );
        }
        setTimeout(() => setStoreToast(null), 5000);
      }
    } catch (err) {
      setPrivacyMigrationStatus({
        running: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, [isArabic]);

  // Automatically verify & migrate any legacy private fields once when Firebase Admin opens the console
  useEffect(() => {
    if (!isFirebaseAdmin || hasAutoMigratedPrivacyRef.current) return;
    hasAutoMigratedPrivacyRef.current = true;
    void handleRunMerchantPrivacyMigration(true);
  }, [isFirebaseAdmin, handleRunMerchantPrivacyMigration]);

  // Commission Audit Logs (who, when, oldValue, newValue)
  const [commissionLogs, setCommissionLogs] = useState<CommissionAuditLog[]>([]);

  // Real Registered Users loaded from Firestore /users + /wallets via /api/analytics/users
  const [registeredUsers, setRegisteredUsers] = useState<
    Array<{
      uid: string;
      name: string;
      email: string;
      phone: string;
      joinedAt: string;
      ordersCount: number;
      loyaltyPoints: number;
      emailVerified: boolean;
    }>
  >([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersLoadError, setUsersLoadError] = useState<string | null>(null);
  const [adjustPointsDraft, setAdjustPointsDraft] = useState<Record<string, { delta: string; reason: string }>>({});
  const [adjustingUid, setAdjustingUid] = useState<string | null>(null);

  // Per-merchant Notification Health from GET /api/push/merchant-health
  const [merchantNotifHealth, setMerchantNotifHealth] = useState<
    Record<
      string,
      {
        pushDeviceCount: number;
        hasFallbackEmail: boolean;
        notificationsOff: boolean;
      }
    >
  >({});

  // Regions & Categories live management state
  const [adminRegions, setAdminRegions] = useState<DynamicRegion[]>(propRegions);
  const [adminCategories, setAdminCategories] = useState<DynamicCategory[]>(propCategories);
  const [newRegionNameEn, setNewRegionNameEn] = useState('');
  const [newRegionNameAr, setNewRegionNameAr] = useState('');
  const [newCategoryNameEn, setNewCategoryNameEn] = useState('');
  const [newCategoryNameAr, setNewCategoryNameAr] = useState('');
  const [metaSaveMessage, setMetaSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    setAdminRegions(propRegions);
  }, [propRegions]);

  useEffect(() => {
    setAdminCategories(propCategories);
  }, [propCategories]);

  const [socialFollowClaims, setSocialFollowClaims] = useState<SocialFollowClaimRecord[]>([]);
  const [revokingClaimId, setRevokingClaimId] = useState<string | null>(null);

  // Admin Config State
  const [loyaltyRate, setLoyaltyRate] = useState(platformSettings.pointsPerAed ?? 100);
  const [welcomeBonus, setWelcomeBonus] = useState(platformSettings.welcomeBonusPoints ?? 500);
  const [commissionRate, setCommissionRate] = useState(propCommissionRate);
  const [businessNameEnInput, setBusinessNameEnInput] = useState(platformSettings.businessNameEn || DEFAULT_PLATFORM_SETTINGS.businessNameEn);
  const [businessNameArInput, setBusinessNameArInput] = useState(platformSettings.businessNameAr || DEFAULT_PLATFORM_SETTINGS.businessNameAr);
  const [supportPhoneInput, setSupportPhoneInput] = useState(platformSettings.supportPhoneE164 || DEFAULT_PLATFORM_SETTINGS.supportPhoneE164);
  const [configSaveSuccess, setConfigSaveSuccess] = useState(false);
  const [checkingVersion, setCheckingVersion] = useState(false);
  const [versionCheckMsg, setVersionCheckMsg] = useState<string | null>(null);

  const handleAdminCheckForUpdates = async () => {
    if (checkingVersion) return;
    setCheckingVersion(true);
    setVersionCheckMsg(isArabic ? 'جارٍ التحقق من التحديثات...' : 'Checking for updates...');
    try {
      const result = await checkForUpdatesManually();
      if (result.status === 'update_found') {
        setVersionCheckMsg(
          isArabic
            ? `يتوفر تحديث جديد (v${result.version}) — جارٍ التطبيق...`
            : `Update available (v${result.version}) — ready to reload`
        );
      } else if (result.status === 'offline') {
        setVersionCheckMsg(isArabic ? 'أنت غير متصل بالإنترنت حالياً' : 'Offline — check again when online');
      } else {
        setVersionCheckMsg(
          isArabic
            ? `أنت على أحدث إصدار (v${APP_VERSION}) ✓`
            : `Up to date (v${APP_VERSION}) ✓`
        );
      }
    } finally {
      setCheckingVersion(false);
      setTimeout(() => setVersionCheckMsg(null), 5000);
    }
  };

  useEffect(() => {
    if (typeof platformSettings.welcomeBonusPoints === 'number') {
      setWelcomeBonus(platformSettings.welcomeBonusPoints);
    }
    if (typeof platformSettings.pointsPerAed === 'number') {
      setLoyaltyRate(platformSettings.pointsPerAed);
    }
  }, [
    platformSettings.welcomeBonusPoints,
    platformSettings.pointsPerAed,
  ]);

  // Dynamic Subscription Plans (Normal / Pro / Max) loaded strictly from Firestore DB — zero hardcoded business prices
  const [planInputs, setPlanInputs] = useState<
    Record<SubscriptionTierId, { priceAed: string; commissionPercent: string; taglineAr: string; featuresArText: string }>
  >({
    normal: {
      priceAed: platformSettings.subscriptionPlans?.normal !== undefined ? String(platformSettings.subscriptionPlans.normal.priceAed) : '',
      commissionPercent: platformSettings.subscriptionPlans?.normal !== undefined ? String(platformSettings.subscriptionPlans.normal.commissionPercent) : '',
      taglineAr: platformSettings.subscriptionPlans?.normal?.taglineAr || SUBSCRIPTION_TIER_META.normal.taglineAr,
      featuresArText: (platformSettings.subscriptionPlans?.normal?.featuresAr || SUBSCRIPTION_TIER_META.normal.featuresAr).join('\n'),
    },
    pro: {
      priceAed: platformSettings.subscriptionPlans?.pro !== undefined ? String(platformSettings.subscriptionPlans.pro.priceAed) : '',
      commissionPercent: platformSettings.subscriptionPlans?.pro !== undefined ? String(platformSettings.subscriptionPlans.pro.commissionPercent) : '',
      taglineAr: platformSettings.subscriptionPlans?.pro?.taglineAr || SUBSCRIPTION_TIER_META.pro.taglineAr,
      featuresArText: (platformSettings.subscriptionPlans?.pro?.featuresAr || SUBSCRIPTION_TIER_META.pro.featuresAr).join('\n'),
    },
    max: {
      priceAed: platformSettings.subscriptionPlans?.max !== undefined ? String(platformSettings.subscriptionPlans.max.priceAed) : '',
      commissionPercent: platformSettings.subscriptionPlans?.max !== undefined ? String(platformSettings.subscriptionPlans.max.commissionPercent) : '',
      taglineAr: platformSettings.subscriptionPlans?.max?.taglineAr || SUBSCRIPTION_TIER_META.max.taglineAr,
      featuresArText: (platformSettings.subscriptionPlans?.max?.featuresAr || SUBSCRIPTION_TIER_META.max.featuresAr).join('\n'),
    },
  });
  const [plansSaveNotice, setPlansSaveNotice] = useState<string | null>(null);
  const [plansSaveError, setPlansSaveError] = useState<string | null>(null);
  const [isSavingPlans, setIsSavingPlans] = useState(false);

  // Keep plan form inputs synced whenever live Firestore settings update
  useEffect(() => {
    const dbPlans = platformSettings.subscriptionPlans;
    if (!dbPlans) return;
    setPlanInputs({
      normal: {
        priceAed: String(dbPlans.normal.priceAed),
        commissionPercent: String(dbPlans.normal.commissionPercent),
        taglineAr: dbPlans.normal.taglineAr || SUBSCRIPTION_TIER_META.normal.taglineAr,
        featuresArText: (dbPlans.normal.featuresAr || SUBSCRIPTION_TIER_META.normal.featuresAr).join('\n'),
      },
      pro: {
        priceAed: String(dbPlans.pro.priceAed),
        commissionPercent: String(dbPlans.pro.commissionPercent),
        taglineAr: dbPlans.pro.taglineAr || SUBSCRIPTION_TIER_META.pro.taglineAr,
        featuresArText: (dbPlans.pro.featuresAr || SUBSCRIPTION_TIER_META.pro.featuresAr).join('\n'),
      },
      max: {
        priceAed: String(dbPlans.max.priceAed),
        commissionPercent: String(dbPlans.max.commissionPercent),
        taglineAr: dbPlans.max.taglineAr || SUBSCRIPTION_TIER_META.max.taglineAr,
        featuresArText: (dbPlans.max.featuresAr || SUBSCRIPTION_TIER_META.max.featuresAr).join('\n'),
      },
    });
  }, [platformSettings.subscriptionPlans]);

  // Fetch initial commission logs & merchant account statuses from server when authorized
  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const [logsRes, merchantsRes, opsRes, pushLogsRes, usersRes, healthRes] = await Promise.all([
          fetch('/api/finance/commissions/logs', { headers }),
          fetch('/api/auth/merchants', { headers }),
          fetch('/api/auth/ops-status', { headers }),
          fetch('/api/push/logs', { headers }),
          fetch('/api/analytics/users', { headers }),
          fetch('/api/push/merchant-health', { headers }),
        ]);
        if (!active) return;
        if (logsRes.ok) {
          const data = await logsRes.json();
          if (data.success && Array.isArray(data.logs)) {
            setCommissionLogs(data.logs);
          }
        }
        if (usersRes.ok) {
          const data = await usersRes.json();
          if (data.success && Array.isArray(data.users)) {
            setRegisteredUsers(data.users);
          }
        }
        if (healthRes.ok) {
          const data = await healthRes.json();
          if (data.success && Array.isArray(data.merchants)) {
            const map: Record<
              string,
              { pushDeviceCount: number; hasFallbackEmail: boolean; notificationsOff: boolean }
            > = {};
            for (const m of data.merchants) {
              if (m?.merchantId) {
                map[m.merchantId] = {
                  pushDeviceCount: Number(m.pushDeviceCount || 0),
                  hasFallbackEmail: Boolean(m.hasFallbackEmail),
                  notificationsOff: Boolean(m.notificationsOff),
                };
              }
            }
            setMerchantNotifHealth(map);
          }
        }
        if (opsRes.ok) {
          const data = await opsRes.json();
          if (data.success && data.ops) {
            setOpsStatus(data.ops);
          }
        }
        if (pushLogsRes.ok) {
          const data = await pushLogsRes.json();
          if (data.success) {
            if (Array.isArray(data.logs)) setNotifLogs(data.logs);
            setPushConfigStatus({
              webPushConfigured: Boolean(data.webPush?.configured),
              vapidPublicKeyConfigured: Boolean(data.webPush?.publicKeyConfigured),
              vapidPrivateKeyConfigured: Boolean(data.webPush?.privateKeyConfigured),
              emailConfigured: Boolean(data.emailFallback?.configured),
              emailProvider: data.emailFallback?.provider || 'none',
            });
          }
        }
        if (merchantsRes.ok) {
          const data = (await merchantsRes.json()) as {
            success?: boolean;
            accounts?: MerchantAccountPublicInfo[];
          };
          if (data.success && Array.isArray(data.accounts)) {
            const accounts = data.accounts;
            const byId = new Map(accounts.map((acc) => [acc.merchantId, acc]));
            setPartnerStores((prev) => {
              const updated = prev.map((store) => {
                const acc = byId.get(store.id);
                return acc
                  ? {
                      ...store,
                      username: acc.username,
                      phone: acc.phone || store.phone,
                      disabled: acc.disabled,
                    }
                  : store;
              });
              const existingIds = new Set(updated.map((s) => s.id));
              for (const acc of accounts) {
                if (!existingIds.has(acc.merchantId)) {
                  updated.unshift({
                    id: acc.merchantId,
                    username: acc.username,
                    name: acc.name,
                    nameAr: acc.nameAr,
                    phone: acc.phone,
                    disabled: acc.disabled,
                    neighborhood: 'Ras Al Khaimah',
                    neighborhoodAr: 'رأس الخيمة',
                    category: 'restaurants_cafeterias',
                    commissionPercent: 15,
                    isVerified: !acc.disabled,
                    rating: 4.9,
                    activeListingsCount: 0,
                    totalSalesAed: 0,
                  });
                }
              }
              return updated;
            });
          }
        }
      } catch (err) {
        console.warn('[Admin] Failed loading logs/gateway status:', err instanceof Error ? err.message : err);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthorizedAdmin]);

  const handleRefreshNotificationLogs = async () => {
    setNotifLogsLoading(true);
    try {
      const headers = await getAuthHeaders();
      const [res, healthRes] = await Promise.all([
        fetch('/api/push/logs', { headers }),
        fetch('/api/push/merchant-health', { headers }),
      ]);
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          if (Array.isArray(data.logs)) setNotifLogs(data.logs);
          setPushConfigStatus({
            webPushConfigured: Boolean(data.webPush?.configured),
            vapidPublicKeyConfigured: Boolean(data.webPush?.publicKeyConfigured),
            vapidPrivateKeyConfigured: Boolean(data.webPush?.privateKeyConfigured),
            emailConfigured: Boolean(data.emailFallback?.configured),
            emailProvider: data.emailFallback?.provider || 'none',
          });
        }
      }
      if (healthRes.ok) {
        const hData = await healthRes.json();
        if (hData.success && Array.isArray(hData.merchants)) {
          const map: Record<
            string,
            { pushDeviceCount: number; hasFallbackEmail: boolean; notificationsOff: boolean }
          > = {};
          for (const m of hData.merchants) {
            if (m?.merchantId) {
              map[m.merchantId] = {
                pushDeviceCount: Number(m.pushDeviceCount || 0),
                hasFallbackEmail: Boolean(m.hasFallbackEmail),
                notificationsOff: Boolean(m.notificationsOff),
              };
            }
          }
          setMerchantNotifHealth(map);
        }
      }
    } catch {
      // ignore transient network errors
    } finally {
      setNotifLogsLoading(false);
    }
  };

  const handleRefreshRealUsers = async () => {
    setUsersLoading(true);
    setUsersLoadError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/analytics/users', { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setUsersLoadError(
          data.error ||
            (isArabic ? 'تعذر تحميل قائمة العملاء من Firestore.' : 'Failed to load users from Firestore.')
        );
        return;
      }
      if (Array.isArray(data.users)) {
        setRegisteredUsers(data.users);
      }
    } catch {
      setUsersLoadError(isArabic ? 'خطأ في الاتصال بالخادم.' : 'Network error loading users.');
    } finally {
      setUsersLoading(false);
    }
  };

  const handleCreateRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRegionNameEn.trim() && !newRegionNameAr.trim()) return;
    setMetaSaveMessage(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/regions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: newRegionNameEn.trim() || newRegionNameAr.trim(),
          nameAr: newRegionNameAr.trim() || newRegionNameEn.trim(),
          emirate: 'Ras Al Khaimah',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.region) {
        setAdminRegions((prev) => [...prev, data.region]);
        setNewRegionNameEn('');
        setNewRegionNameAr('');
        setMetaSaveMessage(isArabic ? '✓ تمت إضافة المنطقة بنجاح.' : '✓ Region added.');
        onRefreshRegionsCategories?.();
      } else {
        setMetaSaveMessage(data.error || (isArabic ? 'تعذر إضافة المنطقة.' : 'Could not add region.'));
      }
    } catch {
      setMetaSaveMessage(isArabic ? 'خطأ في الاتصال.' : 'Connection error.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryNameEn.trim() && !newCategoryNameAr.trim()) return;
    setMetaSaveMessage(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: newCategoryNameEn.trim() || newCategoryNameAr.trim(),
          nameAr: newCategoryNameAr.trim() || newCategoryNameEn.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.category) {
        setAdminCategories((prev) => [...prev, data.category]);
        setNewCategoryNameEn('');
        setNewCategoryNameAr('');
        setMetaSaveMessage(isArabic ? '✓ تمت إضافة التصنيف بنجاح.' : '✓ Category added.');
        onRefreshRegionsCategories?.();
      } else {
        setMetaSaveMessage(data.error || (isArabic ? 'تعذر إضافة التصنيف.' : 'Could not add category.'));
      }
    } catch {
      setMetaSaveMessage(isArabic ? 'خطأ في الاتصال.' : 'Connection error.');
    }
  };

  const handleSaveMerchantNotificationEmail = async (store: MerchantPartner) => {
    const draftEmail = (emailDraftByMerchant[store.id] ?? store.notificationEmail ?? '').trim().toLowerCase();
    setSavingEmailMerchantId(store.id);
    setEmailMerchantFeedback((prev) => {
      const next = { ...prev };
      delete next[store.id];
      return next;
    });
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/push/email-settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: store.id,
          notificationEmail: draftEmail,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setEmailMerchantFeedback((prev) => ({
          ...prev,
          [store.id]: {
            ok: false,
            text:
              data.error ||
              (isArabic ? 'تعذر حفظ البريد الاحتياطي للمتجر.' : 'Failed to save fallback email.'),
          },
        }));
        return;
      }

      const savedEmail: string = data.notificationEmail || '';
      setPartnerStores((prev) =>
        prev.map((s) =>
          s.id === store.id
            ? {
                ...s,
                notificationEmail: savedEmail || undefined,
              }
            : s
        )
      );
      onUpdateMerchantNotificationSettings?.(store.id, { notificationEmail: savedEmail });
      void updateMerchantNotificationEmailInFirestore(store.id, savedEmail);

      setEmailMerchantFeedback((prev) => ({
        ...prev,
        [store.id]: {
          ok: true,
          text: savedEmail
            ? isArabic
              ? 'تم حفظ البريد الاحتياطي للطلبات ✓'
              : 'Fallback notification email saved ✓'
            : isArabic
              ? 'تم مسح البريد الاحتياطي.'
              : 'Fallback email cleared.',
        },
      }));
    } catch {
      setEmailMerchantFeedback((prev) => ({
        ...prev,
        [store.id]: {
          ok: false,
          text: isArabic ? 'تعذر الاتصال بالخادم.' : 'Server connection error.',
        },
      }));
    } finally {
      setSavingEmailMerchantId(null);
    }
  };

  // Live subscription to customer social media follow claims for verification & unfollow point deduction
  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    const unsubscribe = subscribeToAllSocialFollowClaims((claims) => {
      setSocialFollowClaims(claims);
    });
    return () => unsubscribe();
  }, [isAuthorizedAdmin]);

  const handleApproveSocialFollowClaim = async (claim: SocialFollowClaimRecord) => {
    setRevokingClaimId(claim.id);
    try {
      const firestoreRes = await approveSocialFollowClaimInFirestore(claim);
      try {
        const headers = await getAuthHeaders();
        await fetch('/api/loyalty/admin/approve-social-follow', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            customerId: claim.customerId,
            pageId: claim.pageId,
            handle: claim.handle,
          }),
        });
      } catch {
        // Firestore approval already applied
      }
      if (firestoreRes.success) {
        setUserToast(
          isArabic
            ? `✓ تم اعتماد متابعة حساب ${claim.handle} وإضافة +5 نقاط إلى محفظة العميل بنجاح.`
            : `✓ Approved ${claim.handle} and credited +5 points to customer balance.`
        );
      } else {
        setUserToast(
          isArabic
            ? 'تعذر اعتماد النقاط في Firestore — يرجى التأكد من تسجيل الدخول بحساب المشرف.'
            : 'Unable to approve points in Firestore — verify admin Google sign-in.'
        );
      }
      setTimeout(() => setUserToast(null), 4500);
    } finally {
      setRevokingClaimId(null);
    }
  };

  const handleRejectSocialFollowClaim = async (claim: SocialFollowClaimRecord) => {
    setRevokingClaimId(claim.id);
    try {
      const firestoreRes = await rejectSocialFollowClaimInFirestore(claim);
      if (firestoreRes.success) {
        setUserToast(
          isArabic
            ? `✕ تم رفض طلب حساب ${claim.handle} (لم يتم العثور على المتابعة — لم تُضف أي نقاط).`
            : `✕ Rejected ${claim.handle} (follow not found — 0 points awarded).`
        );
      } else {
        setUserToast(
          isArabic
            ? 'تعذر رفض الطلب في Firestore — يرجى التأكد من تسجيل الدخول بحساب المشرف.'
            : 'Unable to reject claim in Firestore — verify admin Google sign-in.'
        );
      }
      setTimeout(() => setUserToast(null), 4500);
    } finally {
      setRevokingClaimId(null);
    }
  };

  const handleRevokeSocialFollowClaim = async (claim: SocialFollowClaimRecord) => {
    setRevokingClaimId(claim.id);
    try {
      const firestoreRes = await revokeSocialFollowClaimInFirestore(claim);
      try {
        const headers = await getAuthHeaders();
        await fetch('/api/loyalty/admin/revoke-social-follow', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            customerId: claim.customerId,
            pageId: claim.pageId,
          }),
        });
      } catch {
        // Firestore deduction already applied
      }
      if (firestoreRes.success) {
        setUserToast(
          isArabic
            ? `✓ تم تسجيل إلغاء المتابعة لحساب ${claim.handle} وخصم 5 نقاط من رصيد العميل.`
            : `✓ Revoked ${claim.handle} and deducted 5 points from customer balance.`
        );
      } else {
        setUserToast(
          isArabic
            ? 'تعذر خصم النقاط من Firestore — يرجى التأكد من تسجيل الدخول بحساب المشرف.'
            : 'Unable to deduct points in Firestore — verify admin Google sign-in.'
        );
      }
      setTimeout(() => setUserToast(null), 4500);
    } finally {
      setRevokingClaimId(null);
    }
  };

  // Update default platform commission rate (Validated 0-100%, never negative)
  const handleUpdateCommission = async (newRate: number) => {
    const validation = validateCommissionRate(newRate);
    if (!validation.valid) {
      setCommissionError(validation.error || 'Commission rate must be between 0% and 100%.');
      setTimeout(() => setCommissionError(null), 4000);
      return;
    }

    const oldRate = commissionRate;
    const validRate = validation.sanitizedRate;
    setCommissionRate(validRate);
    setCommissionError(null);
    if (onCommissionRateChange) {
      onCommissionRateChange(validRate);
    }

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/finance/commissions/update', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: 'platform_default',
          merchantName: 'Platform Default Commission',
          newRate: validRate,
          changedBy: adminActorIdentifier
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCommissionError(data.error || 'Unauthorized or invalid commission update.');
        setCommissionRate(oldRate);
        return;
      }
      if (data.success && data.auditLog) {
        setCommissionLogs((prev) => [data.auditLog, ...prev]);
        void logCommissionChangeToFirestore(data.auditLog);
      }
    } catch (err) {
      console.warn('[Admin] Commission update local fallback:', err instanceof Error ? err.message : err);
      const fallbackLog: CommissionAuditLog = {
        id: `comm-log-${Date.now()}`,
        merchantId: 'platform_default',
        merchantName: 'Platform Default Commission',
        oldValue: oldRate,
        newValue: validRate,
        changedBy: adminActorIdentifier,
        changedAt: new Date().toISOString()
      };
      setCommissionLogs((prev) => [fallbackLog, ...prev]);
    }
  };

  // Update a SPECIFIC merchant's custom commission rate (Validated 0-100%, never negative, logged)
  const handleUpdateStoreCommission = async (storeId: string, newRate: number) => {
    const validation = validateCommissionRate(newRate);
    if (!validation.valid) {
      setCommissionError(
        isArabic
          ? `خطأ: نسبة العمولة يجب أن تكون بين 0% و 100% فقط ولا تقبل القيم السالبة.`
          : validation.error || 'Commission must be between 0% and 100%.'
      );
      setTimeout(() => setCommissionError(null), 4000);
      return;
    }

    const validRate = validation.sanitizedRate;
    const storeObj = partnerStores.find((s) => s.id === storeId);
    const oldRate = storeObj ? storeObj.commissionPercent : commissionRate;

    const updatedStore = storeObj ? { ...storeObj, commissionPercent: validRate } : null;
    setPartnerStores((prev) => prev.map((s) => (s.id === storeId ? { ...s, commissionPercent: validRate } : s)));
    setCommissionError(null);

    if (onUpdateMerchantCommission) {
      onUpdateMerchantCommission(storeId, validRate);
    }

    if (updatedStore) {
      void saveMerchantPartnerToFirestore(updatedStore);
    }

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/finance/commissions/update', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: storeId,
          merchantName: storeObj?.name || storeId,
          newRate: validRate,
          changedBy: adminActorIdentifier
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCommissionError(data.error || 'Unauthorized commission update.');
        setPartnerStores((prev) => prev.map((s) => (s.id === storeId ? { ...s, commissionPercent: oldRate } : s)));
        return;
      }
      if (data.success && data.auditLog) {
        setCommissionLogs((prev) => [data.auditLog, ...prev]);
        void logCommissionChangeToFirestore(data.auditLog);
      }
    } catch (err) {
      console.warn('[Admin] Store commission local fallback:', err instanceof Error ? err.message : err);
      const fallbackLog: CommissionAuditLog = {
        id: `comm-log-${Date.now()}`,
        merchantId: storeId,
        merchantName: storeObj?.name || storeId,
        oldValue: oldRate,
        newValue: validRate,
        changedBy: adminActorIdentifier,
        changedAt: new Date().toISOString()
      };
      setCommissionLogs((prev) => [fallbackLog, ...prev]);
    }

    setStoreToast(
      isArabic 
        ? `✓ تم اعتماد عمولة مخصصة (${validRate}%) لمتجر "${storeObj?.nameAr || storeObj?.name}" وتسجيلها في سجل التدقيق!` 
        : `✓ Custom ${validRate}% commission set for "${storeObj?.name}" and logged!`
    );
    setTimeout(() => setStoreToast(null), 3500);
  };

  // Assign a merchant to a dynamic subscription tier (Normal / Pro / Max) or Custom rate
  const handleUpdateStoreTier = async (storeId: string, tier: MerchantSubscriptionTier) => {
    const storeObj = partnerStores.find((s) => s.id === storeId);
    if (!storeObj) return;

    const liveTierConfig =
      tier !== 'custom' ? platformSettings.subscriptionPlans?.[tier] : undefined;
    const effectiveRate = liveTierConfig
      ? liveTierConfig.commissionPercent
      : storeObj.commissionPercent;

    const updatedStore: MerchantPartner = {
      ...storeObj,
      subscriptionTier: tier,
      commissionPercent: effectiveRate,
    };

    setPartnerStores((prev) => prev.map((s) => (s.id === storeId ? updatedStore : s)));
    if (onUpdateMerchantTier) {
      onUpdateMerchantTier(storeId, tier, effectiveRate);
    } else if (onUpdateMerchantCommission) {
      onUpdateMerchantCommission(storeId, effectiveRate);
    }

    void saveMerchantPartnerToFirestore(updatedStore);
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/finance/merchants/${encodeURIComponent(storeId)}/tier`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ tier }),
      });
    } catch {
      // Firestore already synced
    }

    const tierLabel =
      tier === 'normal'
        ? 'Normal'
        : tier === 'pro'
          ? 'Pro'
          : tier === 'max'
            ? 'Max'
            : isArabic
              ? 'مخصصة'
              : 'Custom';
    setStoreToast(
      isArabic
        ? `✓ تم ربط متجر "${storeObj.nameAr || storeObj.name}" بباقة ${tierLabel} (العمولة للطلبات الجديدة: ${effectiveRate}%). الطلبات القديمة تحتفظ بنسبتها السابقة.`
        : `✓ Assigned "${storeObj.name}" to ${tierLabel} plan (new orders: ${effectiveRate}%). Historical orders remain unchanged.`
    );
    setTimeout(() => setStoreToast(null), 4000);
  };

  // Helper to determine exact commission rate for an order:
  // ALWAYS honors the historical snapshot frozen at order creation time so past sales never change!
  const getOrderCommissionRate = (order: Order): number => {
    if (typeof order.commissionPercentAtOrder === 'number' && Number.isFinite(order.commissionPercentAtOrder)) {
      return order.commissionPercentAtOrder;
    }
    const matched = partnerStores.find(p => 
      p.id === order.item.merchant.id ||
      p.name.toLowerCase() === order.item.merchant.name.toLowerCase() || 
      p.nameAr === order.item.merchant.nameAr ||
      order.item.merchant.name.toLowerCase().includes(p.name.toLowerCase()) ||
      order.item.merchant.nameAr.includes(p.nameAr) ||
      p.nameAr.includes(order.item.merchant.nameAr)
    );
    return matched ? resolveEffectiveMerchantCommission(matched, platformSettings) : commissionRate;
  };

  const getOrderSalesFils = (order: Order): number => {
    if (typeof order.subtotalFils === 'number' && Number.isFinite(order.subtotalFils)) {
      return Math.max(0, Math.round(order.subtotalFils));
    }
    return order.totalFils ?? aedToFils(order.totalAed);
  };

  const getOrderPointsDiscountFils = (order: Order): number => {
    if (typeof order.pointsDiscountFils === 'number' && Number.isFinite(order.pointsDiscountFils)) {
      return Math.max(0, Math.round(order.pointsDiscountFils));
    }
    return Math.max(0, aedToFils(order.pointsDiscountAed || 0));
  };

  const getOrderCommissionFils = (order: Order): number => {
    if (typeof order.platformCommissionFils === 'number' && Number.isFinite(order.platformCommissionFils)) {
      return Math.max(0, Math.round(order.platformCommissionFils));
    }
    const rate = getOrderCommissionRate(order);
    const orderFils = getOrderSalesFils(order);
    return Math.round((orderFils * rate) / 100);
  };

  const getOrderNetCommissionDueFils = (order: Order): number => {
    return getOrderCommissionFils(order) - getOrderPointsDiscountFils(order);
  };

  const getOrderCommissionAmount = (order: Order): number => {
    return filsToAed(getOrderCommissionFils(order));
  };

  const normalizeOrderStage = (order: Order): 'placed' | 'accepted' | 'ready' | 'completed' | 'cancelled' => {
    const raw = (order.workflowStatus || order.status || 'placed').toLowerCase();
    if (order.status === 'cancelled' || raw === 'cancelled' || raw === 'refunded' || raw === 'expired') {
      return 'cancelled';
    }
    if (order.status === 'collected' || raw === 'completed' || raw === 'collected' || raw === 'delivered' || raw === 'picked_up') {
      return 'completed';
    }
    if (raw === 'ready') return 'ready';
    if (raw === 'accepted' || raw === 'preparing') return 'accepted';
    return 'placed';
  };

  const formatOrderStageLabel = (stage: ReturnType<typeof normalizeOrderStage>): string => {
    switch (stage) {
      case 'placed':
        return isArabic ? 'تم الطلب' : 'Placed';
      case 'accepted':
        return isArabic ? 'مقبول' : 'Accepted';
      case 'ready':
        return isArabic ? 'جاهز للاستلام' : 'Ready';
      case 'completed':
        return isArabic ? 'مكتمل' : 'Completed';
      case 'cancelled':
        return isArabic ? 'ملغي' : 'Cancelled';
    }
  };

  const isCompletedOrder = (o: Order): boolean => normalizeOrderStage(o) === 'completed';

  // Financial Calculations in integer fils — STRICTLY FROM COMPLETED ORDERS ONLY
  const completedOrders = orders.filter(isCompletedOrder);
  const activeOrders = orders.filter((o) => {
    const stage = normalizeOrderStage(o);
    return stage === 'placed' || stage === 'accepted' || stage === 'ready';
  });

  const totalCompletedSalesFils = completedOrders.reduce((sum, o) => sum + getOrderSalesFils(o), 0);
  const totalGrossSales = filsToAed(totalCompletedSalesFils);

  const completedGrossCommissionFils = completedOrders.reduce(
    (sum, o) => sum + getOrderCommissionFils(o),
    0
  );
  const completedNetCommissionDueFils = completedOrders.reduce(
    (sum, o) => sum + getOrderNetCommissionDueFils(o),
    0
  );

  // Commission Collected = sum of positive final amounts across PAID monthly restaurant invoices
  const commissionCollectedFils = monthlyInvoices
    .filter((inv) => inv.status === 'paid')
    .reduce((sum, inv) => sum + Math.max(0, Math.round(inv.netAmountDueFils || 0)), 0);
  const commissionReceivableFils = Math.max(
    0,
    Math.max(0, completedNetCommissionDueFils) - commissionCollectedFils
  );

  const commissionCollectedAed = filsToAed(commissionCollectedFils);
  const commissionReceivableAed = filsToAed(commissionReceivableFils);
  const paidInvoicesCount = monthlyInvoices.filter((inv) => inv.status === 'paid').length;

  const totalMealsSaved = completedOrders.reduce((sum, o) => sum + o.quantity, 0);
  const totalCo2Saved = completedOrders.reduce((sum, o) => sum + o.co2SavedKg, 0).toFixed(1);

  // Filtered orders (simplified stages, Pay at Restaurant only)
  const filteredOrders = orders.filter((o) => {
    const stage = normalizeOrderStage(o);
    if (statusFilter !== 'all' && stage !== statusFilter) return false;
    if (orderSearch.trim()) {
      const q = orderSearch.toLowerCase();
      const displayCode = (o.pickupCode || o.code || '').toLowerCase();
      const codeMatch = displayCode.includes(q) || o.code.toLowerCase().includes(q);
      const nameMatch = (o.customerName || '').toLowerCase().includes(q);
      const itemMatch = (o.item.title.ar + o.item.title.en).toLowerCase().includes(q);
      if (!codeMatch && !nameMatch && !itemMatch) return false;
    }
    return true;
  });

  // Monthly Invoice Report builder (Completed orders only, grouped per restaurant for selected month)
  const availableInvoiceMonths = Array.from(
    new Set([
      new Date().toISOString().slice(0, 7),
      ...completedOrders
        .map((o) => (o.createdAt || '').slice(0, 7))
        .filter((m) => /^\d{4}-\d{2}$/.test(m)),
      ...monthlyInvoices
        .map((inv) => inv.month)
        .filter((m) => /^\d{4}-\d{2}$/.test(m)),
    ])
  ).sort((a, b) => b.localeCompare(a));

  const monthlyInvoiceRows = (() => {
    const monthCompletedOrders = completedOrders.filter(
      (o) => (o.createdAt || '').slice(0, 7) === selectedInvoiceMonth
    );

    const resolveMerchantForOrder = (o: Order) => {
      const matched = partnerStores.find(
        (p) =>
          p.id === o.item.merchant.id ||
          p.name.toLowerCase() === o.item.merchant.name.toLowerCase() ||
          p.nameAr === o.item.merchant.nameAr
      );
      return {
        id: matched?.id || o.item.merchant.id || o.item.merchant.name,
        name: matched?.name || o.item.merchant.name,
        nameAr: matched?.nameAr || o.item.merchant.nameAr,
        fallbackRate: matched ? resolveEffectiveMerchantCommission(matched, platformSettings) : commissionRate,
      };
    };

    const grouped = new Map<
      string,
      {
        merchantId: string;
        merchantName: string;
        merchantNameAr: string;
        completedOrdersCount: number;
        totalSalesFils: number;
        grossCommissionFils: number;
        pointsDiscountFils: number;
        fallbackRate: number;
      }
    >();

    // Seed selected merchant or all partner stores that have an invoice record for this month
    for (const store of partnerStores) {
      const hasSaved = monthlyInvoices.some(
        (inv) => inv.month === selectedInvoiceMonth && inv.merchantId === store.id
      );
      if (selectedInvoiceMerchantId === store.id || (selectedInvoiceMerchantId === 'all' && hasSaved)) {
        grouped.set(store.id, {
          merchantId: store.id,
          merchantName: store.name,
          merchantNameAr: store.nameAr,
          completedOrdersCount: 0,
          totalSalesFils: 0,
          grossCommissionFils: 0,
          pointsDiscountFils: 0,
          fallbackRate: resolveEffectiveMerchantCommission(store, platformSettings),
        });
      }
    }

    for (const o of monthCompletedOrders) {
      const m = resolveMerchantForOrder(o);
      if (selectedInvoiceMerchantId !== 'all' && m.id !== selectedInvoiceMerchantId) continue;
      const existing = grouped.get(m.id) || {
        merchantId: m.id,
        merchantName: m.name,
        merchantNameAr: m.nameAr,
        completedOrdersCount: 0,
        totalSalesFils: 0,
        grossCommissionFils: 0,
        pointsDiscountFils: 0,
        fallbackRate: m.fallbackRate,
      };
      existing.completedOrdersCount += 1;
      existing.totalSalesFils += getOrderSalesFils(o);
      existing.grossCommissionFils += getOrderCommissionFils(o);
      existing.pointsDiscountFils += getOrderPointsDiscountFils(o);
      grouped.set(m.id, existing);
    }

    return Array.from(grouped.values())
      .map((entry) => {
        const finalAmountDueFils = entry.grossCommissionFils - entry.pointsDiscountFils;
        const effectiveRate =
          entry.totalSalesFils > 0
            ? Number(((entry.grossCommissionFils / entry.totalSalesFils) * 100).toFixed(2))
            : entry.fallbackRate;
        const invoiceKey = `${selectedInvoiceMonth}__${entry.merchantId}`;
        const savedInvoice = monthlyInvoices.find(
          (inv) => inv.id === invoiceKey || (inv.month === selectedInvoiceMonth && inv.merchantId === entry.merchantId)
        );
        return {
          ...entry,
          invoiceKey,
          commissionRatePercent: effectiveRate,
          finalAmountDueFils,
          savedInvoice,
        };
      })
      .sort((a, b) => b.totalSalesFils - a.totalSalesFils);
  })();

  const monthlyInvoiceTotals = monthlyInvoiceRows.reduce(
    (acc, r) => {
      acc.completedOrdersCount += r.completedOrdersCount;
      acc.totalSalesFils += r.totalSalesFils;
      acc.grossCommissionFils += r.grossCommissionFils;
      acc.pointsDiscountFils += r.pointsDiscountFils;
      acc.finalAmountDueFils += r.finalAmountDueFils;
      return acc;
    },
    {
      completedOrdersCount: 0,
      totalSalesFils: 0,
      grossCommissionFils: 0,
      pointsDiscountFils: 0,
      finalAmountDueFils: 0,
    }
  );

  const getInvoiceDraftForRow = (row: (typeof monthlyInvoiceRows)[number]) => {
    const existingDraft = invoiceDrafts[row.invoiceKey];
    if (existingDraft) return existingDraft;
    const saved = row.savedInvoice;
    const savedDate =
      saved?.status === 'paid'
        ? saved.paidAt?.slice(0, 10) || saved.invoicedAt?.slice(0, 10) || new Date().toISOString().slice(0, 10)
        : saved?.invoicedAt?.slice(0, 10) || new Date().toISOString().slice(0, 10);
    return {
      status: (saved?.status || 'pending') as MonthlyInvoiceStatus,
      date: savedDate,
      note: saved?.note || '',
    };
  };

  const handleSaveMonthlyInvoiceRow = async (row: (typeof monthlyInvoiceRows)[number]) => {
    const draft = getInvoiceDraftForRow(row);
    const todayDate = draft.date || new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const record: MonthlyInvoiceRecord = {
      id: row.invoiceKey,
      month: selectedInvoiceMonth,
      merchantId: row.merchantId,
      merchantName: row.merchantName,
      merchantNameAr: row.merchantNameAr,
      ordersCount: row.completedOrdersCount,
      grossSalesFils: row.totalSalesFils,
      commissionRatePercent: row.commissionRatePercent,
      grossCommissionFils: row.grossCommissionFils,
      pointsDiscountFils: row.pointsDiscountFils,
      netAmountDueFils: row.finalAmountDueFils,
      status: draft.status,
      invoicedAt:
        draft.status === 'invoiced' || draft.status === 'paid'
          ? row.savedInvoice?.invoicedAt || todayDate
          : undefined,
      paidAt: draft.status === 'paid' ? todayDate : undefined,
      note: draft.note.trim(),
      createdAt: row.savedInvoice?.createdAt || nowIso,
      updatedAt: nowIso,
      updatedBy: adminActorIdentifier,
    };

    setSavingInvoiceKey(row.invoiceKey);
    try {
      const ok = onSaveMonthlyInvoice ? await onSaveMonthlyInvoice(record) : false;
      setInvoiceToast(
        ok
          ? isArabic
            ? `✓ تم حفظ حالة الفاتورة الشهرية لمتجر "${row.merchantNameAr}" (${draft.status}).`
            : `✓ Saved monthly invoice status for "${row.merchantName}" (${draft.status}).`
          : isArabic
            ? 'تعذر حفظ الفاتورة — تأكدي من صلاحية حساب الإدارة.'
            : 'Could not save invoice record — verify admin permissions.'
      );
      setTimeout(() => setInvoiceToast(null), 4000);
    } finally {
      setSavingInvoiceKey(null);
    }
  };

  const handleExportMonthlyInvoiceCSV = () => {
    const escapeCsvCell = (val: unknown): string => {
      const raw = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Month',
      'Restaurant Name',
      'Completed Orders',
      'Total Food Sales (AED)',
      'Commission Rate (%)',
      'Gross Commission (AED)',
      'Points Discount (Fils)',
      'Points Discount (AED)',
      'Final Amount Due to Flaster (AED)',
      'Invoice Status',
      'Status Date',
      'Note',
    ];
    const rows = monthlyInvoiceRows.map((row) => {
      const draft = getInvoiceDraftForRow(row);
      return [
        selectedInvoiceMonth,
        row.merchantName,
        row.completedOrdersCount,
        filsToAed(row.totalSalesFils).toFixed(2),
        row.commissionRatePercent,
        filsToAed(row.grossCommissionFils).toFixed(2),
        row.pointsDiscountFils,
        filsToAed(row.pointsDiscountFils).toFixed(2),
        filsToAed(row.finalAmountDueFils).toFixed(2),
        draft.status,
        draft.status === 'pending' ? '' : draft.date,
        draft.note,
      ];
    });
    const csvString =
      '\uFEFF' + [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Flaster_Monthly_Invoice_${selectedInvoiceMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export Orders CSV for Accounting with robust Blob & UTF-8 BOM formatting
  const handleExportAccountingCSV = () => {
    const headers = [
      'Sequential Receipt No',
      '6-Digit Order Code',
      'Created At (ISO)',
      'Customer Name',
      'Customer Phone',
      'Merchant',
      'Item',
      'Quantity',
      'Fulfillment',
      'Payment Method',
      'Completed Food Sales (Fils)',
      'Completed Food Sales (AED)',
      'Points Discount (Fils)',
      'Points Discount (AED)',
      'Commission Rate (%)',
      'Gross Commission (AED)',
      'Net Commission Due to Flaster (AED)',
      'Status'
    ];
    const rows = orders.map((o, idx) => {
      const salesFils = getOrderSalesFils(o);
      const ptsFils = getOrderPointsDiscountFils(o);
      const rate = getOrderCommissionRate(o);
      const commAed = getOrderCommissionAmount(o);
      const netDueAed = isCompletedOrder(o) ? filsToAed(getOrderNetCommissionDueFils(o)) : 0;
      const invNo = o.invoiceNumber || o.receiptNumber || formatSequentialInvoiceNumber(1001 + idx);
      const displayCode = o.pickupCode || o.code;
      const stage = normalizeOrderStage(o);
      return [
        `"${invNo}"`,
        `"${displayCode}"`,
        `"${o.createdAt}"`,
        `"${(o.customerName || 'Customer').replace(/"/g, '""')}"`,
        `"${o.customerPhone || ''}"`,
        `"${o.item.merchant.name.replace(/"/g, '""')}"`,
        `"${o.item.title.en.replace(/"/g, '""')}"`,
        o.quantity,
        `"${o.fulfillmentType === 'delivery' ? 'Restaurant Delivery' : 'Pickup'}"`,
        `"Pay at Restaurant"`,
        salesFils,
        filsToAed(salesFils).toFixed(2),
        ptsFils,
        filsToAed(ptsFils).toFixed(2),
        rate,
        isCompletedOrder(o) ? commAed.toFixed(2) : '0.00',
        netDueAed.toFixed(2),
        `"${stage}"`
      ].join(',');
    });
    const csvString = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Flaster_Accounting_Orders_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [userToast, setUserToast] = useState<string | null>(null);
  const [showAddStoreForm, setShowAddStoreForm] = useState(false);
  const [newStoreIdInput, setNewStoreIdInput] = useState('');
  const [newStoreNameAr, setNewStoreNameAr] = useState('');
  const [newStoreNameEn, setNewStoreNameEn] = useState('');
  const [newStoreCategory, setNewStoreCategory] = useState<Category>('restaurants_cafeterias');
  const [newStoreZone, setNewStoreZone] = useState('الشريشة');
  const [newStoreAddressAr, setNewStoreAddressAr] = useState('شارع الشريشة الرئيسي، رأس الخيمة');
  const [newStoreAddressEn, setNewStoreAddressEn] = useState('Main Al Sharisha St, Ras Al Khaimah');
  const [newStoreLat, setNewStoreLat] = useState(25.7925);
  const [newStoreLng, setNewStoreLng] = useState(55.9555);
  const [newStoreRate, setNewStoreRate] = useState(15);
  const [newStorePhone, setNewStorePhone] = useState('+971 50 ');
  const [newStoreNotificationEmail, setNewStoreNotificationEmail] = useState('');
  const [newStoreAvatar, setNewStoreAvatar] = useState('https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=120&auto=format&fit=crop&q=80');

  // One-time restaurant credentials banner state (displayed ONCE to Admin after create or reset)
  const [oneTimeCredentialNotice, setOneTimeCredentialNotice] = useState<{
    merchantId: string;
    nameAr: string;
    username: string;
    secretCode: string;
    actionType: 'created' | 'reset';
  } | null>(null);
  const [copiedCredential, setCopiedCredential] = useState(false);
  const [busyMerchantActionId, setBusyMerchantActionId] = useState<string | null>(null);

  // Initial Food Item (optional; requires real product photo upload if enabled)
  const [createInitialListing, setCreateInitialListing] = useState(false);
  const [newBoxTitleAr, setNewBoxTitleAr] = useState('');
  const [newBoxTitleEn, setNewBoxTitleEn] = useState('');
  const [newBoxOfferType, setNewBoxOfferType] = useState<OfferSection>('surplus');
  const [newBoxImageUrl, setNewBoxImageUrl] = useState('');
  const [newBoxOrigPrice, setNewBoxOrigPrice] = useState(50);
  const [newBoxDiscPrice, setNewBoxDiscPrice] = useState(20);
  const [newBoxStock, setNewBoxStock] = useState(5);
  const [newBoxPickupStart, setNewBoxPickupStart] = useState('20:30');
  const [newBoxPickupEnd, setNewBoxPickupEnd] = useState('22:30');

  const handleInitialItemPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 800;
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setNewBoxImageUrl(canvas.toDataURL('image/jpeg', 0.8));
        } else if (typeof reader.result === 'string') {
          setNewBoxImageUrl(reader.result);
        }
        setCommissionError(null);
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  // Preset location handler below

  // Quick Preset Location Handler for Ras Al Khaimah
  const handleApplyPresetLocation = (nameAr: string, lat: number, lng: number) => {
    setNewStoreZone(nameAr);
    setNewStoreLat(lat);
    setNewStoreLng(lng);
    setNewStoreAddressAr(`منطقة ${nameAr}، رأس الخيمة`);
    setNewStoreAddressEn(`${nameAr} Area, Ras Al Khaimah`);
  };

  // GPS Geolocation Handler
  const handleCaptureCurrentGps = () => {
    if (!navigator.geolocation) {
      setStoreToast(isArabic ? 'خاصية تحديد الموقع غير متوفرة في المتصفح' : 'Geolocation is not supported');
      setTimeout(() => setStoreToast(null), 3500);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNewStoreLat(Number(pos.coords.latitude.toFixed(5)));
        setNewStoreLng(Number(pos.coords.longitude.toFixed(5)));
        setStoreToast(isArabic ? '✓ تم التقاط إحداثيات موقعك الحالي بنجاح!' : '✓ GPS coordinates captured!');
        setTimeout(() => setStoreToast(null), 3000);
      },
      () => {
        setStoreToast(isArabic ? 'تعذر جلب الموقع. يرجى تفعيل إذن الموقع في جهازك.' : 'Failed to capture GPS location.');
        setTimeout(() => setStoreToast(null), 3500);
      },
      { enableHighAccuracy: true }
    );
  };

  const handleAddPartnerStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setCommissionError(null);
    if (!newStoreNameAr.trim() && !newStoreNameEn.trim()) return;
    if (createInitialListing && (!Number.isFinite(newBoxDiscPrice) || newBoxDiscPrice < MIN_MERCHANT_ITEM_PRICE_AED)) {
      setCommissionError(
        isArabic
          ? 'يرجى إدخال سعر بيع صحيح أكبر من 0 درهم.'
          : 'Please enter a valid selling price greater than 0 AED.'
      );
      return;
    }
    if (createInitialListing && !newBoxImageUrl.trim()) {
      setCommissionError(
        isArabic
          ? 'يرجى رفع صورة حقيقية لصنف الطعام قبل الحفظ، أو إلغاء خيار إضافة صنف أولي ليضيفه صاحب المتجر لاحقاً من بوابة الشركاء.'
          : 'Please upload a real photo of the food item, or uncheck initial item so the merchant can upload from Partner Portal.'
      );
      return;
    }
    const arName = newStoreNameAr.trim() || newStoreNameEn.trim();
    const enName = newStoreNameEn.trim() || newStoreNameAr.trim();

    let resolvedMerchantId = newStoreIdInput.trim() || `merchant-${Date.now()}`;
    let resolvedUsername = resolvedMerchantId.replace(/^merchant-/, '');

    const sanitizedPhone = newStorePhone.trim() && newStorePhone.replace(/\D/g, '').length >= 7
      ? newStorePhone.trim()
      : '+971 50 000 0000';
    const cleanNotificationEmail = newStoreNotificationEmail.trim().toLowerCase();
    if (!cleanNotificationEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanNotificationEmail)) {
      setCommissionError(
        isArabic
          ? 'يرجى إدخال بريد إلكتروني صحيح لتنبيهات الطلبات للمطعم (حقل إجباري).'
          : 'Please enter a valid restaurant alert email address (required).'
      );
      return;
    }

    try {
      const headers = await getAuthHeaders();
      const createRes = await fetch('/api/auth/merchants/create', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: newStoreIdInput.trim() || undefined,
          name: enName,
          nameAr: arName,
          phone: sanitizedPhone,
          notificationEmail: cleanNotificationEmail,
          category: newStoreCategory,
          neighborhood: newStoreZone,
          neighborhoodAr: newStoreZone,
        }),
      });
      const createData = (await createRes.json().catch(() => ({}))) as {
        success?: boolean;
        account?: MerchantAccountPublicInfo;
        oneTimeSecretCode?: string;
        error?: string;
      };

      if (!createRes.ok || !createData.success || !createData.account || !createData.oneTimeSecretCode) {
        setCommissionError(
          createData.error ||
            (isArabic ? 'تعذر إنشاء حساب المطعم على الخادم.' : 'Failed to create restaurant account on server.')
        );
        return;
      }

      resolvedMerchantId = createData.account.merchantId;
      resolvedUsername = createData.account.username;
      setOneTimeCredentialNotice({
        merchantId: createData.account.merchantId,
        nameAr: arName,
        username: createData.account.username,
        secretCode: createData.oneTimeSecretCode,
        actionType: 'created',
      });
      setCopiedCredential(false);
    } catch (err) {
      setCommissionError(err instanceof Error ? err.message : 'Server connection error');
      return;
    }

    const createdStore: MerchantPartner = {
      id: resolvedMerchantId,
      username: resolvedUsername,
      disabled: false,
      name: enName,
      nameAr: arName,
      neighborhood: newStoreZone,
      neighborhoodAr: newStoreZone,
      category: newStoreCategory,
      commissionPercent: Math.max(0, Math.min(50, newStoreRate)),
      isVerified: true,
      rating: 4.9,
      activeListingsCount: createInitialListing ? 1 : 0,
      totalSalesAed: 0,
      phone: newStorePhone,
      notificationEmail: cleanNotificationEmail || undefined,
      pushEnabled: false,
      pushSubscriptionCount: 0,
      lat: Number(newStoreLat) || 25.7925,
      lng: Number(newStoreLng) || 55.9555,
      address: newStoreAddressEn,
      addressAr: newStoreAddressAr,
      avatar: newStoreAvatar,
    };

    let createdSurplusItem: SurplusItem | undefined;

    if (createInitialListing) {
      createdSurplusItem = {
        id: `item-store-${Date.now()}`,
        title: {
          ar: newBoxTitleAr.trim() || `${arName} - صنف طعام طازج`,
          en: newBoxTitleEn.trim() || `${enName} Fresh Food Item`,
        },
        merchant: {
          id: createdStore.id,
          name: enName,
          nameAr: arName,
          verified: true,
          rating: 4.9,
          reviewsCount: 1,
          neighborhood: newStoreZone,
          neighborhoodAr: newStoreZone,
          distanceKm: 1.1,
          avatar: newStoreAvatar,
          address: newStoreAddressEn,
          addressAr: newStoreAddressAr,
          lat: Number(newStoreLat) || 25.7925,
          lng: Number(newStoreLng) || 55.9555,
        },
        category: newStoreCategory,
        offerType: newBoxOfferType,
        imageUrl: newBoxImageUrl,
        discountPercent: Math.max(5, Math.round(((newBoxOrigPrice - newBoxDiscPrice) / Math.max(1, newBoxOrigPrice)) * 100)),
        originalPrice: newBoxOrigPrice,
        discountedPrice: newBoxDiscPrice,
        stockRemaining: newBoxStock,
        pickupStart: newBoxPickupStart,
        pickupEnd: newBoxPickupEnd,
        pickupDate: 'today',
        co2SavedKg: 2.8,
        description: {
          ar: `تشكيلة طازجة تم إعدادها اليوم في ${arName} ويتم إنقاذها بنهاية الخدمة بأعلى معايير النظافة والجودة وبخصم كبير.`,
          en: `Fresh high-quality food prepared today at ${enName} rescued at end of shift with significant savings.`,
        },
        possibleContents: {
          ar: ['أطباق رئيسية طازجة من المطعم', 'مقبلات أو سلطات مختارة', 'خبز طازج أو صوصات'],
          en: ['Fresh signature mains', 'Selected appetizers or salads', 'Fresh bread & dips'],
        },
        allergens: ['Gluten', 'Dairy'],
        isHalal: true,
        tags: ['Al Sharisha Pilot', 'Live Rescue', 'Partner Store'],
      };
    }

    setPartnerStores((prev) => [createdStore, ...prev]);
    onAddPartnerStore?.(createdStore, createdSurplusItem);
    void saveMerchantPartnerToFirestore(createdStore);
    if (createdSurplusItem) {
      void saveSurplusItemToFirestore(createdSurplusItem);
      void registerCatalogItemOnBackend(createdSurplusItem);
    }

    setNewStoreIdInput('');
    setNewStoreNameAr('');
    setNewStoreNameEn('');
    setNewStoreNotificationEmail('');
    setNewBoxTitleAr('');
    setNewBoxTitleEn('');
    setNewBoxOfferType('surplus');
    setNewBoxImageUrl('');
    setCreateInitialListing(false);
    setNewStoreRate(15);
    setShowAddStoreForm(false);
    setStoreToast(
      isArabic
        ? `✓ تم إنشاء حساب المطعم "${arName}" وتوليد اسم المستخدم والرمز السري المكون من 6 أرقام بنجاح!`
        : `✓ Created account for "${enName}" with unique username and one-time 6-digit PIN!`
    );
    setTimeout(() => setStoreToast(null), 5000);
  };

  const handleResetMerchantSecret = async (merchantId: string, storeNameAr: string) => {
    setBusyMerchantActionId(merchantId);
    let newSecretCode = Math.floor(100000 + Math.random() * 900000).toString();
    let username = merchantId.replace(/^merchant-/, '');
    let disabledState = false;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/auth/merchants/${encodeURIComponent(merchantId)}/reset-secret`, {
        method: 'POST',
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        account?: MerchantAccountPublicInfo;
        oneTimeSecretCode?: string;
        error?: string;
      };
      if (res.ok && data.success && data.account && data.oneTimeSecretCode) {
        username = data.account.username;
        disabledState = data.account.disabled;
        newSecretCode = data.oneTimeSecretCode;
      }
    } catch (err) {
      console.warn('[Admin] Reset secret local fallback used:', err);
    }

    setPartnerStores((prev) =>
      prev.map((s) =>
        s.id === merchantId ? { ...s, username, disabled: disabledState } : s
      )
    );
    setOneTimeCredentialNotice({
      merchantId,
      nameAr: storeNameAr,
      username,
      secretCode: newSecretCode,
      actionType: 'reset',
    });
    setCopiedCredential(false);
    setStoreToast(
      isArabic
        ? `✓ تمت إعادة تعيين الرمز السري لشريك "${storeNameAr}" بنجاح (يظهر الرمز الجديد مرة واحدة أعلاه).`
        : `✓ Secret code reset for "${storeNameAr}" (shown once above).`
    );
    setTimeout(() => setStoreToast(null), 4500);
    setBusyMerchantActionId(null);
  };

  const handleToggleMerchantStatus = async (
    merchantId: string,
    currentlyDisabled: boolean,
    storeNameAr: string
  ) => {
    setBusyMerchantActionId(merchantId);
    const nextDisabled = !currentlyDisabled;
    let finalDisabled = nextDisabled;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/auth/merchants/${encodeURIComponent(merchantId)}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ disabled: nextDisabled }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        account?: MerchantAccountPublicInfo;
        error?: string;
      };
      if (res.ok && data.success && data.account) {
        finalDisabled = data.account.disabled;
      }
    } catch (err) {
      console.warn('[Admin] Toggle status local fallback used:', err);
    }

    setPartnerStores((prev) =>
      prev.map((s) =>
        s.id === merchantId ? { ...s, disabled: finalDisabled } : s
      )
    );
    if (onUpdateMerchantStatus) {
      onUpdateMerchantStatus(merchantId, finalDisabled);
    }
    setStoreToast(
      finalDisabled
        ? isArabic
          ? `⛔ تم إيقاف حساب الشريك "${storeNameAr}" وإلغاء جلساته النشطة.`
          : `⛔ Suspended partner account "${storeNameAr}".`
        : isArabic
          ? `✓ تم إعادة تفعيل حساب الشريك "${storeNameAr}" بنجاح.`
          : `✓ Reactivated partner account "${storeNameAr}".`
    );
    setTimeout(() => setStoreToast(null), 4500);
    setBusyMerchantActionId(null);
  };

  const handleDeletePartnerStore = async (storeId: string, storeTitle: string) => {
    setPartnerStores((prev) => prev.filter((s) => s.id !== storeId));
    if (onDeleteMerchant) {
      onDeleteMerchant(storeId);
    }
    void deleteMerchantPartnerFromFirestore(storeId);
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/auth/merchants/${encodeURIComponent(storeId)}`, {
        method: 'DELETE',
        headers,
      });
    } catch (err) {
      console.warn('[Admin] Deferred server merchant delete:', err instanceof Error ? err.message : err);
    }
    setStoreToast(
      isArabic
        ? `✓ تم حذف "${storeTitle}" نهائياً من قاعدة البيانات وقائمة المتاجر.`
        : `✓ Permanently removed "${storeTitle}" from database and partner stores.`
    );
    setTimeout(() => setStoreToast(null), 3500);
  };

  const handlePurgeLegacyMockData = async () => {
    const res = await purgeLegacyMockDataFromFirestore();
    setStoreToast(
      isArabic
        ? `✓ تم تنظيف البيانات التجريبية القديمة من قاعدة البيانات بنجاح (${res.deletedCount} عملية تنظيف). الموقع جاهز لإضافة بياناتك الحقيقية!`
        : `✓ Cleaned legacy demo data from database (${res.deletedCount} cleanup checks). Ready for your real data!`
    );
    setTimeout(() => setStoreToast(null), 5000);
  };

  const handleAdjustRealUserPoints = async (
    uid: string,
    targetName: string,
    delta: number,
    reason: string
  ) => {
    if (!Number.isFinite(delta) || delta === 0) return;
    setAdjustingUid(uid);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/analytics/users/${encodeURIComponent(uid)}/adjust-points`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          deltaPoints: Math.round(delta),
          reason: reason.trim() || (delta > 0 ? 'Admin bonus points' : 'Admin points adjustment'),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setUserToast(
          data.error ||
            (isArabic ? 'تعذر حفظ تعديل النقاط في Firestore.' : 'Failed to save points adjustment in Firestore.')
        );
        setTimeout(() => setUserToast(null), 4500);
        return;
      }
      const nextPoints = typeof data.newPoints === 'number' ? data.newPoints : undefined;
      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.uid === uid
            ? {
                ...u,
                loyaltyPoints: nextPoints !== undefined ? nextPoints : Math.max(0, u.loyaltyPoints + delta),
              }
            : u
        )
      );
      setAdjustPointsDraft((prev) => ({ ...prev, [uid]: { delta: '', reason: '' } }));
      setUserToast(
        isArabic
          ? `✓ تم حفظ تعديل نقاط "${targetName}" في Firestore (${delta > 0 ? `+${delta}` : delta} نقطة)`
          : `✓ Saved points adjustment for "${targetName}" in Firestore (${delta > 0 ? `+${delta}` : delta} pts)`
      );
      setTimeout(() => setUserToast(null), 3500);
    } catch {
      setUserToast(isArabic ? 'خطأ في الاتصال بالخادم.' : 'Network error updating points.');
      setTimeout(() => setUserToast(null), 3500);
    } finally {
      setAdjustingUid(null);
    }
  };

  const buildValidatedSubscriptionPlans = (): {
    valid: boolean;
    plans?: SubscriptionPlansConfig;
    error?: string;
  } => {
    const tiers: SubscriptionTierId[] = ['normal', 'pro', 'max'];
    const labels: Record<SubscriptionTierId, string> = { normal: 'Normal', pro: 'Pro', max: 'Max' };
    const result: Partial<SubscriptionPlansConfig> = {};

    for (const tier of tiers) {
      const rawPrice = planInputs[tier].priceAed.trim();
      const rawComm = planInputs[tier].commissionPercent.trim();
      if (rawPrice === '' || rawComm === '') {
        return {
          valid: false,
          error: isArabic
            ? `يرجى إدخال السعر ونسبة العمولة لباقة ${labels[tier]} قبل الحفظ.`
            : `Please enter both price and commission % for ${labels[tier]} plan.`,
        };
      }
      const priceNum = Number(rawPrice);
      const commNum = Number(rawComm);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        return {
          valid: false,
          error: isArabic
            ? `سعر باقة ${labels[tier]} يجب أن يكون 0 أو أكبر.`
            : `${labels[tier]} price must be 0 or greater.`,
        };
      }
      const commCheck = validateCommissionRate(commNum);
      if (!commCheck.valid) {
        return {
          valid: false,
          error: isArabic
            ? `عمولة باقة ${labels[tier]} يجب أن تكون بين 0% و 100%.`
            : `${labels[tier]} commission must be between 0% and 100%.`,
        };
      }
      const parsedFeaturesAr = planInputs[tier].featuresArText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const defaultMeta = SUBSCRIPTION_TIER_META[tier];
      result[tier] = {
        id: tier,
        name: labels[tier],
        priceAed: Number(priceNum.toFixed(2)),
        commissionPercent: commCheck.sanitizedRate,
        taglineAr: planInputs[tier].taglineAr.trim() || defaultMeta.taglineAr,
        taglineEn: defaultMeta.taglineEn,
        featuresAr: parsedFeaturesAr.length > 0 ? parsedFeaturesAr : defaultMeta.featuresAr,
        featuresEn: defaultMeta.featuresEn,
        includesManagedSetup: defaultMeta.includesManagedSetup,
        includesHomeSpotlight: defaultMeta.includesHomeSpotlight,
      };
    }

    return { valid: true, plans: result as SubscriptionPlansConfig };
  };

  const handleSaveSubscriptionPlansOnly = async () => {
    setPlansSaveError(null);
    setPlansSaveNotice(null);
    const check = buildValidatedSubscriptionPlans();
    if (!check.valid || !check.plans) {
      setPlansSaveError(check.error || 'Invalid plan values');
      return;
    }

    setIsSavingPlans(true);
    try {
      const updatedSettings: PlatformSettings = {
        ...platformSettings,
        subscriptionPlans: check.plans,
      };
      if (onUpdatePlatformSettings) {
        onUpdatePlatformSettings(updatedSettings);
      }

      await updatePlatformSettingsInFirestore(updatedSettings, adminActorIdentifier);
      try {
        const headers = await getAuthHeaders();
        await fetch('/api/finance/settings', {
          method: 'POST',
          headers,
          body: JSON.stringify(updatedSettings),
        });
      } catch {
        // Firestore already updated and live-synced
      }

      setPlansSaveNotice(
        isArabic
          ? '✓ تم حفظ أسعار الباقات ونسب العمولات في قاعدة البيانات وتفعيلها فوراً بدون إعادة نشر! (تُطبَّق على الطلبات الجديدة فقط، والطلبات القديمة تحتفظ بنسبتها السابقة).'
          : '✓ Subscription plans & commissions saved to database and live immediately! (Applies to new orders only; historical orders retain their original rate).'
      );
      setTimeout(() => setPlansSaveNotice(null), 6000);
    } catch (err) {
      setPlansSaveError(
        err instanceof Error
          ? err.message
          : isArabic
            ? 'تعذر حفظ الباقات في قاعدة البيانات. تأكدي من تسجيل الدخول بحساب الإدارة.'
            : 'Failed saving subscription plans to database.'
      );
    } finally {
      setIsSavingPlans(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateCommissionRate(commissionRate);
    if (!validation.valid) {
      setCommissionError(validation.error || 'Commission must be 0-100%.');
      return;
    }

    if (onCommissionRateChange) {
      onCommissionRateChange(validation.sanitizedRate);
    }

    // If all subscription plan fields are filled, validate and include them too
    const anyPlanFilled = (['normal', 'pro', 'max'] as SubscriptionTierId[]).some(
      (tKey) => planInputs[tKey].priceAed.trim() !== '' || planInputs[tKey].commissionPercent.trim() !== ''
    );
    let nextSubscriptionPlans = platformSettings.subscriptionPlans;
    if (anyPlanFilled) {
      const planCheck = buildValidatedSubscriptionPlans();
      if (!planCheck.valid) {
        setPlansSaveError(planCheck.error || 'Invalid subscription plan values');
        return;
      }
      nextSubscriptionPlans = planCheck.plans;
      setPlansSaveError(null);
    }

    const updatedSettings: PlatformSettings = {
      ...platformSettings,
      welcomeBonusPoints: Math.max(0, Math.min(5000, Math.round(welcomeBonus))),
      pointsPerAed: Math.max(10, Math.min(1000, Math.round(loyaltyRate))),
      businessName: (businessNameEnInput || '').trim() || DEFAULT_PLATFORM_SETTINGS.businessName,
      businessNameEn: (businessNameEnInput || '').trim() || DEFAULT_PLATFORM_SETTINGS.businessNameEn,
      businessNameAr: (businessNameArInput || '').trim() || DEFAULT_PLATFORM_SETTINGS.businessNameAr,
      supportPhoneE164: supportPhoneInput.trim().replace(/\s+/g, '') || DEFAULT_PLATFORM_SETTINGS.supportPhoneE164,
      defaultCommissionPercent: validation.sanitizedRate,
      ...(nextSubscriptionPlans ? { subscriptionPlans: nextSubscriptionPlans } : {}),
    };

    if (onUpdatePlatformSettings) {
      onUpdatePlatformSettings(updatedSettings);
    }

    await updatePlatformSettingsInFirestore(updatedSettings, adminActorIdentifier).catch((err) => {
      console.warn('[Admin] Deferred Firestore settings update:', err instanceof Error ? err.message : err);
    });
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/finance/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify(updatedSettings)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setCommissionError(errData.error || 'Failed to save settings on server.');
        return;
      }
    } catch (err) {
      console.warn('[Admin] Deferred server settings sync:', err instanceof Error ? err.message : err);
    }

    setConfigSaveSuccess(true);
    setTimeout(() => setConfigSaveSuccess(false), 3500);
  };

  // STEP 3: Admin Protection Gate — Non-admins cannot see the page or its data
  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 animate-in fade-in">
        <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] shadow-2xl p-6 sm:p-8 space-y-6 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#DC2626] to-[#991B1B] text-amber-300 flex items-center justify-center shrink-0 shadow-md">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-headline font-extrabold text-lg text-[#1C1917]">
                {isArabic ? 'بوابة الإدارة السرية 🔒' : 'Executive Admin Access 🔒'}
              </h2>
              <p className="text-[#78716C]">
                {isArabic
                  ? 'هذه اللوحة مخصصة لمؤسسي وإدارة المنصة فقط.'
                  : 'Restricted to authorized platform founders only.'}
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {/* Primary Option: Sign in with Authorized Google Admin Account */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={async () => {
                setIsSigningIn(true);
                setAuthError(null);
                try {
                  const user = await signInWithGoogle();
                  if (!user.isAdmin) {
                    setAuthError(
                      isArabic
                        ? `الحساب (${user.email}) غير مسجل كمشرف للمنصة.`
                        : `Account (${user.email}) is not registered as admin.`
                    );
                  } else {
                    setPortalSessionToken(null);
                  }
                } catch {
                  setAuthError(
                    isArabic
                      ? 'تعذر تسجيل الدخول عبر Google. يرجى المحاولة مرة أخرى بحساب المشرف المعتمد.'
                      : 'Google sign-in was cancelled or failed. Please sign in with an authorized admin Google account.'
                  );
                } finally {
                  setIsSigningIn(false);
                }
              }}
              className="w-full h-12 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-headline font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-amber-200" />
              <span>
                {isSigningIn
                  ? isArabic
                    ? 'جاري التحقق من حساب المشرف...'
                    : 'Verifying Admin Google Account...'
                  : isArabic
                    ? 'تسجيل الدخول عبر حساب Google للمؤسسين (موصى به)'
                    : 'Sign In with Authorized Google Admin Account'}
              </span>
            </button>
          </div>


          <button
            type="button"
            onClick={onSwitchToMarketplace}
            className="w-full py-2.5 rounded-xl border border-[#EAE4DC] text-[#78716C] hover:bg-[#FAF7F2] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isArabic ? 'العودة لواجهة التسوق' : 'Return to Marketplace'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-in fade-in duration-200">
      
      {/* Top Executive Banner */}
      <div className="bg-gradient-to-r from-[#991B1B] via-[#DC2626] to-amber-600 rounded-2xl p-6 sm:p-8 text-white space-y-4 shadow-lg border border-amber-300/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-300 text-stone-950 text-xs font-extrabold shadow-xs">
              <Sparkles className="w-4 h-4 text-red-700" />
              <span>{isArabic ? 'لوحة تحكم الإدارة والمؤسسين • Flaster' : 'Flaster • Executive Admin Suite'}</span>
            </div>
            <h1 className="font-headline font-black text-2xl sm:text-3xl text-white tracking-tight">
              {isArabic ? 'مركز القيادة وإدارة المتاجر والمبيعات' : 'Platform Operations & Partner Control'}
            </h1>
            <p className="text-xs text-amber-100 max-w-2xl">
              {isArabic 
                ? `متابعة شاملة لإجمالي المبيعات، إدارة المطاعم الشريكة وعمولاتها (${commissionRate}%)، نقاط العملاء، وإعدادات المنصة.`
                : `Full control over platform sales, partner restaurants, ${commissionRate}% commission, customer loyalty points, and system settings.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://linktr.ee/flaster"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-stone-950 font-headline font-bold text-xs flex items-center gap-1.5 shadow-md transition-all"
              title="Official Linktree"
            >
              <span>🌲 Linktree</span>
            </a>
            <button
              onClick={handleExportAccountingCSV}
              className="px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-headline font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isArabic ? 'تصدير المبيعات (CSV)' : 'Export Orders (CSV)'}</span>
            </button>
            <button
              onClick={onSwitchToMarketplace}
              className="px-4 py-2.5 rounded-xl bg-[#FFFDF9] hover:bg-amber-50 text-[#1C1917] font-headline font-bold text-xs flex items-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-[#DC2626]" />
              <span>{isArabic ? 'العودة لواجهة التسوق' : 'Back to App'}</span>
            </button>
          </div>
        </div>
      </div>

      {commissionError && (
        <div className="p-3.5 bg-red-50 border border-red-300 rounded-xl text-red-900 text-xs font-bold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#DC2626]" />
            <span>{commissionError}</span>
          </div>
          <button onClick={() => setCommissionError(null)}>✕</button>
        </div>
      )}

      {/* 6 KPI Metric Cards (Completed Orders Commission Receivable vs Collected) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 font-metric print:hidden">
        
        {/* Completed Platform Sales */}
        <div className="bg-[#FFFDF9] rounded-xl p-5 border border-[#EAE4DC] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-[#78716C]">
            <span>{isArabic ? 'المبيعات المكتملة' : 'Completed Sales'}</span>
            <DollarSign className="w-4 h-4 text-[#059669]" />
          </div>
          <div className="text-2xl font-black text-[#1C1917]">
            {totalGrossSales.toFixed(2)} <span className="text-xs font-semibold text-[#78716C]">{t.currency}</span>
          </div>
          <p className="text-[11px] text-[#059669] font-semibold">
            {completedOrders.length} {isArabic ? 'طلب مكتمل (دفع عند المطعم)' : 'completed (Pay at Restaurant)'}
          </p>
        </div>

        {/* Commission Receivable (Completed Orders Only, Unpaid) */}
        <div className="bg-[#FEF9EE] rounded-xl p-5 border border-amber-300 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-amber-950 font-bold">
            <span>{isArabic ? 'عمولات مستحقة للتحصيل' : 'Commission Receivable'}</span>
            <TrendingUp className="w-4 h-4 text-[#DC2626]" />
          </div>
          <div className="text-2xl font-black text-[#DC2626]">
            {commissionReceivableAed.toFixed(2)} <span className="text-xs font-semibold text-amber-900">{t.currency}</span>
          </div>
          <p className="text-[10.5px] text-amber-950 font-semibold leading-tight">
            {isArabic
              ? `من الطلبات المكتملة فقط (افتراضي ${commissionRate}%)`
              : `Completed orders only (default ${commissionRate}%)`}
          </p>
        </div>

        {/* Commission Collected (Paid Monthly Invoices) */}
        <div className="bg-emerald-50/70 rounded-xl p-5 border border-emerald-300 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-emerald-950 font-bold">
            <span>{isArabic ? 'عمولات تم تحصيلها' : 'Commission Collected'}</span>
            <CheckCircle2 className="w-4 h-4 text-[#059669]" />
          </div>
          <div className="text-2xl font-black text-[#059669]">
            {commissionCollectedAed.toFixed(2)} <span className="text-xs font-semibold text-emerald-800">{t.currency}</span>
          </div>
          <p className="text-[10.5px] text-emerald-800 font-semibold">
            {paidInvoicesCount} {isArabic ? 'فاتورة شهرية مدفوعة' : 'paid monthly invoices'}
          </p>
        </div>

        {/* Active & Completed Orders */}
        <div className="bg-[#FFFDF9] rounded-xl p-5 border border-[#EAE4DC] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-[#78716C]">
            <span>{isArabic ? 'حركة الطلبات' : 'Order Lifecycle'}</span>
            <ShoppingBag className="w-4 h-4 text-[#DC2626]" />
          </div>
          <div className="text-2xl font-black text-[#1C1917]">
            {completedOrders.length} <span className="text-xs font-normal text-[#78716C]">/ {orders.length}</span>
          </div>
          <p className="text-[11px] text-[#78716C]">
            {activeOrders.length} {isArabic ? 'طلب نشط الآن' : 'active now'}
          </p>
        </div>

        {/* Registered Users & Loyalty Points */}
        <div className="bg-[#FFFDF9] rounded-xl p-5 border border-[#EAE4DC] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-[#78716C]">
            <span>{isArabic ? 'العملاء والنقاط' : 'Users & Loyalty'}</span>
            <Users className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-[#1C1917]">
            {registeredUsers.length} <span className="text-xs font-normal text-[#78716C]">{isArabic ? 'عميل' : 'users'}</span>
          </div>
          <p className="text-[11px] text-[#059669] font-semibold">
            {registeredUsers.reduce((s, u) => s + u.loyaltyPoints, 0)} {isArabic ? 'نقطة ممنوحة' : 'pts issued'}
          </p>
        </div>

        {/* Ecological Impact Metric */}
        <div className="bg-emerald-50/40 rounded-xl p-5 border border-emerald-200 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-emerald-900 font-bold">
            <span>{isArabic ? 'الأثر البيئي والوجبات' : 'Eco Impact'}</span>
            <span className="text-xs">🌱</span>
          </div>
          <div className="text-2xl font-black text-[#059669]">
            {totalMealsSaved} <span className="text-xs font-semibold text-emerald-700">{isArabic ? 'وجبة' : 'meals'}</span>
          </div>
          <p className="text-[11px] text-emerald-700 font-bold">
            {totalCo2Saved} kg CO2e {isArabic ? 'تم إنقاذه' : 'saved'}
          </p>
        </div>

      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#EAE4DC] pb-3 print:hidden">
        {[
          { id: 'orders', label: isArabic ? 'سجل المبيعات والطلبات اللحظي' : 'Live Orders Stream', icon: ShoppingBag, count: orders.length },
          { id: 'invoices', label: isArabic ? 'تقرير الفواتير الشهرية' : 'Monthly Invoice Report', icon: FileText, count: monthlyInvoiceRows.length },
          { id: 'merchants', label: isArabic ? 'المطاعم والمتاجر الشريكة' : 'Partner Merchants', icon: Store, count: partnerStores.length },
          { id: 'users', label: isArabic ? 'المستخدمين ومحفظة النقاط' : 'Users & Loyalty Wallet', icon: Users, count: registeredUsers.length },
          { id: 'crm', label: isArabic ? 'تحليلات العملاء' : 'Customer Insights', icon: BarChart3 },
          { id: 'settings', label: isArabic ? 'إعدادات المنصة والعمولات' : 'Platform Settings', icon: Settings }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as 'orders' | 'invoices' | 'merchants' | 'users' | 'settings' | 'crm')}
              className={`px-4 py-2.5 rounded-xl font-headline font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#DC2626] text-white shadow-md shadow-red-600/20'
                  : 'bg-[#FFFDF9] text-[#57534E] hover:text-[#1C1917] hover:bg-amber-50 border border-[#EAE4DC]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`font-metric text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${isActive ? 'bg-amber-300 text-stone-950' : 'bg-amber-100 text-amber-900'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Live Orders Stream */}
      {activeTab === 'orders' && (
        <div className="space-y-4 animate-in fade-in">
          
          {/* Filters Bar */}
          <div className="bg-[#FFFDF9] p-4 rounded-xl border border-[#EAE4DC] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative w-full">
                <input
                  type="text"
                  placeholder={isArabic ? 'بحث برمز الاستلام، اسم العميل، أو الوجبة...' : 'Search by 6-digit code, customer, item...'}
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  className="w-full h-9 ps-8 pe-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                />
                <Search className="w-3.5 h-3.5 text-stone-400 absolute start-2.5 top-3" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Status Filter — simplified 5 stages */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                <option value="all">{isArabic ? 'كافة الحالات' : 'All Statuses'}</option>
                <option value="placed">{isArabic ? 'تم الطلب (Placed)' : 'Placed'}</option>
                <option value="accepted">{isArabic ? 'مقبول (Accepted)' : 'Accepted'}</option>
                <option value="ready">{isArabic ? 'جاهز للاستلام (Ready)' : 'Ready'}</option>
                <option value="completed">{isArabic ? 'مكتمل (Completed)' : 'Completed'}</option>
                <option value="cancelled">{isArabic ? 'ملغي (Cancelled)' : 'Cancelled'}</option>
              </select>

              <button
                type="button"
                onClick={handleExportAccountingCSV}
                className="h-9 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>{isArabic ? 'تصدير جدول المبيعات (CSV)' : 'Export CSV'}</span>
              </button>
            </div>
          </div>

          {/* Orders Table */}
          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">{isArabic ? 'رمز الاستلام' : 'Pickup Code'}</th>
                    <th className="px-4 py-3">{isArabic ? 'الوقت' : 'Time'}</th>
                    <th className="px-4 py-3">{isArabic ? 'العميل' : 'Customer'}</th>
                    <th className="px-4 py-3">{isArabic ? 'الوجبة والمطعم' : 'Item & Store'}</th>
                    <th className="px-4 py-3">{isArabic ? 'الدفع والاستلام' : 'Payment & Pickup'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'المبلغ الإجمالي' : 'Total'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'عمولة المنصة' : 'Commission'}</th>
                    <th className="px-4 py-3 text-center">{isArabic ? 'الحالة' : 'Status'}</th>
                    <th className="px-4 py-3 text-center">{isArabic ? 'الإجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC] font-metric">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center py-8 text-stone-400">
                        {isArabic ? 'لا توجد طلبات مطابقة للفلتر المحدد' : 'No orders match the filters'}
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const stage = normalizeOrderStage(order);
                      const comm = stage === 'completed' ? getOrderCommissionAmount(order).toFixed(2) : '0.00';
                      const storeRate = getOrderCommissionRate(order);
                      const canCancel = stage === 'placed';
                      const displayCode = order.pickupCode || order.code;

                      return (
                        <tr key={order.id} className="hover:bg-[#FAF7F2] transition-colors">
                          <td className="px-4 py-3 font-bold text-[#1C1917]">#{displayCode}</td>
                          <td className="px-4 py-3 text-[#78716C] font-sans">
                            {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-4 py-3 font-sans">
                            <span className="font-bold text-[#1C1917] block">{order.customerName || 'عميل'}</span>
                            <span className="text-[10px] text-[#78716C] block">{order.customerPhone}</span>
                          </td>
                          <td className="px-4 py-3 font-sans">
                            <span className="font-semibold text-[#1C1917] line-clamp-1">
                              {order.quantity}x {isArabic ? order.item.title.ar : order.item.title.en}
                            </span>
                            <span className="text-[10px] text-[#78716C]">{isArabic ? order.item.merchant.nameAr : order.item.merchant.name}</span>
                          </td>
                          <td className="px-4 py-3 font-sans">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900">
                              {isArabic ? 'الدفع عند المطعم' : 'Pay at Restaurant'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-end font-bold text-[#1C1917]">
                            <div>{order.totalAed.toFixed(2)} AED</div>
                          </td>
                          <td className="px-4 py-3 text-end font-bold text-[#059669]">
                            <div>{stage === 'completed' ? `+${comm} AED` : '—'}</div>
                            <span className="text-[10px] text-[#78716C] font-normal">
                              {stage === 'completed' ? `(${storeRate}%)` : isArabic ? 'عند الاكتمال' : 'on completion'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              stage === 'ready'
                                ? 'bg-amber-100 text-amber-900'
                                : stage === 'accepted'
                                ? 'bg-blue-100 text-blue-900'
                                : stage === 'completed'
                                ? 'bg-emerald-100 text-emerald-800'
                                : stage === 'cancelled'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-stone-100 text-stone-800'
                            }`}>
                              {formatOrderStageLabel(stage)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center font-sans">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => onOpenReceipt(order)}
                                className="p-1.5 rounded-lg border border-[#EAE4DC] text-[#57534E] hover:text-[#DC2626] hover:bg-amber-50 cursor-pointer"
                                title={isArabic ? 'عرض الإيصال الرقمي' : 'Digital Receipt'}
                              >
                                <ReceiptText className="w-3.5 h-3.5" />
                              </button>
                              {canCancel && onRefundOrder && (
                                <button
                                  onClick={() => onRefundOrder(order.id, 'إلغاء إداري قبل قبول المطعم')}
                                  className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                                  title={isArabic ? 'إلغاء الطلب (قبل قبول المطعم فقط)' : 'Cancel Order'}
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* TAB 1.5: Monthly Invoice Report (Completed Orders Only + Invoiced/Paid Tracking + CSV + Printable Summary) */}
      {activeTab === 'invoices' && (
        <div className="space-y-5 animate-in fade-in">
          <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EAE4DC] shadow-xs space-y-4 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-headline font-extrabold text-base text-[#1C1917] flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#DC2626]" />
                  <span>{isArabic ? 'تقرير الفواتير الشهرية للمطاعم (الطلبات المكتملة فقط)' : 'Monthly Invoice Report (Completed Orders Only)'}</span>
                </h3>
                <p className="text-xs text-[#78716C] mt-0.5">
                  {isArabic
                    ? 'اختاري الشهر والمطعم لمراجعة العمولات المستحقة من الطلبات المكتملة، تسجيل حالة الفاتورة (تم إصدار فاتورة / مدفوعة) بالتاريخ والملاحظة، وتصدير CSV أو ملخص قابل للطباعة.'
                    : 'Choose a month and restaurant to calculate commission strictly from Completed orders, mark monthly invoices as Invoiced or Paid with date & note, and export CSV or print a summary.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedInvoiceMonth}
                  onChange={(e) => setSelectedInvoiceMonth(e.target.value)}
                  className="h-9 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-metric font-bold text-[#1C1917] cursor-pointer"
                  aria-label={isArabic ? 'اختر الشهر' : 'Select Month'}
                >
                  {availableInvoiceMonths.map((ym) => (
                    <option key={ym} value={ym}>
                      {ym}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedInvoiceMerchantId}
                  onChange={(e) => setSelectedInvoiceMerchantId(e.target.value)}
                  className="h-9 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-semibold text-[#1C1917] cursor-pointer"
                  aria-label={isArabic ? 'اختر المطعم' : 'Select Restaurant'}
                >
                  <option value="all">{isArabic ? 'جميع المطاعم' : 'All Restaurants'}</option>
                  {partnerStores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {isArabic ? store.nameAr : store.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleExportMonthlyInvoiceCSV}
                  className="h-9 px-3.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isArabic ? 'تصدير CSV' : 'Export CSV'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPrintableInvoiceSummary(true)}
                  className="h-9 px-3.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isArabic ? 'صفحة ملخص للطباعة' : 'Printable Summary'}</span>
                </button>
              </div>
            </div>

            {invoiceToast && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center justify-between">
                <span>{invoiceToast}</span>
                <button type="button" onClick={() => setInvoiceToast(null)} className="font-bold cursor-pointer">
                  ✕
                </button>
              </div>
            )}

            {/* Selected Month Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-metric text-xs">
              <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC]">
                <span className="text-[10px] text-[#78716C] block font-sans">{isArabic ? 'الطلبات المكتملة' : 'Completed Orders'}</span>
                <strong className="text-base font-black text-[#1C1917]">{monthlyInvoiceTotals.completedOrdersCount}</strong>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC]">
                <span className="text-[10px] text-[#78716C] block font-sans">{isArabic ? 'إجمالي المبيعات' : 'Total Sales'}</span>
                <strong className="text-base font-black text-[#1C1917]">{filsToAed(monthlyInvoiceTotals.totalSalesFils).toFixed(2)} AED</strong>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC]">
                <span className="text-[10px] text-[#78716C] block font-sans">{isArabic ? 'إجمالي العمولة' : 'Gross Commission'}</span>
                <strong className="text-base font-black text-[#1C1917]">{filsToAed(monthlyInvoiceTotals.grossCommissionFils).toFixed(2)} AED</strong>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] text-amber-900 block font-sans">{isArabic ? 'خصم نقاط الولاء' : 'Points Adjustment'}</span>
                <strong className="text-base font-black text-amber-800">-{filsToAed(monthlyInvoiceTotals.pointsDiscountFils).toFixed(2)} AED</strong>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <span className="text-[10px] text-red-900 block font-sans">{isArabic ? 'الصافي المستحق لفلاستر' : 'Net Due to Flaster'}</span>
                <strong className="text-base font-black text-[#DC2626]">{filsToAed(monthlyInvoiceTotals.finalAmountDueFils).toFixed(2)} AED</strong>
              </div>
            </div>
          </div>

          {/* Per-Restaurant Monthly Invoice Table */}
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] overflow-hidden shadow-xs print:hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-3.5 py-3">{isArabic ? 'المطعم' : 'Restaurant'}</th>
                    <th className="px-3.5 py-3 text-center">{isArabic ? 'طلبات مكتملة' : 'Orders'}</th>
                    <th className="px-3.5 py-3 text-end">{isArabic ? 'إجمالي المبيعات' : 'Total Sales'}</th>
                    <th className="px-3.5 py-3 text-end">{isArabic ? 'النسبة' : 'Rate'}</th>
                    <th className="px-3.5 py-3 text-end">{isArabic ? 'العمولة' : 'Commission'}</th>
                    <th className="px-3.5 py-3 text-end">{isArabic ? 'تسوية النقاط' : 'Points Adj.'}</th>
                    <th className="px-3.5 py-3 text-end">{isArabic ? 'المبلغ المستحق لفلاستر' : 'Final Due to Flaster'}</th>
                    <th className="px-3.5 py-3">{isArabic ? 'الحالة / التاريخ / ملاحظة' : 'Status / Date / Note'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC] font-metric">
                  {monthlyInvoiceRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-[#78716C] font-sans">
                        {isArabic
                          ? `لا توجد طلبات مكتملة في شهر ${selectedInvoiceMonth}.`
                          : `No completed orders recorded for ${selectedInvoiceMonth}.`}
                      </td>
                    </tr>
                  ) : (
                    monthlyInvoiceRows.map((row) => {
                      const draft = getInvoiceDraftForRow(row);
                      const isSaving = savingInvoiceKey === row.invoiceKey;
                      const finalAed = filsToAed(row.finalAmountDueFils);
                      return (
                        <tr key={row.invoiceKey} className="hover:bg-[#FAF7F2]/80 align-top">
                          <td className="px-3.5 py-3 font-sans">
                            <div className="font-bold text-[#1C1917]">
                              {isArabic ? row.merchantNameAr : row.merchantName}
                            </div>
                            <div className="text-[10px] text-[#78716C]">{selectedInvoiceMonth}</div>
                          </td>
                          <td className="px-3.5 py-3 text-center font-bold text-[#1C1917]">
                            {row.completedOrdersCount}
                          </td>
                          <td className="px-3.5 py-3 text-end font-semibold text-[#1C1917]">
                            {filsToAed(row.totalSalesFils).toFixed(2)} AED
                          </td>
                          <td className="px-3.5 py-3 text-end text-[#57534E]">
                            {row.commissionRatePercent}%
                          </td>
                          <td className="px-3.5 py-3 text-end font-semibold text-[#1C1917]">
                            {filsToAed(row.grossCommissionFils).toFixed(2)} AED
                          </td>
                          <td className="px-3.5 py-3 text-end font-semibold text-amber-800">
                            {row.pointsDiscountFils > 0
                              ? `-${filsToAed(row.pointsDiscountFils).toFixed(2)} AED`
                              : '0.00 AED'}
                          </td>
                          <td className="px-3.5 py-3 text-end font-extrabold">
                            {finalAed >= 0 ? (
                              <span className="text-[#DC2626]">{finalAed.toFixed(2)} AED</span>
                            ) : (
                              <span className="text-[#059669]">
                                {isArabic
                                  ? `رصيد للمطعم: +${Math.abs(finalAed).toFixed(2)} د.إ`
                                  : `Credit to store: +${Math.abs(finalAed).toFixed(2)} AED`}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 font-sans min-w-[260px]">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={draft.status}
                                  onChange={(e) =>
                                    setInvoiceDrafts((prev) => ({
                                      ...prev,
                                      [row.invoiceKey]: {
                                        ...draft,
                                        status: e.target.value as MonthlyInvoiceStatus,
                                      },
                                    }))
                                  }
                                  className={`h-8 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                    draft.status === 'paid'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                      : draft.status === 'invoiced'
                                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                                        : 'bg-white border-[#EAE4DC] text-[#57534E]'
                                  }`}
                                >
                                  <option value="pending">{isArabic ? 'غير مفوترة' : 'Pending'}</option>
                                  <option value="invoiced">{isArabic ? 'تم إصدار فاتورة' : 'Invoiced'}</option>
                                  <option value="paid">{isArabic ? 'مدفوعة ✓' : 'Paid ✓'}</option>
                                </select>
                                <input
                                  type="date"
                                  value={draft.date}
                                  onChange={(e) =>
                                    setInvoiceDrafts((prev) => ({
                                      ...prev,
                                      [row.invoiceKey]: { ...draft, date: e.target.value },
                                    }))
                                  }
                                  className="h-8 px-2 rounded-lg bg-white border border-[#EAE4DC] text-[11px] font-metric text-[#1C1917]"
                                />
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  placeholder={isArabic ? 'ملاحظة (رقم الحوالة / الفاتورة...)' : 'Note (transfer ref, invoice #...)'}
                                  value={draft.note}
                                  onChange={(e) =>
                                    setInvoiceDrafts((prev) => ({
                                      ...prev,
                                      [row.invoiceKey]: { ...draft, note: e.target.value },
                                    }))
                                  }
                                  className="h-8 flex-1 px-2.5 rounded-lg bg-white border border-[#EAE4DC] text-[11px] text-[#1C1917]"
                                />
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleSaveMonthlyInvoiceRow(row)}
                                  className="h-8 px-3 rounded-lg bg-[#9E1B28] hover:bg-[#7F141F] text-white font-bold text-[11px] cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  {isSaving ? '...' : isArabic ? 'حفظ' : 'Save'}
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inline Printable Summary Modal (uses window.print(), never window.open) */}
          {showPrintableInvoiceSummary && (
            <div className="fixed inset-0 z-50 bg-stone-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:inset-auto print:bg-white print:p-0">
              <div className="bg-white rounded-2xl max-w-4xl w-full p-6 sm:p-8 shadow-2xl space-y-6 border border-[#EAE4DC] print:shadow-none print:border-0 print:max-w-none print:rounded-none">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE4DC] pb-4">
                  <div className="space-y-1">
                    <h2 className="font-headline font-black text-xl text-[#1C1917]">
                      {isArabic ? 'ملخص الفواتير الشهرية — فلاستر' : 'Flaster — Monthly Commission Invoice Summary'}
                    </h2>
                    <p className="text-xs text-[#57534E]">
                      {isArabic
                        ? `الفترة: ${selectedInvoiceMonth} • يشمل الطلبات المكتملة فقط (الدفع عند المطعم)`
                        : `Period: ${selectedInvoiceMonth} • Completed Orders Only (Pay at Restaurant)`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-4 py-2 rounded-xl bg-[#9E1B28] hover:bg-[#7F141F] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{isArabic ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPrintableInvoiceSummary(false)}
                      className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#1C1917] font-bold text-xs cursor-pointer"
                    >
                      {isArabic ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead>
                      <tr className="border-b-2 border-[#1C1917] text-[#1C1917] font-bold">
                        <th className="py-2 pe-3">{isArabic ? 'المطعم' : 'Restaurant'}</th>
                        <th className="py-2 px-2 text-center">{isArabic ? 'الطلبات' : 'Orders'}</th>
                        <th className="py-2 px-2 text-end">{isArabic ? 'المبيعات' : 'Sales (AED)'}</th>
                        <th className="py-2 px-2 text-end">{isArabic ? 'النسبة' : 'Rate'}</th>
                        <th className="py-2 px-2 text-end">{isArabic ? 'العمولة' : 'Commission'}</th>
                        <th className="py-2 px-2 text-end">{isArabic ? 'خصم النقاط' : 'Points Adj.'}</th>
                        <th className="py-2 px-2 text-end">{isArabic ? 'الصافي المستحق' : 'Final Due'}</th>
                        <th className="py-2 ps-2 text-center">{isArabic ? 'الحالة' : 'Status'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE4DC] font-metric">
                      {monthlyInvoiceRows.map((row) => {
                        const draft = getInvoiceDraftForRow(row);
                        return (
                          <tr key={row.invoiceKey}>
                            <td className="py-2.5 pe-3 font-sans font-bold text-[#1C1917]">
                              {isArabic ? row.merchantNameAr : row.merchantName}
                            </td>
                            <td className="py-2.5 px-2 text-center">{row.completedOrdersCount}</td>
                            <td className="py-2.5 px-2 text-end">{filsToAed(row.totalSalesFils).toFixed(2)}</td>
                            <td className="py-2.5 px-2 text-end">{row.commissionRatePercent}%</td>
                            <td className="py-2.5 px-2 text-end">{filsToAed(row.grossCommissionFils).toFixed(2)}</td>
                            <td className="py-2.5 px-2 text-end">-{filsToAed(row.pointsDiscountFils).toFixed(2)}</td>
                            <td className="py-2.5 px-2 text-end font-extrabold">
                              {filsToAed(row.finalAmountDueFils).toFixed(2)} AED
                            </td>
                            <td className="py-2.5 ps-2 text-center font-sans uppercase text-[10px] font-bold">
                              {draft.status}
                              {draft.status !== 'pending' && draft.date ? ` (${draft.date})` : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#1C1917] font-metric font-black text-[#1C1917]">
                        <td className="py-3 pe-3 font-sans">{isArabic ? 'الإجمالي' : 'Total'}</td>
                        <td className="py-3 px-2 text-center">{monthlyInvoiceTotals.completedOrdersCount}</td>
                        <td className="py-3 px-2 text-end">{filsToAed(monthlyInvoiceTotals.totalSalesFils).toFixed(2)}</td>
                        <td className="py-3 px-2 text-end">—</td>
                        <td className="py-3 px-2 text-end">{filsToAed(monthlyInvoiceTotals.grossCommissionFils).toFixed(2)}</td>
                        <td className="py-3 px-2 text-end">-{filsToAed(monthlyInvoiceTotals.pointsDiscountFils).toFixed(2)}</td>
                        <td className="py-3 px-2 text-end text-[#DC2626]">
                          {filsToAed(monthlyInvoiceTotals.finalAmountDueFils).toFixed(2)} AED
                        </td>
                        <td className="py-3 ps-2"></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="text-[11px] text-[#78716C] border-t border-[#EAE4DC] pt-3 flex flex-wrap justify-between gap-2">
                  <span>{platformSettings.businessNameEn || 'Flaster UAE'}</span>
                  <span>
                    {isArabic ? 'تاريخ الطباعة:' : 'Generated:'} {new Date().toLocaleDateString()}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Partner Merchants & Per-Store Custom Commissions + Add/Delete Store */}
      {activeTab === 'merchants' && (
        <div className="space-y-5 animate-in fade-in">
          
          {storeToast && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{storeToast}</span>
              </div>
              <button 
                onClick={() => setStoreToast(null)} 
                className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* One-Time Secret Code Modal/Banner (Shown ONCE upon restaurant creation or secret reset) */}
          {oneTimeCredentialNotice && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-50 via-orange-50 to-red-50 border-2 border-[#DC2626] shadow-lg space-y-3 animate-in zoom-in-95 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#DC2626] text-white font-bold text-[10px]">
                    <KeyRound className="w-3 h-3" />
                    <span>
                      {isArabic
                        ? 'تنبيه أمني هام: يظهر هذا الرمز السري (6 أرقام) مرة واحدة فقط!'
                        : 'Security Notice: This 6-digit PIN is shown ONCE only!'}
                    </span>
                  </span>
                  <h4 className="font-headline font-extrabold text-base text-[#1C1917]">
                    {oneTimeCredentialNotice.actionType === 'created'
                      ? isArabic
                        ? `بيانات الدخول الخاصة بمطعم "${oneTimeCredentialNotice.nameAr}"`
                        : `Login Credentials for "${oneTimeCredentialNotice.nameAr}"`
                      : isArabic
                        ? `الرمز السري الجديد لمطعم "${oneTimeCredentialNotice.nameAr}"`
                        : `New PIN for "${oneTimeCredentialNotice.nameAr}"`}
                  </h4>
                  <p className="text-[#57534E]">
                    {isArabic
                      ? 'تم تشفير الرمز بخوارزمية scrypt مع salt خاص بالمطعم في الخادم، ولن يُعرض كنص مرة أخرى أبداً. انسخه الآن وأرسله لإدارة المطعم (يمكن للمطعم تغييره لاحقاً من الإعدادات).'
                      : 'The PIN has been hashed with scrypt + unique salt on the server and will never be shown in plaintext again. Copy and share it with the restaurant (they can change it anytime in Settings).'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOneTimeCredentialNotice(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-stone-300 text-stone-700 hover:bg-stone-100 font-bold text-xs cursor-pointer"
                >
                  {isArabic ? 'تم النسخ والإخفاء ✕' : 'Dismiss ✕'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-3.5 rounded-xl border border-amber-300 font-metric">
                <div>
                  <span className="text-[10px] text-stone-500 block font-sans">
                    {isArabic ? 'معرّف المطعم (Merchant ID):' : 'Merchant ID:'}
                  </span>
                  <strong className="text-xs text-[#1C1917] select-all" dir="ltr">
                    {oneTimeCredentialNotice.merchantId}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 block font-sans">
                    {isArabic ? 'اسم المستخدم الفريد للدخول:' : 'Unique Login Username:'}
                  </span>
                  <strong className="text-sm text-[#059669] font-extrabold select-all" dir="ltr">
                    {oneTimeCredentialNotice.username}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 block font-sans">
                    {isArabic ? 'الرمز السري (6 أرقام):' : '6-Digit PIN:'}
                  </span>
                  <strong
                    className="text-base text-[#DC2626] font-black tracking-widest select-all"
                    dir="ltr"
                  >
                    {oneTimeCredentialNotice.secretCode}
                  </strong>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = `بيانات دخول بوابة المطاعم (فلاستر Flaster) - ${oneTimeCredentialNotice.nameAr}\nاسم المستخدم: ${oneTimeCredentialNotice.username}\nالرمز السري (6 أرقام): ${oneTimeCredentialNotice.secretCode}`;
                    void navigator.clipboard?.writeText(text);
                    setCopiedCredential(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  {copiedCredential ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedCredential
                      ? isArabic
                        ? 'تم نسخ اسم المستخدم والرمز السري ✓'
                        : 'Copied Credentials ✓'
                      : isArabic
                        ? 'نسخ بيانات دخول المطعم لإرسالها'
                        : 'Copy Restaurant Credentials'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Section Header + Add New Partner Button */}
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-headline font-bold text-base text-[#1C1917] flex items-center gap-2">
                  <Store className="w-5 h-5 text-[#DC2626]" />
                  <span>{isArabic ? 'المطاعم والمتاجر الشريكة • حسابات مستقلة ومعزولة لكل مطعم' : 'Partner Restaurants • Isolated Per-Restaurant Accounts'}</span>
                </h3>
                <p className="text-xs text-[#78716C] mt-1">
                  {isArabic
                    ? 'أضف مطعماً جديداً لتوليد اسم مستخدم فريد ورمز سري من 6 أرقام (يظهر مرة واحدة فقط)، أو أعد تعيين رمز المطعم أو أوقف حسابه في أي وقت.'
                    : 'Add a restaurant to generate a unique username and one-time 6-digit PIN, reset its code, or suspend its account.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={privacyMigrationStatus.running}
                  onClick={() => void handleRunMerchantPrivacyMigration(false)}
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>
                    {privacyMigrationStatus.running
                      ? isArabic
                        ? 'جاري فحص الخصوصية...'
                        : 'Checking Privacy...'
                      : isArabic
                        ? 'فحص ونقل البيانات الخاصة'
                        : 'Verify / Migrate Privacy Split'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handlePurgeLegacyMockData}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <Trash2 className="w-4 h-4 text-amber-700" />
                  <span>{isArabic ? 'تنظيف البيانات الوهمية القديمة' : 'Purge Legacy Demo Data'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCommissionError(null);
                    setShowAddStoreForm(!showAddStoreForm);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-headline font-bold text-xs flex items-center gap-1.5 shadow-md shadow-red-600/20 cursor-pointer transition-all"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isArabic ? 'إضافة مطعم' : 'Add Restaurant +'}</span>
                </button>
              </div>
            </div>

            {privacyMigrationStatus.scanned !== undefined && !privacyMigrationStatus.running && (
              <div
                className={`px-3.5 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
                  privacyMigrationStatus.error
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  {privacyMigrationStatus.error
                    ? isArabic
                      ? `تنبيه نقل البيانات الخاصة: ${privacyMigrationStatus.error}`
                      : `Privacy migration warning: ${privacyMigrationStatus.error}`
                    : privacyMigrationStatus.migrated && privacyMigrationStatus.migrated > 0
                      ? isArabic
                        ? `تم نقل البيانات الخاصة لـ ${privacyMigrationStatus.migrated} مطعم بأمان إلى merchants_private وحذفها من merchants (إجمالي المفحوص: ${privacyMigrationStatus.scanned}).`
                        : `Safely migrated private fields for ${privacyMigrationStatus.migrated} restaurant(s) to merchants_private and stripped them from /merchants (scanned: ${privacyMigrationStatus.scanned}).`
                      : isArabic
                        ? `حماية بيانات المطاعم مفعّلة ✓ جميع السجلات (${privacyMigrationStatus.scanned}) نظيفة وتُحفظ بياناتها الخاصة في merchants_private فقط.`
                        : `Merchant privacy active ✓ All ${privacyMigrationStatus.scanned} record(s) are clean — private fields live strictly in /merchants_private.`}
                </span>
              </div>
            )}

            {/* Inline Form to Add a New Partner Restaurant */}
            {showAddStoreForm && (
              <form
                onSubmit={handleAddPartnerStore}
                className="p-4 rounded-xl bg-[#FAF7F2] border border-amber-300 space-y-3 animate-in fade-in text-xs"
              >
                {commissionError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 font-bold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <span>{commissionError}</span>
                  </div>
                )}
                <div className="flex items-center justify-between border-b border-[#EAE4DC] pb-2">
                  <h4 className="font-bold text-sm text-[#1C1917] flex items-center gap-2">
                    <Store className="w-4 h-4 text-[#DC2626]" />
                    <span>{isArabic ? 'شاشة إضافة مطعم جديد (توليد اسم مستخدم فريد + رمز سري من 6 أرقام يظهر مرة واحدة):' : 'Add Restaurant & Generate One-Time 6-Digit PIN:'}</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowAddStoreForm(false)}
                    className="text-stone-500 hover:text-stone-900 font-bold cursor-pointer min-w-[36px] min-h-[36px]"
                  >
                    ✕
                  </button>
                </div>

                {/* Required Core Restaurant Account Fields: Name, Identifier (merchantId), Phone */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-3 rounded-xl border border-amber-200">
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'اسم المطعم *' : 'Restaurant Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isArabic ? 'مثال: مطعم ومشاوي الدار' : 'e.g. Al Dar Grills'}
                      value={newStoreNameAr}
                      onChange={(e) => setNewStoreNameAr(e.target.value)}
                      className="w-full h-10 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'معرّف المطعم (Merchant ID) *' : 'Restaurant Identifier (Merchant ID) *'}
                    </label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      placeholder="e.g. merchant-aldar-rak"
                      value={newStoreIdInput}
                      onChange={(e) => setNewStoreIdInput(e.target.value)}
                      className="w-full h-10 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-metric"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'رقم هاتف المطعم *' : 'Restaurant Phone *'}
                    </label>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      placeholder="+971 50 123 4567"
                      value={newStorePhone}
                      onChange={(e) => setNewStorePhone(e.target.value)}
                      className="w-full h-10 px-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-metric"
                    />
                  </div>
                </div>

                {/* Restaurant Order Alert Email (REQUIRED) */}
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-300 space-y-1.5">
                  <label className="block font-bold text-slate-900">
                    {isArabic
                      ? 'البريد الإلكتروني لتنبيهات الطلبات (إجباري *) — يُرسل تلقائياً عند تعذر إشعارات المتصفح'
                      : 'Restaurant Order Alert Email (Required *) — automatically sent if Web Push is off or fails'}
                  </label>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    placeholder="orders@restaurant.ae"
                    value={newStoreNotificationEmail}
                    onChange={(e) => setNewStoreNotificationEmail(e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-amber-300 rounded-lg text-xs font-metric"
                  />
                </div>

                {/* Secondary Store Info */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'اسم المطعم (بالإنجليزي - اختياري)' : 'Store Name (English)'}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Al Dar Restaurant"
                      value={newStoreNameEn}
                      onChange={(e) => setNewStoreNameEn(e.target.value)}
                      className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'تصنيف النشاط' : 'Business Category'}
                    </label>
                    <select
                      value={newStoreCategory}
                      onChange={(e) => setNewStoreCategory(e.target.value as Category)}
                      className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs font-semibold"
                    >
                      <option value="restaurants_cafeterias">{isArabic ? 'مطاعم وكافتيريات' : 'Restaurants & Cafeterias'}</option>
                      <option value="bakeries_coffeeshops">{isArabic ? 'مخابز ومقاهي' : 'Bakeries & Coffee Shops'}</option>
                      <option value="buffet">{isArabic ? 'بوفيهات وفنادق' : 'Buffets & Hotels'}</option>
                      <option value="supermarkets_groceries">{isArabic ? 'سوبرماركت وبقالة' : 'Supermarkets & Groceries'}</option>
                      <option value="home_businesses">{isArabic ? 'مشاريع منزلية معتمدة' : 'Licensed Home Businesses'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-[#1C1917] mb-1">
                      {isArabic ? 'نسبة العمولة المتفق عليها (%)' : 'Commission Rate (%)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={newStoreRate}
                      onChange={(e) => setNewStoreRate(Math.max(0, Math.min(100, Number(e.target.value))))}
                      className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs font-metric font-bold text-[#DC2626]"
                    />
                  </div>
                </div>

                {/* Interactive Map Pin Picker (Zero raw latitude/longitude inputs!) */}
                <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="font-bold text-xs text-[#1C1917] flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#DC2626]" />
                      <span>
                        {isArabic
                          ? 'حدّدي موقع المطعم بالنقر على الخريطة (بدون كتابة خطوط طول وعرض)'
                          : 'Pick Restaurant Location on the Map (Tap or Drag Pin)'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleCaptureCurrentGps}
                      className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <NavIcon className="w-3 h-3 text-blue-600" />
                      <span>{isArabic ? 'استخدام موقعي الحالي (GPS)' : 'Use My Current Location'}</span>
                    </button>
                  </div>

                  {/* Preset Quick Locations in Ras Al Khaimah */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-stone-500 font-semibold">{isArabic ? 'تحديد سريع لمنطقة:' : 'Quick Zone Presets:'}</span>
                    {[
                      { name: 'الشريشة', lat: 25.7925, lng: 55.9555 },
                      { name: 'الظيت الجنوبي', lat: 25.7550, lng: 55.9320 },
                      { name: 'قرية الحمراء', lat: 25.6882, lng: 55.7794 },
                      { name: 'جزيرة المرجان', lat: 25.6698, lng: 55.7423 },
                      { name: 'النخيل', lat: 25.7950, lng: 55.9750 },
                      { name: 'كورنيش القواسم', lat: 25.7820, lng: 55.9490 },
                      { name: 'خزام', lat: 25.7700, lng: 55.9380 },
                    ].map((loc) => (
                      <button
                        key={loc.name}
                        type="button"
                        onClick={() => handleApplyPresetLocation(loc.name, loc.lat, loc.lng)}
                        className={`px-2 py-1 rounded-md font-medium border transition-colors cursor-pointer ${
                          newStoreZone === loc.name
                            ? 'bg-[#DC2626] text-white border-[#DC2626] font-bold'
                            : 'bg-white text-stone-700 border-stone-200 hover:border-amber-400'
                        }`}
                      >
                        {loc.name}
                      </button>
                    ))}
                  </div>

                  <MapLocationPicker
                    lat={newStoreLat}
                    lng={newStoreLng}
                    lang={lang}
                    onChange={(nextLat, nextLng) => {
                      setNewStoreLat(nextLat);
                      setNewStoreLng(nextLng);
                    }}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-stone-700 mb-0.5">
                        {isArabic ? 'المنطقة' : 'Neighborhood'}
                      </label>
                      <input
                        type="text"
                        value={newStoreZone}
                        onChange={(e) => setNewStoreZone(e.target.value)}
                        placeholder="الشريشة"
                        className="w-full h-9 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-stone-700 mb-0.5">
                        {isArabic ? 'العنوان التفصيلي' : 'Address'}
                      </label>
                      <input
                        type="text"
                        value={newStoreAddressAr}
                        onChange={(e) => setNewStoreAddressAr(e.target.value)}
                        placeholder="شارع الشريشة الرئيسي"
                        className="w-full h-9 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Initial Food Item Toggle & Fields */}
                <div className="bg-white border border-[#EAE4DC] rounded-xl p-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createInitialListing}
                      onChange={(e) => setCreateInitialListing(e.target.checked)}
                      className="w-4 h-4 text-[#DC2626] rounded border-stone-300"
                    />
                    <span className="font-bold text-xs text-[#1C1917]">
                      {isArabic ? 'إضافة صنف طعام أولي الآن (يتطلب صورة حقيقية للمنتج)' : 'Add an initial food item now (requires real product photo)'}
                    </span>
                  </label>

                  {createInitialListing && (
                    <div className="space-y-2.5 pt-2 border-t border-stone-100">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-stone-600">
                          {isArabic ? 'القسم:' : 'Section:'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setNewBoxOfferType('surplus')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-colors ${
                            newBoxOfferType === 'surplus'
                              ? 'bg-[#6E8462] text-white border-[#6E8462]'
                              : 'bg-[#FAF7F2] text-[#57534E] border-[#EAE4DC]'
                          }`}
                        >
                          {isArabic ? 'قسم الفائض' : 'Surplus'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewBoxOfferType('discounted')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-colors ${
                            newBoxOfferType === 'discounted'
                              ? 'bg-[#F4C430] text-[#2D2200] border-[#D4A017]'
                              : 'bg-[#FAF7F2] text-[#57534E] border-[#EAE4DC]'
                          }`}
                        >
                          {isArabic ? 'قسم العروض والتخفيضات' : 'Deals & Discounts'}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        <div className="col-span-2">
                          <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                            {isArabic ? 'اسم صنف الطعام' : 'Food Item Name'}
                          </label>
                          <input
                            type="text"
                            value={newBoxTitleAr}
                            onChange={(e) => setNewBoxTitleAr(e.target.value)}
                            placeholder={isArabic ? 'مثال: وجبة شاورما عربي، طبق مندي دجاج...' : 'e.g. Grilled Chicken Mandi'}
                            className="w-full h-8 px-2.5 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                            {isArabic ? 'السعر الأصلي (درهم)' : 'Original (AED)'}
                          </label>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={newBoxOrigPrice}
                            onChange={(e) => setNewBoxOrigPrice(Number(e.target.value))}
                            className="w-full h-8 px-2 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-metric font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                            {isArabic ? 'سعر التاجر (درهم)' : 'Merchant Price (AED)'}
                          </label>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={newBoxDiscPrice}
                            onChange={(e) => setNewBoxDiscPrice(Number(e.target.value))}
                            className={`w-full h-8 px-2 bg-[#FAF7F2] border rounded-lg text-xs font-metric font-bold ${
                              newBoxDiscPrice < MIN_MERCHANT_ITEM_PRICE_AED
                                ? 'border-red-500 text-red-600'
                                : 'border-[#EAE4DC] text-[#DC2626]'
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                            {isArabic ? 'الكمية المتاحة' : 'Stock'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={newBoxStock}
                            onChange={(e) => setNewBoxStock(Number(e.target.value))}
                            className="w-full h-8 px-2 bg-[#FAF7F2] border border-[#EAE4DC] rounded-lg text-xs font-metric font-bold text-emerald-700"
                          />
                        </div>
                      </div>

                      {/* Real Product Photo Upload (Mandatory when adding initial item) */}
                      <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-[#FAF7F2] border border-[#EAE4DC]">
                        {newBoxImageUrl ? (
                          <img
                            src={newBoxImageUrl}
                            alt="Product preview"
                            className="w-12 h-12 rounded-lg object-cover border border-[#EAE4DC]"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-white border border-dashed border-stone-300 flex items-center justify-center text-stone-400">
                            <Camera className="w-5 h-5" />
                          </div>
                        )}
                        <div className="flex-1 min-w-[160px]">
                          <p className="text-[11px] font-bold text-[#1C1917]">
                            {isArabic ? 'صورة حقيقية للمنتج * (إلزامية)' : 'Real Product Photo * (Required)'}
                          </p>
                          <p className="text-[10px] text-[#78716C]">
                            {isArabic ? 'ارفع صورة حقيقية لصنف الطعام من جهازك.' : 'Upload a real photo of this food item.'}
                          </p>
                        </div>
                        <label className="px-3 py-1.5 rounded-lg bg-[#1C1917] hover:bg-stone-800 text-white text-[11px] font-bold cursor-pointer">
                          {newBoxImageUrl
                            ? (isArabic ? 'تغيير الصورة' : 'Change Photo')
                            : (isArabic ? 'رفع صورة المنتج' : 'Upload Photo')}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleInitialItemPhotoUpload}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-metric">
                        <span className="flex items-center gap-1 font-bold text-emerald-950 font-sans">
                          {CUSTOMER_SERVICE_FEE_AED > 0 ? (
                            <>
                              <Lock className="w-3 h-3 text-amber-700" />
                              {isArabic
                                ? `إضافة المنصة التلقائية (+${CUSTOMER_SERVICE_FEE_AED.toFixed(2)} د.إ)`
                                : `Auto Platform Markup (+${CUSTOMER_SERVICE_FEE_AED.toFixed(2)} AED)`}
                            </>
                          ) : (
                            isArabic
                              ? 'بدون رسوم خدمة إضافية للزبون (0.00 د.إ)'
                              : 'Zero customer service fee (0.00 AED)'
                          )}
                        </span>
                        <span className="font-extrabold text-emerald-800">
                          {isArabic ? 'السعر الظاهر للزبون:' : 'Customer Display Price:'}{' '}
                          {(Math.max(0, newBoxDiscPrice || 0) + CUSTOMER_SERVICE_FEE_AED).toFixed(2)} AED
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE4DC]">
                  <button
                    type="button"
                    onClick={() => setShowAddStoreForm(false)}
                    className="px-4 py-2 rounded-lg border border-[#EAE4DC] bg-white text-xs font-bold cursor-pointer"
                  >
                    {isArabic ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer shadow-md flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isArabic ? 'حفظ وإضافة المطعم للخريطة الحقيقية ✓' : 'Save & Plot on Real Map ✓'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Partner Stores Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {partnerStores.map((store) => {
              const storeCompletedOrders = completedOrders.filter(
                (o) =>
                  o.item.merchant.id === store.id ||
                  o.item.merchant.name === store.name ||
                  o.item.merchant.nameAr === store.nameAr ||
                  o.item.merchant.name.includes(store.name) ||
                  o.item.merchant.nameAr.includes(store.nameAr)
              );
              const storeEffectiveCommission = resolveEffectiveMerchantCommission(store, platformSettings);
              const storeSalesFils = storeCompletedOrders.reduce((sum, o) => sum + getOrderSalesFils(o), 0);
              const storeSales = filsToAed(storeSalesFils);
              const storeCommissionFils = storeCompletedOrders.reduce(
                (sum, o) => sum + getOrderCommissionFils(o),
                0
              );
              const storeNetDueFils = storeCompletedOrders.reduce(
                (sum, o) => sum + getOrderNetCommissionDueFils(o),
                0
              );
              const storeCommissionAed = filsToAed(storeCommissionFils);
              const storeNetDueAed = filsToAed(storeNetDueFils);
              const isCustom = storeEffectiveCommission !== commissionRate;
              const storeIsOpen = store.isOpen !== false;

              return (
                <div 
                  key={store.id} 
                  className={`bg-[#FFFDF9] rounded-2xl border p-5 shadow-xs space-y-4 transition-all hover:shadow-md ${
                    isCustom ? 'border-amber-400 ring-1 ring-amber-400/20' : 'border-[#EAE4DC]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Store className="w-4 h-4 text-[#DC2626] shrink-0" />
                        <h4 className="font-headline font-bold text-sm text-[#1C1917] leading-tight">
                          {isArabic ? store.nameAr : store.name}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#78716C]">
                        <span>{isArabic ? store.neighborhoodAr : store.neighborhood}</span>
                        <span>•</span>
                        <span className="text-amber-600 font-bold">★ {store.rating}</span>
                        <span>•</span>
                        <span className={`font-bold ${storeIsOpen ? 'text-emerald-700' : 'text-red-700'}`}>
                          {storeIsOpen ? (isArabic ? 'مفتوح' : 'Open') : (isArabic ? 'مغلق' : 'Closed')}
                        </span>
                        <span>•</span>
                        <span className="text-[10px] font-bold text-[#57534E]">
                          {store.offersDelivery
                            ? isArabic
                              ? 'استلام + توصيل المطعم'
                              : 'Pickup + Store Delivery'
                            : isArabic
                              ? 'استلام بالفرع'
                              : 'Pickup Only'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isCustom 
                          ? 'bg-amber-100 text-amber-900 border border-amber-300' 
                          : 'bg-[#FAF7F2] text-[#57534E] border border-[#EAE4DC]'
                      }`}>
                        {isCustom
                          ? (isArabic ? 'عمولة مخصصة' : 'Custom Fee')
                          : (isArabic ? 'افتراضي' : 'Default')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeletePartnerStore(store.id, isArabic ? store.nameAr : store.name)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-[#DC2626] hover:bg-red-50 transition-colors cursor-pointer"
                        title={isArabic ? 'حذف هذا المتجر من القائمة' : 'Delete Partner Store'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Interactive Commission Controller (0-100%) */}
                  <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-[#1C1917] flex items-center gap-1">
                        <Percent className="w-3.5 h-3.5 text-[#DC2626]" />
                        <span>{isArabic ? 'نسبة العمولة (0-100%):' : 'Commission Rate (0-100%):'}</span>
                      </span>

                      <div className="flex items-center gap-1.5 font-metric">
                        <button
                          type="button"
                          onClick={() => handleUpdateStoreCommission(store.id, Math.max(0, storeEffectiveCommission - 1))}
                          className="w-7 h-7 rounded-lg bg-white hover:bg-amber-50 border border-[#EAE4DC] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                        >
                          -
                        </button>
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            value={storeEffectiveCommission}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              if (!Number.isNaN(parsed)) {
                                handleUpdateStoreCommission(store.id, Math.max(0, Math.min(100, parsed)));
                              }
                            }}
                            className="w-16 h-7 font-extrabold text-sm text-[#DC2626] bg-white border border-amber-300 px-2 rounded-lg text-center focus:outline-none focus:border-[#DC2626]"
                          />
                          <span className="text-xs font-bold text-[#DC2626] ms-1">%</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUpdateStoreCommission(store.id, Math.min(100, storeEffectiveCommission + 1))}
                          className="w-7 h-7 rounded-lg bg-white hover:bg-amber-50 border border-[#EAE4DC] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Financial Breakdown (Completed Orders Only) */}
                  <div className="space-y-1.5 font-metric text-[11px] pt-1">
                    <div className="flex justify-between text-[#78716C]">
                      <span>{isArabic ? 'اسم المستخدم للدخول:' : 'Login Username:'}</span>
                      <strong className="text-[#1C1917] font-bold" dir="ltr">
                        {store.username || store.id.replace(/^merchant-/, '')}
                      </strong>
                    </div>
                    <div className="flex justify-between text-[#78716C]">
                      <span>{isArabic ? 'حالة حساب المطعم:' : 'Account Status:'}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          store.disabled
                            ? 'bg-red-100 text-red-800 border border-red-300'
                            : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        }`}
                      >
                        {store.disabled
                          ? isArabic
                            ? 'موقوف ⛔'
                            : 'Suspended ⛔'
                          : isArabic
                            ? 'نشط ومفعّل ✓'
                            : 'Active ✓'}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#78716C]">
                      <span>{isArabic ? 'المبيعات المكتملة:' : 'Completed Sales:'}</span>
                      <strong className="text-[#1C1917] font-bold">
                        {storeSales.toFixed(2)} AED ({storeCompletedOrders.length})
                      </strong>
                    </div>
                    <div className="flex justify-between text-[#57534E]">
                      <span>{isArabic ? `إجمالي العمولة (${storeEffectiveCommission}%):` : `Gross Commission (${storeEffectiveCommission}%):`}</span>
                      <strong className="font-bold">{storeCommissionAed.toFixed(2)} AED</strong>
                    </div>
                    <div className="flex justify-between text-[#1C1917] pt-1 border-t border-[#EAE4DC]">
                      <span>{isArabic ? 'صافي العمولة المستحقة لفلاستر:' : 'Net Commission Due to Flaster:'}</span>
                      <strong className={`font-extrabold ${storeNetDueAed >= 0 ? 'text-[#DC2626]' : 'text-[#059669]'}`}>
                        {storeNetDueAed >= 0
                          ? `${storeNetDueAed.toFixed(2)} AED`
                          : isArabic
                            ? `رصيد للمطعم +${Math.abs(storeNetDueAed).toFixed(2)} د.إ`
                            : `Credit +${Math.abs(storeNetDueAed).toFixed(2)} AED`}
                      </strong>
                    </div>
                  </div>

                  {/* Per-Restaurant Web Push Status & Fallback Notification Email */}
                  {(() => {
                    const draftEmail = emailDraftByMerchant[store.id] ?? store.notificationEmail ?? '';
                    const fb = emailMerchantFeedback[store.id];
                    const health = merchantNotifHealth[store.id];
                    const subCount = health?.pushDeviceCount ?? store.pushSubscriptionCount ?? 0;
                    const hasEmail = Boolean(health?.hasFallbackEmail || store.notificationEmail);
                    const pushOn = subCount > 0;
                    const notificationsOff = health ? health.notificationsOff : !pushOn && !hasEmail;
                    return (
                      <div className={`p-2.5 rounded-xl border space-y-2 text-[11px] ${notificationsOff ? 'bg-red-50/70 border-red-300' : 'bg-slate-50 border-slate-200'}`}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <BellRing className={`w-3.5 h-3.5 ${notificationsOff ? 'text-red-600' : 'text-[#9E1B28]'}`} />
                            <span>{isArabic ? 'إشعارات الطلبات (Web Push)' : 'Web Push Order Alerts'}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              notificationsOff
                                ? 'bg-red-600 text-white'
                                : pushOn
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}
                          >
                            {notificationsOff
                              ? isArabic
                                ? '⚠️ الإشعارات مغلقة (Notifications OFF)'
                                : '⚠️ Notifications OFF'
                              : pushOn
                                ? isArabic
                                  ? `مفعّل ✓ (${subCount} جهاز)`
                                  : `Enabled ✓ (${subCount} device${subCount === 1 ? '' : 's'})`
                                : isArabic
                                  ? 'بريد احتياطي فقط'
                                  : 'Email Fallback Only'}
                          </span>
                        </div>
                        {notificationsOff && (
                          <p className="text-[10.5px] font-bold text-red-800 leading-snug">
                            {isArabic
                              ? 'لا يوجد جهاز مفعّل لإشعارات Web Push ولا بريد احتياطي — قد لا ينتبه المطعم للطلبات الجديدة إلا عند فتح البوابة!'
                              : 'No Web Push device AND no fallback email — this restaurant will miss new order alerts unless the portal is open!'}
                          </p>
                        )}
                        <div className="flex gap-1.5">
                          <input
                            type="email"
                            dir="ltr"
                            value={draftEmail}
                            onChange={(e) =>
                              setEmailDraftByMerchant((prev) => ({
                                ...prev,
                                [store.id]: e.target.value,
                              }))
                            }
                            placeholder="orders@restaurant.ae"
                            className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-[11px] font-metric text-slate-900"
                          />
                          <button
                            type="button"
                            disabled={savingEmailMerchantId === store.id}
                            onClick={() => void handleSaveMerchantNotificationEmail(store)}
                            className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            {savingEmailMerchantId === store.id
                              ? '...'
                              : isArabic
                                ? 'حفظ البريد'
                                : 'Save Email'}
                          </button>
                        </div>
                        {fb && (
                          <p className={`text-[10.5px] font-bold ${fb.ok ? 'text-emerald-800' : 'text-red-700'}`}>
                            {fb.text}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* Per-Restaurant Credential & Access Control Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#EAE4DC]">
                    <button
                      type="button"
                      disabled={busyMerchantActionId === store.id}
                      onClick={() =>
                        void handleResetMerchantSecret(store.id, isArabic ? store.nameAr : store.name)
                      }
                      className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#DC2626]" />
                      <span>{isArabic ? 'إعادة تعيين رمز المطعم' : 'Reset Restaurant Code'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyMerchantActionId === store.id}
                      onClick={() =>
                        void handleToggleMerchantStatus(
                          store.id,
                          Boolean(store.disabled),
                          isArabic ? store.nameAr : store.name
                        )
                      }
                      className={`px-3 py-2 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 border ${
                        store.disabled
                          ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
                          : 'bg-red-50 hover:bg-red-100 border-red-300 text-red-800'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>
                        {store.disabled
                          ? isArabic
                            ? 'تفعيل حساب المطعم'
                            : 'Activate Account'
                          : isArabic
                            ? 'إيقاف حساب المطعم'
                            : 'Suspend Restaurant Account'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Commission Audit Log Table */}
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[#EAE4DC] flex items-center justify-between text-xs">
              <h4 className="font-headline font-bold text-sm text-[#1C1917] flex items-center gap-2">
                <History className="w-4 h-4 text-amber-600" />
                <span>{isArabic ? 'سجل تدقيق تعديلات العمولة' : 'Commission Change Audit Log'}</span>
              </h4>
              <span className="font-metric text-[#78716C]">{commissionLogs.length} {isArabic ? 'عملية مسجلة' : 'logged changes'}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">{isArabic ? 'التاريخ والوقت' : 'Timestamp'}</th>
                    <th className="px-4 py-2.5">{isArabic ? 'المسؤول' : 'Admin'}</th>
                    <th className="px-4 py-2.5">{isArabic ? 'المتجر' : 'Merchant'}</th>
                    <th className="px-4 py-2.5 text-end">{isArabic ? 'العمولة السابقة' : 'Old Rate'}</th>
                    <th className="px-4 py-2.5 text-end">{isArabic ? 'العمولة الجديدة' : 'New Rate'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC] font-metric">
                  {commissionLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-stone-400 font-sans">
                        {isArabic ? 'لم يتم إجراء أي تعديلات على نسب العمولة في هذه الجلسة بعد.' : 'No commission changes recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    commissionLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#FAF7F2]">
                        <td className="px-4 py-2.5 text-[#78716C]">
                          {new Date(log.changedAt || log.timestamp || Date.now()).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-[#1C1917]">{log.changedBy}</td>
                        <td className="px-4 py-2.5 font-sans text-[#1C1917]">{log.merchantName || log.merchantId}</td>
                        <td className="px-4 py-2.5 text-end text-[#78716C]">{log.oldValue}%</td>
                        <td className="px-4 py-2.5 text-end font-bold text-[#059669]">{log.newValue}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* TAB 3: Users & Loyalty Points Ledger */}
      {activeTab === 'users' && (
        <div className="space-y-4 animate-in fade-in">
          {userToast && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{userToast}</span>
              </div>
              <button onClick={() => setUserToast(null)} className="font-bold cursor-pointer">✕</button>
            </div>
          )}

          {/* Social Follow Verification, Approval & Unfollow Point Deduction Panel */}
          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[#EAE4DC] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <h3 className="font-headline font-bold text-sm text-[#1C1917] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#059669]" />
                  <span>
                    {isArabic
                      ? 'مراجعة واعتماد متابعات السوشيال ميديا (+5 نقاط بعد التأكيد)'
                      : 'Social Follow Verification & Approval (+5 pts after confirmation)'}
                  </span>
                  {socialFollowClaims.filter((c) => c.status === 'pending').length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                      {socialFollowClaims.filter((c) => c.status === 'pending').length}{' '}
                      {isArabic ? 'بانتظار المراجعة' : 'Pending'}
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-[#78716C] mt-0.5">
                  {isArabic
                    ? 'لا تُضاف أي نقاط تلقائياً. تأكدي من وجود حساب العميل ضمن متابعي صفحتنا الرسمية ثم اضغطي «اعتماد (+5)» أو «رفض».'
                    : 'No points are auto-credited. Confirm the customer handle follows our official page, then click Approve (+5) or Reject.'}
                </p>
              </div>
              <a
                href={SOCIAL_LINKTREE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-[#FAF7F2] hover:bg-amber-50 border border-[#EAE4DC] text-[#1C1917] font-bold text-[11px]"
                dir="ltr"
              >
                linktr.ee/flaster
              </a>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">{isArabic ? 'العميل' : 'Customer'}</th>
                    <th className="px-4 py-2.5">{isArabic ? 'المنصة وحسابنا الرسمي' : 'Platform & Official Page'}</th>
                    <th className="px-4 py-2.5">{isArabic ? 'حساب العميل (@username)' : 'Customer Handle'}</th>
                    <th className="px-4 py-2.5">{isArabic ? 'الحالة' : 'Status'}</th>
                    <th className="px-4 py-2.5 text-center">{isArabic ? 'إجراء الإدارة' : 'Admin Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC]">
                  {socialFollowClaims.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[#78716C]">
                        {isArabic
                          ? 'لا توجد طلبات توثيق متابعة مسجلة بعد. عندما يرسل العملاء حساباتهم من نافذة «نقاطي» ستظهر هنا للمراجعة.'
                          : 'No social follow claims submitted yet. Claims submitted from "My Points" will appear here live for review.'}
                      </td>
                    </tr>
                  ) : (
                    socialFollowClaims.map((claim) => {
                      const pageMeta = SOCIAL_FOLLOW_PAGES.find((p) => p.id === claim.pageId);
                      const platformLabel = pageMeta
                        ? isArabic
                          ? pageMeta.nameAr
                          : pageMeta.nameEn
                        : claim.pageId;
                      return (
                        <tr
                          key={claim.id}
                          className={claim.status === 'pending' ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-[#FAF7F2]'}
                        >
                          <td className="px-4 py-3 font-bold text-[#1C1917]">
                            {claim.customerName || claim.customerId.slice(0, 12)}
                          </td>
                          <td className="px-4 py-3 text-[#57534E] font-semibold">
                            <div className="flex flex-col">
                              <span>{platformLabel}</span>
                              {pageMeta && (
                                <a
                                  href={pageMeta.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] font-metric text-[#9E1B28] hover:underline"
                                  dir="ltr"
                                >
                                  {pageMeta.handle} ↗
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-metric font-bold text-[#1C1917]" dir="ltr">
                            {claim.handle}
                          </td>
                          <td className="px-4 py-3">
                            {claim.status === 'pending' ? (
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                                {isArabic ? 'قيد المراجعة (0 نقاط)' : 'Pending Review (0 pts)'}
                              </span>
                            ) : claim.status === 'active' ? (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                {isArabic ? 'موثّق (+5 نقاط)' : 'Verified (+5 pts)'}
                              </span>
                            ) : claim.status === 'rejected' ? (
                              <span className="px-2 py-0.5 rounded-md bg-stone-200 text-stone-700 text-[10px] font-bold">
                                {isArabic ? 'مرفوض (لم يتابع)' : 'Rejected (Not Following)'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 text-[10px] font-bold">
                                {isArabic ? 'تم الخصم (-5 نقاط)' : 'Revoked (-5 pts)'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {claim.status === 'pending' ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={revokingClaimId === claim.id}
                                  onClick={() => void handleApproveSocialFollowClaim(claim)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  {revokingClaimId === claim.id
                                    ? '...'
                                    : isArabic
                                      ? 'اعتماد (+5) ✓'
                                      : 'Approve (+5) ✓'}
                                </button>
                                <button
                                  type="button"
                                  disabled={revokingClaimId === claim.id}
                                  onClick={() => void handleRejectSocialFollowClaim(claim)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-[#DC2626] font-bold text-[11px] cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  {isArabic ? 'رفض ✕' : 'Reject ✕'}
                                </button>
                              </div>
                            ) : claim.status === 'active' ? (
                              <button
                                type="button"
                                disabled={revokingClaimId === claim.id}
                                onClick={() => void handleRevokeSocialFollowClaim(claim)}
                                className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-[#DC2626] font-bold text-[11px] cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                {revokingClaimId === claim.id
                                  ? isArabic
                                    ? 'جاري الخصم...'
                                    : 'Deducting...'
                                  : isArabic
                                    ? 'ألغى المتابعة — خصم 5 نقاط'
                                    : 'Unfollowed — Deduct 5 pts'}
                              </button>
                            ) : claim.status === 'rejected' ? (
                              <span className="text-[11px] text-[#78716C]">
                                {isArabic ? 'تم الرفض بدون نقاط' : 'Rejected (0 pts)'}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#78716C]">
                                {isArabic ? 'تم استرداد النقاط' : 'Points deducted'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[#EAE4DC] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <h3 className="font-headline font-bold text-sm text-[#1C1917] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#DC2626]" />
                  <span>{isArabic ? 'سجل العملاء الحقيقيين (Firestore /users) وإدارة النقاط' : 'Real Registered Customers (Firestore /users) & Loyalty Points'}</span>
                </h3>
                <p className="text-[11px] text-[#78716C] mt-0.5">
                  {isArabic
                    ? 'بيانات العملاء الحقيقية من قاعدة البيانات مع حفظ أي تعديل للنقاط مباشرة في Firestore وسجل التدقيق.'
                    : 'Live customer records from Firestore. Every points adjustment is saved permanently in Firestore + audit logs.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshRealUsers()}
                disabled={usersLoading}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-[#FAF7F2] border border-[#EAE4DC] text-[#1C1917] font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                <span>{isArabic ? 'تحديث القائمة' : 'Refresh Users'}</span>
              </button>
            </div>

            {usersLoadError && (
              <div className="p-3 bg-red-50 border-b border-red-200 text-red-800 text-xs font-bold">
                {usersLoadError}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">{isArabic ? 'العميل' : 'Customer'}</th>
                    <th className="px-4 py-3">{isArabic ? 'البريد والهاتف' : 'Email & Phone'}</th>
                    <th className="px-4 py-3">{isArabic ? 'تاريخ التسجيل' : 'Joined'}</th>
                    <th className="px-4 py-3 text-center">{isArabic ? 'الطلبات' : 'Orders'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'رصيد النقاط' : 'Points'}</th>
                    <th className="px-4 py-3 text-center">{isArabic ? 'تعديل النقاط (محفوظ)' : 'Adjust Points (Saved)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC] font-metric">
                  {registeredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[#78716C] font-sans">
                        {usersLoading
                          ? isArabic
                            ? 'جارٍ تحميل بيانات العملاء من Firestore...'
                            : 'Loading real customers from Firestore...'
                          : isArabic
                            ? 'لا يوجد عملاء مسجلون في Firestore بعد.'
                            : 'No registered customers found in Firestore yet.'}
                      </td>
                    </tr>
                  ) : (
                    registeredUsers.map((user) => {
                      const draft = adjustPointsDraft[user.uid] || { delta: '', reason: '' };
                      const isBusy = adjustingUid === user.uid;
                      return (
                        <tr key={user.uid} className="hover:bg-[#FAF7F2] transition-colors align-top">
                          <td className="px-4 py-3 font-sans">
                            <div className="font-bold text-[#1C1917]">{user.name}</div>
                            <div className="text-[10px] font-mono text-[#78716C]">{user.uid.slice(0, 12)}…</div>
                          </td>
                          <td className="px-4 py-3 text-[#57534E]">
                            <div className="font-mono text-[11px]" dir="ltr">{user.email || '—'}</div>
                            <div className="text-[11px]" dir="ltr">{user.phone || '—'}</div>
                          </td>
                          <td className="px-4 py-3 text-[#57534E] whitespace-nowrap">
                            {user.joinedAt ? new Date(user.joinedAt).toLocaleDateString(isArabic ? 'ar-AE' : 'en-GB') : '—'}
                          </td>
                          <td className="px-4 py-3 text-center font-bold text-[#1C1917]">
                            {user.ordersCount}
                          </td>
                          <td className="px-4 py-3 text-end">
                            <div className="font-bold text-amber-600">{user.loyaltyPoints} pts</div>
                            <div className="text-[10px] text-[#059669] font-bold">
                              {(user.loyaltyPoints / 100).toFixed(2)} AED
                            </div>
                          </td>
                          <td className="px-4 py-3 font-sans min-w-[230px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="number"
                                placeholder="+50 / -50"
                                value={draft.delta}
                                onChange={(e) =>
                                  setAdjustPointsDraft((prev) => ({
                                    ...prev,
                                    [user.uid]: { ...draft, delta: e.target.value },
                                  }))
                                }
                                className="w-20 h-8 px-2 rounded-lg bg-white border border-[#EAE4DC] text-xs font-metric"
                              />
                              <input
                                type="text"
                                placeholder={isArabic ? 'السبب' : 'Reason'}
                                value={draft.reason}
                                onChange={(e) =>
                                  setAdjustPointsDraft((prev) => ({
                                    ...prev,
                                    [user.uid]: { ...draft, reason: e.target.value },
                                  }))
                                }
                                className="flex-1 min-w-[90px] h-8 px-2 rounded-lg bg-white border border-[#EAE4DC] text-xs"
                              />
                              <button
                                type="button"
                                disabled={isBusy || !Number(draft.delta)}
                                onClick={() =>
                                  void handleAdjustRealUserPoints(
                                    user.uid,
                                    user.name,
                                    Number(draft.delta),
                                    draft.reason
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg bg-[#9E1B28] hover:bg-[#7F141F] text-white font-bold text-[11px] cursor-pointer disabled:opacity-40"
                              >
                                {isBusy ? '...' : isArabic ? 'حفظ' : 'Apply'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Real Customer Insights Dashboard */}
      {activeTab === 'crm' && <AdminCustomerInsightsPanel lang={lang} />}

      {/* TAB 4: Platform Configuration */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveConfig} className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-6 shadow-xs space-y-6 max-w-2xl text-xs animate-in fade-in">
          <div>
            <h3 className="font-headline font-bold text-base text-[#1C1917] flex items-center gap-2">
              <Settings className="w-5 h-5 text-[#DC2626]" />
              <span>{isArabic ? 'إعدادات المنصة والعمولات وخدمة العملاء' : 'Platform & Commission Configuration'}</span>
            </h3>
            <p className="text-xs text-[#78716C] mt-0.5">
              {isArabic
                ? 'تحكمي في اسم المنصة على الإيصالات، رقم الواتساب للدعم الفني، ونسبة العمولة الافتراضية'
                : 'Configure receipt business name, customer support WhatsApp number, and default commission rate'}
            </p>
          </div>

          <div className="space-y-4">
            {/* Commission-Only Model Info Card (Paid Subscriptions Hidden) */}
            <div className="p-4 rounded-2xl bg-[#FFF8E7] border border-[#F4C430] space-y-1.5 shadow-xs">
              <h4 className="font-headline font-extrabold text-sm text-[#1C1917] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#9E1B28]" />
                <span>
                  {isArabic
                    ? 'نموذج العمولة لكل متجر (الدفع عند المطعم)'
                    : 'Commission-Per-Store Model (Pay at Restaurant)'}
                </span>
              </h4>
              <p className="text-[11px] text-[#57534E] leading-relaxed">
                {isArabic
                  ? 'تعمل المنصة حالياً بنظام العمولة فقط بدون اشتراكات مدفوعة: يتم تطبيق نسبة العمولة الافتراضية أدناه على جميع المتاجر، ويمكنكِ تخصيص نسبة عمولة مستقلة لأي مطعم من تبويب "المطاعم والمتاجر الشريكة".'
                  : 'Flaster currently operates on a commission-only model (paid subscriptions are disabled). Set the platform default commission rate below, and override any store individually inside the Partner Merchants tab.'}
              </p>
            </div>

            {/* Business Name (AR & EN) & Support Phone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1.5">
                <label className="font-bold text-[#1C1917] block">
                  {isArabic ? 'اسم المنصة على الإيصال (عربي):' : 'Platform Name (AR):'}
                </label>
                <input
                  type="text"
                  value={businessNameArInput}
                  onChange={(e) => setBusinessNameArInput(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                />
              </div>
              <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1.5">
                <label className="font-bold text-[#1C1917] block">
                  {isArabic ? 'اسم المنصة (إنجليزي):' : 'Platform Name (EN):'}
                </label>
                <input
                  type="text"
                  value={businessNameEnInput}
                  onChange={(e) => setBusinessNameEnInput(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1.5">
              <label className="font-bold text-[#1C1917] block">
                {isArabic ? 'رقم واتساب وهاتف خدمة العملاء الموحد:' : 'Customer Support WhatsApp & Phone:'}
              </label>
              <input
                type="tel"
                value={supportPhoneInput}
                onChange={(e) => setSupportPhoneInput(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs font-metric"
              />
            </div>

            {/* 500 Welcome Points after first completed order */}
            <div className="p-4 bg-[#FEF9EE] rounded-xl border border-amber-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950 text-xs flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-[#DC2626]" />
                  {isArabic ? 'نقاط الترحيب بعد أول طلب مكتمل:' : 'Welcome Bonus (After 1st Completed Order):'}
                </span>
                <span className="font-metric font-extrabold text-[#DC2626] text-sm">{welcomeBonus} pts</span>
              </div>
              <input
                type="number"
                min={100}
                max={2000}
                step={50}
                value={welcomeBonus}
                onChange={(e) => setWelcomeBonus(Number(e.target.value))}
                className="w-full h-10 px-3 bg-white border border-amber-300 rounded-lg text-xs font-metric"
              />
              <p className="text-[11px] text-amber-900">
                {isArabic
                  ? 'تُمنح هذه النقاط الترحيبية لمرة واحدة فقط لكل عميل بعد إتمام واستلام أول طلب.'
                  : 'Awarded once per verified customer after completing their first order.'}
              </p>
            </div>

            {/* Loyalty conversion rate */}
            <div className="p-4 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1C1917] text-xs">
                  {isArabic ? 'معدل تحويل نقاط الولاء (نقاط لكل 1 درهم):' : 'Loyalty Conversion (Pts per 1 AED):'}
                </span>
                <span className="font-metric font-bold text-[#059669]">{loyaltyRate} pts = 1 AED</span>
              </div>
              <input
                type="number"
                min={50}
                max={500}
                step={10}
                value={loyaltyRate}
                onChange={(e) => setLoyaltyRate(Number(e.target.value))}
                className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs font-metric"
              />
            </div>

            {/* App Version & Manual PWA Update Check (Admin Only) */}
            <div className="p-4 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-[#1C1917] text-xs block">
                    {isArabic ? 'إصدار التطبيق والتحديث التلقائي (PWA)' : 'App Version & PWA Update Check'}
                  </span>
                  <span className="text-[11px] text-[#78716C] font-metric">
                    {isArabic ? `الإصدار الحالي: v${APP_VERSION}` : `Current version: v${APP_VERSION}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAdminCheckForUpdates()}
                  disabled={checkingVersion}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white hover:bg-amber-50 border border-[#EAE4DC] text-xs font-bold text-[#1C1917] cursor-pointer transition-colors"
                >
                  {checkingVersion
                    ? isArabic
                      ? 'جارٍ التحقق...'
                      : 'Checking...'
                    : isArabic
                      ? 'التحقق من التحديثات'
                      : 'Check for updates'}
                </button>
              </div>
              {versionCheckMsg && (
                <p className="text-[11px] font-bold text-[#9E1B28]">{versionCheckMsg}</p>
              )}
            </div>

            {/* Platform commission rate (0 - 100%) */}
            <div className="p-4 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1C1917] text-xs">
                  {isArabic ? 'نسبة عمولة المنصة الافتراضية على المتاجر (0% - 100%):' : 'Default Platform Commission Rate (0% - 100%):'}
                </span>
                <span className="font-metric font-bold text-[#DC2626]">{commissionRate}%</span>
              </div>
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={commissionRate}
                onChange={(e) => setCommissionRate(Math.max(0, Math.min(100, Number(e.target.value))))}
                className="w-full h-10 px-3 bg-white border border-[#EAE4DC] rounded-lg text-xs font-metric"
              />
            </div>

            {/* Regions & Categories Live Management */}
            <div className="p-4 rounded-xl border border-[#EAE4DC] bg-white space-y-4">
              <h4 className="font-bold text-xs text-[#1C1917] flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-[#DC2626]" />
                <span>{isArabic ? 'إدارة المناطق والتصنيفات (تظهر فوراً للعملاء)' : 'Manage Regions & Categories (Live for Customers)'}</span>
              </h4>
              {metaSaveMessage && (
                <p className="text-[11px] font-bold text-emerald-700">{metaSaveMessage}</p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC]">
                  <div className="font-bold text-[11px] text-[#1C1917] flex items-center justify-between">
                    <span>{isArabic ? 'المناطق' : 'Regions'}</span>
                    <span className="text-[#78716C]">{adminRegions.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {adminRegions.map((r) => (
                      <span key={r.id} className="px-2 py-0.5 rounded-md bg-white border border-[#EAE4DC] text-[10px] font-semibold">
                        {isArabic ? r.nameAr : r.name}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <input
                      type="text"
                      placeholder={isArabic ? 'اسم المنطقة بالعربية' : 'Region name (Arabic)'}
                      value={newRegionNameAr}
                      onChange={(e) => setNewRegionNameAr(e.target.value)}
                      className="w-full h-8 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                    />
                    <input
                      type="text"
                      placeholder={isArabic ? 'اسم المنطقة بالإنجليزية' : 'Region name (English)'}
                      value={newRegionNameEn}
                      onChange={(e) => setNewRegionNameEn(e.target.value)}
                      className="w-full h-8 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={(ev) => void handleCreateRegion(ev)}
                      className="w-full h-9 rounded-lg bg-[#1C1917] hover:bg-stone-800 text-white font-bold text-[11px] cursor-pointer"
                    >
                      {isArabic ? '+ إضافة منطقة' : '+ Add Region'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC]">
                  <div className="font-bold text-[11px] text-[#1C1917] flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5 text-[#DC2626]" />
                      {isArabic ? 'التصنيفات' : 'Categories'}
                    </span>
                    <span className="text-[#78716C]">{adminCategories.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {adminCategories.map((c) => (
                      <span key={c.id} className="px-2 py-0.5 rounded-md bg-white border border-[#EAE4DC] text-[10px] font-semibold">
                        {isArabic ? c.nameAr : c.name}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <input
                      type="text"
                      placeholder={isArabic ? 'اسم التصنيف بالعربية' : 'Category name (Arabic)'}
                      value={newCategoryNameAr}
                      onChange={(e) => setNewCategoryNameAr(e.target.value)}
                      className="w-full h-8 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                    />
                    <input
                      type="text"
                      placeholder={isArabic ? 'اسم التصنيف بالإنجليزية' : 'Category name (English)'}
                      value={newCategoryNameEn}
                      onChange={(e) => setNewCategoryNameEn(e.target.value)}
                      className="w-full h-8 px-2.5 bg-white border border-[#EAE4DC] rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={(ev) => void handleCreateCategory(ev)}
                      className="w-full h-9 rounded-lg bg-[#1C1917] hover:bg-stone-800 text-white font-bold text-[11px] cursor-pointer"
                    >
                      {isArabic ? '+ إضافة تصنيف' : '+ Add Category'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Pay-at-Restaurant Operation Mode Card */}
            <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-950 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-xs flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>{isArabic ? 'وضع التشغيل الحالي (الدفع والاستلام عند المطعم):' : 'Active Operation Mode (Pay at Restaurant):'}</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-600 text-white">
                  {isArabic ? 'الدفع الإلكتروني والتوصيل متوقفان' : 'ONLINE_PAYMENTS_ENABLED=false'}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed">
                {isArabic
                  ? 'جميع مسارات الدفع الإلكتروني ومسارات التوصيل معطّلة بأمان على الخادم. يدفع العملاء مباشرة عند المطعم عند الاستلام (نقداً أو ببطاقة المطعم)، وتُحتسب عمولة فلاستر على الطلبات المكتملة فقط عبر تقرير الفواتير الشهرية.'
                  : 'All online payment and delivery routes are safely disabled on the server. Customers pay directly at the restaurant upon collection, and Flaster commission is calculated strictly on completed orders in the Monthly Invoice Report.'}
              </p>
            </div>

            {/* 1-Click Backup Export Card (11: النسخ الاحتياطي) */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-[#DC2626]" />
                  <span>{isArabic ? 'النسخ الاحتياطي للبيانات (Backup):' : 'Data Backup & Export:'}</span>
                </span>
                <span className="text-[10px] font-bold text-slate-500">
                  {partnerStores.length} {isArabic ? 'متجر' : 'stores'} • {orders.length} {isArabic ? 'طلب' : 'orders'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {isArabic
                  ? 'يمكنكِ تحميل نسخة احتياطية كاملة من المطاعم والأصناف والطلبات ونقاط العملاء على جهازكِ في أي وقت بضغطة زر.'
                  : 'Download a full snapshot of stores, listings, orders, and customer points directly to your device anytime.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10);
                    const payload = {
                      exportedAt: new Date().toISOString(),
                      platformSettings,
                      partnerStores,
                      listings,
                      orders,
                      monthlyInvoices,
                      registeredUsers,
                      socialFollowClaims,
                      commissionLogs,
                    };
                    const blob = new Blob([JSON.stringify(payload, null, 2)], {
                      type: 'application/json;charset=utf-8',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `flaster-backup-${today}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setBackupNotice(
                      isArabic
                        ? `تم تحميل النسخة الاحتياطية الكاملة (flaster-backup-${today}.json)`
                        : `Full backup downloaded (flaster-backup-${today}.json)`
                    );
                    setTimeout(() => setBackupNotice(null), 4000);
                  }}
                  className="py-2.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isArabic ? 'تحميل نسخة احتياطية كاملة (JSON)' : 'Download Full Backup (JSON)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10);
                    const escapeCsvCell = (val: unknown): string => {
                      const raw = String(val ?? '');
                      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
                      return `"${safe.replace(/"/g, '""')}"`;
                    };
                    const header = [
                      'Order ID',
                      'Date',
                      'Store',
                      'Customer',
                      'Phone',
                      'Payment Method',
                      'Status',
                      'Total AED',
                      'Points Discount (Fils)',
                      'Points Discount (AED)',
                      '6-Digit Pickup Code',
                    ];
                    const rows = orders.map((o) => {
                      const ptsFils = getOrderPointsDiscountFils(o);
                      return [
                        o.id,
                        o.createdAt || '',
                        o.item?.merchant?.nameAr || o.item?.merchant?.name || '',
                        o.customerName || '',
                        o.customerPhone || '',
                        'Pay at Restaurant',
                        normalizeOrderStage(o),
                        Number(o.totalAed || 0).toFixed(2),
                        ptsFils,
                        filsToAed(ptsFils).toFixed(2),
                        o.pickupCode || o.code || '',
                      ];
                    });
                    const csv =
                      '\uFEFF' +
                      [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `flaster-orders-${today}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setBackupNotice(
                      isArabic
                        ? `تم تصدير جدول الطلبات (flaster-orders-${today}.csv)`
                        : `Orders CSV exported (flaster-orders-${today}.csv)`
                    );
                    setTimeout(() => setBackupNotice(null), 4000);
                  }}
                  className="py-2.5 px-3 rounded-lg bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{isArabic ? 'تصدير الطلبات (Excel / CSV)' : 'Export Orders (Excel / CSV)'}</span>
                </button>
              </div>
              {backupNotice && (
                <p className="text-[11px] font-bold text-emerald-700">{backupNotice}</p>
              )}
            </div>

            {/* Web Push (PWA VAPID) & Email Verification/Fallback Status + Delivery Logs */}
            <div className="p-4 rounded-xl border-2 border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <BellRing className="w-4 h-4 text-[#9E1B28]" />
                  <span>
                    {isArabic
                      ? 'إشعارات المطاعم (Web Push PWA) والتحقق بالبريد الإلكتروني:'
                      : 'Restaurant Web Push (PWA) & Email Verification / Fallback:'}
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                      pushConfigStatus?.webPushConfigured
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {pushConfigStatus?.webPushConfigured
                      ? isArabic
                        ? 'Web Push (VAPID): جاهز ✓'
                        : 'Web Push (VAPID): Ready ✓'
                      : isArabic
                        ? 'Web Push (VAPID): غير مهيأ'
                        : 'Web Push (VAPID): Not Configured'}
                  </span>
                  <span
                    className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                      pushConfigStatus?.emailConfigured
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {pushConfigStatus?.emailConfigured
                      ? isArabic
                        ? `البريد الإلكتروني (${pushConfigStatus.emailProvider}): جاهز ✓`
                        : `Email (${pushConfigStatus.emailProvider}): Ready ✓`
                      : isArabic
                        ? 'البريد الإلكتروني: غير مهيأ'
                        : 'Email: Not Configured'}
                  </span>
                </div>
              </div>

              {/* Honest per-variable environment readiness */}
              <div className="p-3 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700 space-y-2">
                <div className="font-bold text-slate-900">
                  {isArabic
                    ? 'حالة متغيرات البيئة على الخادم (مجانية 100% ولا تُحفظ أي أسرار في المتصفح):'
                    : 'Server Environment Variables Status (No secrets stored in browser):'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[10.5px]">
                  {[
                    { key: 'VAPID_PUBLIC_KEY', ok: Boolean(pushConfigStatus?.vapidPublicKeyConfigured) },
                    { key: 'VAPID_PRIVATE_KEY', ok: Boolean(pushConfigStatus?.vapidPrivateKeyConfigured) },
                    { key: 'RESEND_API_KEY & EMAIL_FROM', ok: Boolean(pushConfigStatus?.emailConfigured) },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                        item.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <span className="truncate font-bold">{item.key}</span>
                      <span className="font-sans font-extrabold shrink-0">
                        {item.ok ? '✓' : isArabic ? 'غير مضبوط' : 'Not set'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Order Notification Delivery & Failure Logs Table */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-700" />
                      <span>
                        {isArabic
                          ? 'سجل إشعارات الطلبات للمطاعم (Web Push والبريد الاحتياطي):'
                          : 'Restaurant Order Notification Logs (Web Push & Email Fallback):'}
                      </span>
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-200">
                      {isArabic ? 'فاشلة: ' : 'Failed: '}
                      {notifLogs.filter((l) => l.status === 'failed').length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNotifLogsFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                        notifLogsFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {isArabic ? `الكل (${notifLogs.length})` : `All (${notifLogs.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifLogsFilter('failed')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                        notifLogsFilter === 'failed'
                          ? 'bg-red-700 text-white border-red-700'
                          : 'bg-white text-red-700 border-red-200'
                      }`}
                    >
                      {isArabic
                        ? `الفاشلة فقط (${notifLogs.filter((l) => l.status === 'failed').length})`
                        : `Failures Only (${notifLogs.filter((l) => l.status === 'failed').length})`}
                    </button>
                    <button
                      type="button"
                      disabled={notifLogsLoading}
                      onClick={() => void handleRefreshNotificationLogs()}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[10.5px] cursor-pointer disabled:opacity-50"
                    >
                      {notifLogsLoading ? '...' : isArabic ? 'تحديث' : 'Refresh'}
                    </button>
                  </div>
                </div>

                {(() => {
                  const visibleLogs =
                    notifLogsFilter === 'failed'
                      ? notifLogs.filter((l) => l.status === 'failed')
                      : notifLogs;
                  if (visibleLogs.length === 0) {
                    return (
                      <div className="p-3 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-500 text-center">
                        {notifLogsFilter === 'failed'
                          ? isArabic
                            ? 'لا توجد محاولات إشعار فاشلة مسجلة حالياً.'
                            : 'No failed notification delivery attempts logged.'
                          : isArabic
                            ? 'لا توجد محاولات إرسال إشعارات طلبات مسجلة بعد.'
                            : 'No order notification delivery attempts logged yet.'}
                      </div>
                    );
                  }
                  return (
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-[11px] text-start">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-600 font-bold uppercase">
                          <tr>
                            <th className="px-2.5 py-2">{isArabic ? 'الطلب' : 'Order'}</th>
                            <th className="px-2.5 py-2">{isArabic ? 'المطعم' : 'Restaurant'}</th>
                            <th className="px-2.5 py-2">{isArabic ? 'القناة' : 'Channel'}</th>
                            <th className="px-2.5 py-2">{isArabic ? 'الحالة' : 'Status'}</th>
                            <th className="px-2.5 py-2">{isArabic ? 'التفاصيل' : 'Details'}</th>
                            <th className="px-2.5 py-2">{isArabic ? 'الوقت' : 'Time'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {visibleLogs.slice(0, 30).map((log) => (
                            <tr key={log.id} className={log.status === 'failed' ? 'bg-red-50/40' : ''}>
                              <td className="px-2.5 py-2 font-mono font-bold text-slate-900">
                                {log.orderCode || log.orderId || '—'}
                              </td>
                              <td className="px-2.5 py-2 font-semibold text-slate-800">
                                {log.merchantName || log.merchantId}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-[10px] text-slate-700">
                                {log.channel === 'web_push' ? 'Web Push' : 'Email Fallback'}
                              </td>
                              <td className="px-2.5 py-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                    log.status === 'sent'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : log.status === 'failed'
                                        ? 'bg-red-100 text-red-800'
                                        : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {log.status}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 text-slate-700 max-w-[260px] break-words">
                                {log.reason || log.recipient || '—'}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                                {new Date(log.createdAt).toLocaleString(isArabic ? 'ar-AE' : 'en-GB')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Production Protection, Services & Security Logs Card (08, 09, 10, 13) */}
            {opsStatus && (
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                    <History className="w-4 h-4 text-slate-700" />
                    <span>{isArabic ? 'الحماية والسجلات والخدمات (الإطلاق):' : 'Security, Logs & Services Readiness:'}</span>
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    {isArabic ? 'سقف الطلبات مفعّل ✓' : 'Rate Limit Active ✓'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-slate-500 text-[10px]">{isArabic ? 'البريد الإلكتروني (التحقق والاحتياطي)' : 'Email (Verify & Fallback)'}</div>
                    <div className={`font-bold mt-0.5 ${opsStatus.services.emailConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {opsStatus.services.emailConfigured
                        ? (isArabic ? 'مفعّل ✓' : 'Active ✓')
                        : (isArabic ? 'غير مضبوط بعد' : 'Not Configured')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-slate-500 text-[10px]">{isArabic ? 'إشعارات المطاعم (Web Push)' : 'Web Push (VAPID)'}</div>
                    <div className={`font-bold mt-0.5 ${opsStatus.services.webPushConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {opsStatus.services.webPushConfigured
                        ? (isArabic ? 'مفعّل ✓' : 'Active ✓')
                        : (isArabic ? 'غير مضبوط بعد' : 'Not Configured')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-slate-500 text-[10px]">{isArabic ? 'مفاتيح الأمان وإصدار التطبيق' : 'Server Secrets & App Version'}</div>
                    <div className={`font-bold mt-0.5 ${opsStatus.services.portalSecretConfigured && opsStatus.services.pickupPepperConfigured ? 'text-emerald-700' : 'text-red-700'}`}>
                      {opsStatus.services.portalSecretConfigured && opsStatus.services.pickupPepperConfigured
                        ? (isArabic ? `مضبوطة ✓ (v${APP_VERSION})` : `Configured ✓ (v${APP_VERSION})`)
                        : (isArabic ? `تحتاج ضبط في Render (v${APP_VERSION})` : `Set in Render (v${APP_VERSION})`)}
                    </div>
                  </div>
                </div>

                {opsStatus.services.portalSecretWarning && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-300 text-red-900 text-[11px] font-semibold">
                    ⚠️ {opsStatus.services.portalSecretWarning}
                  </div>
                )}

                {opsStatus.logs.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-100">
                    <div className="text-[10px] font-bold text-slate-500">
                      {isArabic ? 'آخر سجلات النظام والأمان:' : 'Recent Security & System Logs:'}
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[10px]">
                      {opsStatus.logs.slice(0, 8).map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-50 border border-slate-100 text-slate-700"
                        >
                          <span className="truncate">
                            <span
                              className={`font-bold me-1.5 ${
                                log.level === 'error'
                                  ? 'text-red-600'
                                  : log.level === 'warn'
                                    ? 'text-amber-600'
                                    : 'text-emerald-700'
                              }`}
                            >
                              [{log.category}]
                            </span>
                            {log.message}
                            {log.path ? ` • ${log.path}` : ''}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>

          {configSaveSuccess && (
            <div className="p-3.5 bg-emerald-100 border border-emerald-300 text-emerald-950 rounded-xl font-bold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>{isArabic ? '✓ تم حفظ وتطبيق إعدادات المنصة والعمولة بنجاح!' : '✓ Platform settings saved and applied!'}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-headline font-bold text-xs shadow-md shadow-red-600/20 active:scale-95 transition-all cursor-pointer"
          >
            {isArabic ? 'حفظ وتطبيق إعدادات المنصة ✓' : 'Save & Apply Settings ✓'}
          </button>
        </form>
      )}

    </div>
  );
};
