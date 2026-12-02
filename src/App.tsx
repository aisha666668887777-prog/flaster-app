import React, { useState, useEffect } from 'react';
import { 
  Language, 
  Category, 
  OfferSection,
  SurplusItem, 
  CartItem, 
  Order, 
  MerchantListing,
  DynamicRegion,
  DynamicCategory,
  CustomerProfile,
  MerchantPartner,
  MerchantAccountPublicInfo,
  OrderWorkflowStatus,
  MonthlyInvoiceRecord
} from './types';
import { translations } from './translations';
import { 
  INITIAL_SURPLUS_ITEMS, 
  INITIAL_MERCHANT_LISTINGS,
  INITIAL_MERCHANT_PARTNERS
} from './data/mockData';
import { 
  PersistedCustomerWallet,
  subscribeToSurplusItems, 
  subscribeToMerchantPartners,
  subscribeToPlatformSettings, 
  subscribeToCustomerWalletFull,
  subscribeToMonthlyInvoices,
  saveCustomerWalletToFirestore,
  saveLoyaltyTransactionToFirestore,
  saveTransactionLedgerToFirestore,
  updateTransactionLedgerStatusInFirestore,
  saveMonthlyInvoiceToFirestore,
  isSurplusItemExpired,
  saveOrderToFirestore,
  saveSurplusItemToFirestore,
  deleteSurplusItemFromFirestore,
  deleteMerchantPartnerFromFirestore,
  fetchUserProfileFromFirestore,
  saveMerchantPartnerToFirestore
} from './firebase/db';
import { 
  submitOrderToBackend, 
  updateOrderStatusOnBackend, 
  verifyPickupOnBackend, 
  requestOrderRefundOnBackend,
  fetchOrdersFromBackend,
  registerCatalogItemOnBackend
} from './firebase/orders';
import {
  getAuthHeaders,
  setPortalSessionToken,
  getPortalSessionToken,
  clearPersistedPortalSessionToken
} from './firebase/authHeaders';
import { 
  CUSTOMER_SERVICE_FEE_FILS,
  DEFAULT_PLATFORM_SETTINGS, 
  PlatformSettings, 
  aedToFils, 
  filsToAed, 
  getCustomerItemPriceAed,
  formatSequentialInvoiceNumber 
} from './config/platformConfig';
import { useAuth } from './context/AuthContext';
import { clearLocalUserSessionStorage, isVerifiedFirebaseAdminUser } from './firebase/auth';
import { trackAnalyticsEvent } from './utils/analytics';
import { Header } from './components/Header';
import { EcoTicker } from './components/EcoTicker';
import { CategoryFilter, PriceSortOption } from './components/CategoryFilter';
import { SurplusCard } from './components/SurplusCard';
import { SunsetUrgencyBanner } from './components/SunsetUrgencyBanner';
import { ItemDetailModal } from './components/ItemDetailModal';
import { ActiveOrdersModal } from './components/ActiveOrdersModal';
import { CartDrawer } from './components/CartDrawer';
import { ImpactModal } from './components/ImpactModal';
import { MerchantWorkspace } from './components/MerchantWorkspace';
import { HowItWorksModal } from './components/HowItWorksModal';
import { MerchantAuthModal } from './components/MerchantAuthModal';
import { InteractiveMapView } from './components/InteractiveMapView';
import { PaymentModal } from './components/PaymentModal';
import { GlobalDomTranslator } from './components/GlobalDomTranslator';
import { LoyaltyWalletModal } from './components/LoyaltyWalletModal';
import { CustomerAuthModal, MagicLinkVerifiedPayload } from './components/CustomerAuthModal';
import { DigitalReceiptModal } from './components/DigitalReceiptModal';
import { FAQModal } from './components/FAQModal';
import { CustomerSupportModal } from './components/CustomerSupportModal';
import { LegalModal } from './components/LegalModal';
import { LegalConsentModal } from './components/LegalConsentModal';
import { AdminFoundersDashboard } from './components/AdminFoundersDashboard';
import { SocialMediaKitModal } from './components/SocialMediaKitModal';
import { RestaurantPartnerModal } from './components/RestaurantPartnerModal';
import { SocialLinksRewardsBanner } from './components/SocialLinksRewardsBanner';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { WebsiteQRModal } from './components/WebsiteQRModal';
import { AnalyticsConsentBanner } from './components/AnalyticsConsentBanner';
import { 
  Leaf, 
  ShieldCheck, 
  HeartHandshake, 
  Utensils, 
  BellRing,
  Share2,
  Download,
  Sparkles,
  Clock,
  Tag,
  LayoutGrid
} from 'lucide-react';
import confetti from 'canvas-confetti';
import flasterLogoImg from './assets/images/flaster_new_icon_1795639863426.jpg';

export default function App() {
  const { currentUser, signOut } = useAuth();
  const [lang, setLang] = useState<Language>('ar');
  const [viewMode, setViewMode] = useState<'consumer' | 'merchant' | 'admin'>('consumer');
  const [selectedLocation, setSelectedLocation] = useState<string>('region-all');
  const [selectedCategory, setSelectedCategory] = useState<Category>('all');
  const [selectedOfferSection, setSelectedOfferSection] = useState<OfferSection>('surplus');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [priceSort, setPriceSort] = useState<PriceSortOption>('default');
  const [filterExpiringOnly, setFilterExpiringOnly] = useState<boolean>(false);
  const [isMapView, setIsMapView] = useState<boolean>(false);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState<boolean>(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [isSocialMediaKitOpen, setIsSocialMediaKitOpen] = useState<boolean>(false);
  const [isPartnerModalOpen, setIsPartnerModalOpen] = useState<boolean>(false);
  const [isWebsiteQROpen, setIsWebsiteQROpen] = useState<boolean>(false);
  const [isLegalConsentOpen, setIsLegalConsentOpen] = useState<boolean>(() => !localStorage.getItem('flaster_legal_accepted'));
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flaster_dark_mode') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('flaster_dark_mode', String(isDarkMode));
      if (isDarkMode) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch {
      // ignore
    }
  }, [isDarkMode]);

  const handleToggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  // Dynamic Regions & Categories fetched from database
  const [regions, setRegions] = useState<DynamicRegion[]>([]);
  const [categories, setCategories] = useState<DynamicCategory[]>([]);

  // Customer Profile (Starts clean with zero demo data)
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);

  // Core Data State (Clean production slate synced live with Firestore)
  const [items, setItems] = useState<SurplusItem[]>(INITIAL_SURPLUS_ITEMS);
  const recentlyAddedItemsRef = React.useRef<SurplusItem[]>([]);
  const publicCatalogItemsRef = React.useRef<SurplusItem[]>([]);
  const [merchantListings, setMerchantListings] = useState<MerchantListing[]>(INITIAL_MERCHANT_LISTINGS);
  const [pausedListingIds, setPausedListingIds] = useState<string[]>([]);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [invoiceCounter, setInvoiceCounter] = useState<number>(1001);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [orders, setOrders] = useState<Order[]>([]);
  const [monthlyInvoices, setMonthlyInvoices] = useState<MonthlyInvoiceRecord[]>([]);

  // Modal / Drawer visibility
  const [selectedItem, setSelectedItem] = useState<SurplusItem | null>(null);
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isImpactOpen, setIsImpactOpen] = useState(false);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState(false);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [isLoyaltyOpen, setIsLoyaltyOpen] = useState(false);
  // Real balance synced live with Firestore /wallets/{uid} + localStorage mirror
  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);
  const [customerWalletSnapshot, setCustomerWalletSnapshot] = useState<PersistedCustomerWallet | null>(null);
  const [firstOrderBonusClaimed, setFirstOrderBonusClaimed] = useState<boolean>(false);
  const [checkoutItems, setCheckoutItems] = useState<{ item: SurplusItem; quantity: number }[]>([]);
  const [liveNotification, setLiveNotification] = useState<{ title: string; body: string } | null>(null);

  // Customer Services & Modals
  const [isCustomerAuthOpen, setIsCustomerAuthOpen] = useState(false);
  const [authRequiredForCheckout, setAuthRequiredForCheckout] = useState(false);
  const [pendingCheckoutAfterAuth, setPendingCheckoutAfterAuth] = useState<{ item: SurplusItem; quantity: number }[] | null>(null);
  const [isFaqModalOpen, setIsFaqModalOpen] = useState(false);
  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [legalInitialTab, setLegalInitialTab] = useState<'privacy' | 'terms' | 'refund' | 'food_safety' | 'contact'>('terms');
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);

  // Per-Restaurant Portal Authentication state
  const [isMerchantAuthenticated, setIsMerchantAuthenticated] = useState(false);
  const [authenticatedMerchant, setAuthenticatedMerchant] = useState<MerchantAccountPublicInfo | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [merchantInitialTab, setMerchantInitialTab] = useState<'inventory' | 'live_orders' | 'settlements'>('inventory');

  // Dynamic Platform Commission Rate
  const [platformCommissionRate, setPlatformCommissionRate] = useState<number>(15);

  // Per-store Custom Commission Partner Registry
  const [merchantPartners, setMerchantPartners] = useState<MerchantPartner[]>(INITIAL_MERCHANT_PARTNERS);

  const handleUpdateMerchantCommission = (merchantId: string, newRate: number) => {
    setMerchantPartners((prev) =>
      prev.map((m) => (m.id === merchantId ? { ...m, commissionPercent: newRate } : m))
    );
  };

  const handleUpdateMerchantTier = (
    merchantId: string,
    tier: 'normal' | 'pro' | 'max' | 'custom',
    effectiveCommission: number
  ) => {
    setMerchantPartners((prev) =>
      prev.map((m) =>
        m.id === merchantId
          ? { ...m, subscriptionTier: tier, commissionPercent: effectiveCommission }
          : m
      )
    );
  };

  const handleMerchantSubscriptionUpdated = (updatedMerchant: MerchantPartner) => {
    setMerchantPartners((prev) => {
      const exists = prev.some((m) => m.id === updatedMerchant.id);
      if (!exists) return [updatedMerchant, ...prev];
      return prev.map((m) =>
        m.id === updatedMerchant.id ? { ...m, ...updatedMerchant } : m
      );
    });
  };

  const handleToggleMerchantOpen = (merchantId: string, isOpen: boolean) => {
    setMerchantPartners((prev) =>
      prev.map((m) => (m.id === merchantId ? { ...m, isOpen } : m))
    );
    setItems((prev) =>
      prev.map((it) =>
        it.merchant.id === merchantId ? { ...it, merchant: { ...it.merchant, isOpen } } : it
      )
    );
  };

  const [magicLinkVerifiedResult, setMagicLinkVerifiedResult] =
    useState<MagicLinkVerifiedPayload | null>(null);

  const handleUpdateMerchantNotificationSettings = (
    merchantId: string,
    updates: {
      notificationEmail?: string;
      pushEnabled?: boolean;
      pushSubscriptionCount?: number;
    }
  ) => {
    setMerchantPartners((prev) =>
      prev.map((m) =>
        m.id === merchantId
          ? {
              ...m,
              ...(updates.notificationEmail !== undefined
                ? { notificationEmail: updates.notificationEmail || undefined }
                : {}),
              ...(typeof updates.pushEnabled === 'boolean'
                ? { pushEnabled: updates.pushEnabled }
                : {}),
              ...(typeof updates.pushSubscriptionCount === 'number'
                ? { pushSubscriptionCount: updates.pushSubscriptionCount }
                : {}),
            }
          : m
      )
    );
  };

  const handleUpdateMerchantDeliverySettings = (
    merchantId: string,
    updates: {
      offersDelivery: boolean;
      deliveryFeeFils: number;
      minDeliveryOrderFils: number;
      acceptsCardAtRestaurant: boolean;
    }
  ) => {
    setMerchantPartners((prev) =>
      prev.map((m) => {
        if (m.id !== merchantId) return m;
        const nextPartner: MerchantPartner = {
          ...m,
          offersDelivery: updates.offersDelivery,
          deliveryFeeFils: updates.deliveryFeeFils,
          minDeliveryOrderFils: updates.minDeliveryOrderFils,
          acceptsCardAtRestaurant: updates.acceptsCardAtRestaurant,
        };
        void saveMerchantPartnerToFirestore(nextPartner);
        return nextPartner;
      })
    );
    setItems((prev) =>
      prev.map((it) =>
        it.merchant.id === merchantId
          ? {
              ...it,
              merchant: {
                ...it.merchant,
                offersDelivery: updates.offersDelivery,
                deliveryFeeFils: updates.deliveryFeeFils,
                minDeliveryOrderFils: updates.minDeliveryOrderFils,
                acceptsCardAtRestaurant: updates.acceptsCardAtRestaurant,
              },
            }
          : it
      )
    );
  };

  const isItemStoreClosed = (item: SurplusItem): boolean => {
    if (item.merchant.isOpen === false) return true;
    const matched = merchantPartners.find(
      (m) =>
        (item.merchant.id && m.id === item.merchant.id) ||
        m.name === item.merchant.name ||
        m.nameAr === item.merchant.nameAr
    );
    return matched ? matched.isOpen === false : false;
  };

  const handleAddPartnerStore = (newPartner: MerchantPartner, newItem?: SurplusItem) => {
    setMerchantPartners((prev) => [newPartner, ...prev.filter((m) => m.id !== newPartner.id)]);
    if (newItem) {
      setItems((prev) => [newItem, ...prev.filter((it) => it.id !== newItem.id)]);
    }
    // Immediately sync the newly added store into Partner Portal if founder/admin is active
    if (isMasterFounder) {
      setIsMerchantAuthenticated(true);
      setAuthenticatedMerchant({
        merchantId: newPartner.id,
        username: newPartner.username || newPartner.id.replace(/^merchant-/, ''),
        name: newPartner.name,
        nameAr: newPartner.nameAr,
        phone: newPartner.phone || '+971500000000',
        disabled: Boolean(newPartner.disabled),
        failedAttempts: 0,
        lockedUntil: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleDeleteMerchant = (merchantId: string) => {
    setMerchantPartners((prev) => prev.filter((m) => m.id !== merchantId));
    setItems((prev) => prev.filter((it) => it.merchant.id !== merchantId));
    void deleteMerchantPartnerFromFirestore(merchantId);
  };

  const handleUpdateMerchantStatus = (merchantId: string, disabled: boolean) => {
    setMerchantPartners((prev) =>
      prev.map((m) => (m.id === merchantId ? { ...m, disabled } : m))
    );
  };

  // Strict Admin check: ONLY trusts verified Firebase Auth currentUser (NEVER localStorage customerProfile)
  const isMasterFounder = isVerifiedFirebaseAdminUser(currentUser);

  const lastSyncedAuthUidRef = React.useRef<string | null>(null);

  // Sync authenticated Firebase user into customerProfile and wipe stale data whenever account switches
  useEffect(() => {
    const nextUid = currentUser && !currentUser.isAnonymous ? currentUser.uid : null;
    const prevUid = lastSyncedAuthUidRef.current;

    if (prevUid && nextUid !== prevUid) {
      // Account signed out or switched from Account A -> Account B: clear all Account A state
      setCustomerProfile(null);
      setOrders([]);
      setCartItems([]);
      setCheckoutItems([]);
      setPendingCheckoutAfterAuth(null);
      setFavorites([]);
      setLoyaltyPoints(0);
      setCustomerWalletSnapshot(null);
      setFirstOrderBonusClaimed(false);
      setReceiptOrder(null);
      setMagicLinkVerifiedResult(null);
      setAuthRequiredForCheckout(false);
    }

    lastSyncedAuthUidRef.current = nextUid;

    if (currentUser && !currentUser.isAnonymous) {
      let cancelled = false;
      setCustomerProfile((prev) => {
        if (prev && prev.id === currentUser.uid) {
          return prev;
        }
        return {
          id: currentUser.uid,
          name:
            currentUser.displayName ||
            currentUser.email?.split('@')[0] ||
            (lang === 'ar' ? 'حساب فلاستر' : 'Flaster Account'),
          phone: currentUser.phone || '',
          phoneVerified: false,
          email: currentUser.email || '',
          emailVerified: Boolean(currentUser.emailVerified),
          verificationMethod: currentUser.email ? 'google' : undefined,
          savedAddresses: [],
          loyaltyPoints: 0,
          welcomeBonusClaimed: false,
          completedOrdersCount: 0,
          joinedAt: new Date().toISOString(),
        };
      });

      // Hydrate persisted Firestore /users/{uid} profile (saved phone, name, addresses) so returning customers are never re-asked
      void fetchUserProfileFromFirestore(currentUser.uid).then((savedDoc) => {
        if (cancelled || !savedDoc) return;
        setCustomerProfile((prev) => {
          const base: CustomerProfile = prev && prev.id === currentUser.uid
            ? prev
            : {
                id: currentUser.uid,
                name: currentUser.displayName || currentUser.email?.split('@')[0] || 'Flaster Account',
                phone: currentUser.phone || '',
                email: currentUser.email || '',
                savedAddresses: [],
                loyaltyPoints: 0,
                joinedAt: new Date().toISOString(),
              };
          return {
            ...base,
            name: savedDoc.name || base.name,
            phone: savedDoc.phone || base.phone,
            email: savedDoc.email || base.email,
            emailVerified: Boolean(savedDoc.emailVerified || currentUser.emailVerified || base.emailVerified),
            savedAddresses:
              Array.isArray(savedDoc.savedAddresses) && savedDoc.savedAddresses.length > 0
                ? savedDoc.savedAddresses
                : base.savedAddresses,
            loyaltyPoints:
              typeof savedDoc.loyaltyPoints === 'number'
                ? Math.max(base.loyaltyPoints || 0, savedDoc.loyaltyPoints)
                : base.loyaltyPoints,
            joinedAt: savedDoc.createdAt || base.joinedAt,
          };
        });
      });

      return () => {
        cancelled = true;
      };
    }
  }, [currentUser, lang]);

  // Auto-restore 90-day restaurant portal session on boot (so restaurants stay signed in across app closes/refreshes)
  useEffect(() => {
    const token = getPortalSessionToken();
    if (!token) return;
    let active = true;
    void (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/merchant-session', { headers });
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok && data.success && data.merchant) {
          setAuthenticatedMerchant(data.merchant as MerchantAccountPublicInfo);
          setIsMerchantAuthenticated(true);
        } else if (res.status === 401 || res.status === 403) {
          clearPersistedPortalSessionToken();
        }
      } catch {
        // Offline / transient network error — keep persisted token for next check
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Privacy-safe analytics: record one session_start per browser session (no PII)
  useEffect(() => {
    try {
      const flag = 'flaster_analytics_session_started_v1';
      if (!sessionStorage.getItem(flag)) {
        sessionStorage.setItem(flag, '1');
        trackAnalyticsEvent('session_start', {
          visitorId: currentUser?.uid || undefined,
        });
      }
    } catch {
      trackAnalyticsEvent('session_start');
    }
  }, []);

  // Intercept one-click Email Magic Link verification (?verifyEmailToken=...&email=...)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('verifyEmailToken');
      const email = params.get('email');
      if (!token || !email) return;

      // Immediately clean the single-use token from the browser URL bar
      params.delete('verifyEmailToken');
      params.delete('email');
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);

      void (async () => {
        try {
          const res = await fetch('/api/auth/email-verify/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim().toLowerCase(), token: token.trim() }),
          });
          const data = await res.json();
          if (res.ok && data?.success) {
            setMagicLinkVerifiedResult({
              email: data.verifiedEmail || email.trim().toLowerCase(),
              phone: data.phone || '',
              verifiedAt: data.verifiedAt || new Date().toISOString(),
              verificationProof: data.verificationProof || '',
            });
            setIsCustomerAuthOpen(true);
            setLiveNotification({
              title: lang === 'ar' ? 'تم توثيق بريدك الإلكتروني ✓' : 'Email Verified ✓',
              body:
                lang === 'ar'
                  ? 'أكمل اسمك لحفظ حسابك والبدء في الطلب.'
                  : 'Complete your name to finish activating your account.',
            });
            setTimeout(() => setLiveNotification(null), 5000);
          } else {
            setLiveNotification({
              title: lang === 'ar' ? 'تعذر التحقق من الرابط' : 'Verification Link Invalid',
              body:
                data?.error ||
                (lang === 'ar'
                  ? 'انتهت صلاحية رابط التحقق أو تم استخدامه مسبقاً.'
                  : 'This magic link has expired or was already used.'),
            });
            setTimeout(() => setLiveNotification(null), 6000);
          }
        } catch {
          // ignore transient network failure
        }
      })();
    } catch {
      // ignore URL parsing error
    }
  }, [lang]);

  // Direct link from Web Push / Email new order notification (/merchant-orders or ?portal=merchant&tab=orders)
  // Opens the login-protected Restaurant Orders Dashboard directly on the new orders list.
  useEffect(() => {
    try {
      const path = window.location.pathname.replace(/\/+$/, '');
      const params = new URLSearchParams(window.location.search);
      const isMerchantOrdersLink =
        path === '/merchant-orders' ||
        params.get('portal') === 'merchant';
      if (isMerchantOrdersLink) {
        setMerchantInitialTab('live_orders');
        if (isMerchantAuthenticated || isMasterFounder) {
          setViewMode('merchant');
        } else {
          setIsAuthModalOpen(true);
        }
      }
    } catch {
      // ignore URL parsing error
    }
  }, [isMasterFounder, isMerchantAuthenticated]);

  // Auto-authenticate master founders & keep active Partner Portal store synced live with Admin changes
  useEffect(() => {
    if (isMasterFounder && viewMode === 'merchant' && !isMerchantAuthenticated) {
      setIsMerchantAuthenticated(true);
    }

    if (merchantPartners.length === 0) return;

    if (isMasterFounder) {
      const currentExists = authenticatedMerchant
        ? merchantPartners.find((m) => m.id === authenticatedMerchant.merchantId)
        : undefined;

      if (!authenticatedMerchant || authenticatedMerchant.merchantId === 'merchant-master' || !currentExists) {
        const firstStore = merchantPartners[0];
        if (!authenticatedMerchant || authenticatedMerchant.merchantId !== firstStore.id) {
          setAuthenticatedMerchant({
            merchantId: firstStore.id,
            username: firstStore.username || firstStore.id.replace(/^merchant-/, ''),
            name: firstStore.name,
            nameAr: firstStore.nameAr,
            phone: firstStore.phone || '+971500000000',
            disabled: Boolean(firstStore.disabled),
            failedAttempts: 0,
            lockedUntil: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      } else if (
        currentExists.name !== authenticatedMerchant.name ||
        currentExists.nameAr !== authenticatedMerchant.nameAr ||
        Boolean(currentExists.disabled) !== Boolean(authenticatedMerchant.disabled)
      ) {
        setAuthenticatedMerchant((prev) =>
          prev
            ? {
                ...prev,
                name: currentExists.name,
                nameAr: currentExists.nameAr,
                phone: currentExists.phone || prev.phone,
                disabled: Boolean(currentExists.disabled),
              }
            : prev
        );
      }
    } else if (authenticatedMerchant) {
      const livePartner = merchantPartners.find((m) => m.id === authenticatedMerchant.merchantId);
      if (
        livePartner &&
        (livePartner.name !== authenticatedMerchant.name ||
          livePartner.nameAr !== authenticatedMerchant.nameAr ||
          Boolean(livePartner.disabled) !== Boolean(authenticatedMerchant.disabled))
      ) {
        setAuthenticatedMerchant((prev) =>
          prev
            ? {
                ...prev,
                name: livePartner.name,
                nameAr: livePartner.nameAr,
                phone: livePartner.phone || prev.phone,
                disabled: Boolean(livePartner.disabled),
              }
            : prev
        );
      }
    }
  }, [isMasterFounder, viewMode, isMerchantAuthenticated, authenticatedMerchant, merchantPartners]);

  const t = translations[lang];

  // Sync HTML dir and lang attributes on language change
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' || lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  // Reactive Firestore Live Stream for Surplus Items, Partner Merchants, and Platform Settings
  useEffect(() => {
    let active = true;
    const mergeCatalogSources = (liveItems: SurplusItem[]) => {
      let customLocal: SurplusItem[] = [];
      try {
        const raw = localStorage.getItem('flaster_custom_surplus_items');
        if (raw) {
          customLocal = JSON.parse(raw);
        }
      } catch {
        // ignore
      }
      const map = new Map<string, SurplusItem>();
      // Recently published items in this session take highest precedence so Firestore snapshots never wipe them out
      recentlyAddedItemsRef.current.forEach((it) => map.set(it.id, it));
      customLocal.forEach((it) => {
        if (!map.has(it.id)) map.set(it.id, it);
      });
      publicCatalogItemsRef.current.forEach((it) => {
        if (!map.has(it.id)) map.set(it.id, it);
      });
      liveItems.forEach((it) => {
        if (!map.has(it.id)) map.set(it.id, it);
      });
      return Array.from(map.values());
    };

    const latestFirestoreItemsRef = { current: [] as SurplusItem[] };

    fetch('/api/orders/public-catalog')
      .then((res) => res.json())
      .then((data) => {
        if (active && data.success && Array.isArray(data.items) && data.items.length > 0) {
          publicCatalogItemsRef.current = data.items as SurplusItem[];
          setItems(mergeCatalogSources(latestFirestoreItemsRef.current));
        }
      })
      .catch(() => {
        // Non-blocking fallback
      });

    const unsubscribeItems = subscribeToSurplusItems((liveItems) => {
      latestFirestoreItemsRef.current = liveItems;
      setItems(mergeCatalogSources(liveItems));
    });
    const unsubscribeMerchants = subscribeToMerchantPartners((liveMerchants) => {
      setMerchantPartners(liveMerchants);
    });
    const unsubscribeSettings = subscribeToPlatformSettings((liveSettings) => {
      setPlatformSettings(liveSettings);
      if (liveSettings.defaultCommissionPercent !== undefined) {
        setPlatformCommissionRate(liveSettings.defaultCommissionPercent);
      }
    });
    return () => {
      active = false;
      unsubscribeItems();
      unsubscribeMerchants();
      unsubscribeSettings();
    };
  }, []);

  // Admin-only live subscription to Monthly Commission Invoices in Firestore + server API merge
  useEffect(() => {
    if (!isMasterFounder && viewMode !== 'admin') {
      setMonthlyInvoices([]);
      return;
    }
    let active = true;
    const unsubscribeInvoices = subscribeToMonthlyInvoices((liveInvoices) => {
      if (!active) return;
      setMonthlyInvoices((prev) => {
        const map = new Map<string, MonthlyInvoiceRecord>();
        prev.forEach((inv) => map.set(inv.id, inv));
        liveInvoices.forEach((inv) => map.set(inv.id, inv));
        return Array.from(map.values());
      });
    });

    void (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/finance/monthly-invoices', { headers });
        const data = await res.json();
        if (active && res.ok && data.success && Array.isArray(data.invoices)) {
          setMonthlyInvoices((prev) => {
            const map = new Map<string, MonthlyInvoiceRecord>();
            prev.forEach((inv) => map.set(inv.id, inv));
            (data.invoices as MonthlyInvoiceRecord[]).forEach((inv) => map.set(inv.id, inv));
            return Array.from(map.values());
          });
        }
      } catch {
        // Non-blocking fallback
      }
    })();

    return () => {
      active = false;
      unsubscribeInvoices();
    };
  }, [isMasterFounder, viewMode]);

  const handleSaveMonthlyInvoice = async (record: MonthlyInvoiceRecord): Promise<boolean> => {
    setMonthlyInvoices((prev) => {
      const next = prev.filter((i) => i.id !== record.id);
      return [record, ...next];
    });
    const firestoreSaved = await saveMonthlyInvoiceToFirestore(record);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/finance/monthly-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(record),
      });
      return res.ok || firestoreSaved;
    } catch {
      return firestoreSaved;
    }
  };

  const refreshRegionsAndCategories = React.useCallback(() => {
    fetch('/api/regions')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.regions)) {
          setRegions(data.regions);
        }
      })
      .catch((err) => {
        console.warn('[App] Regions fetch failed:', err instanceof Error ? err.message : err);
      });

    fetch('/api/categories')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      })
      .catch((err) => {
        console.warn('[App] Categories fetch failed:', err instanceof Error ? err.message : err);
      });
  }, []);

  // Fetch dynamic regions and categories from database API
  useEffect(() => {
    refreshRegionsAndCategories();
  }, [refreshRegionsAndCategories]);

  // Real-time Order Synchronization across Customer, Merchant Kitchen, and Admin views
  useEffect(() => {
    let isMounted = true;
    const customerKey = customerProfile?.id || currentUser?.uid;

    // Signed-out consumer view must never retain or display a previous account's orders
    if (viewMode === 'consumer' && !customerKey) {
      setOrders([]);
      return;
    }

    const syncOrders = async () => {
      const serverOrders = await fetchOrdersFromBackend(customerKey);
      if (!isMounted) return;

      const sorted = [...serverOrders].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );

      // Always replace strictly with the active account/store's authoritative server orders
      // so signing out or switching from Account A -> Account B never leaks Account A's orders
      setOrders(sorted);
    };

    void syncOrders();
    const intervalId = setInterval(syncOrders, 4000);
    const handleFocus = () => void syncOrders();
    window.addEventListener('focus', handleFocus);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [customerProfile?.id, currentUser?.uid, viewMode, isMerchantAuthenticated, authenticatedMerchant?.merchantId]);

  // Permanently sync & persist customer loyalty wallet via Firestore /wallets/{uid} + localStorage mirror
  useEffect(() => {
    const customerUid = currentUser?.uid || customerProfile?.id;
    if (!customerUid || customerUid === 'guest') {
      setLoyaltyPoints(0);
      setCustomerWalletSnapshot(null);
      return;
    }

    const cacheKey = `flaster_wallet_v2_${customerUid}`;
    let cachedWallet: PersistedCustomerWallet | null = null;
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedCustomerWallet;
        if (typeof parsed.availablePoints === 'number') {
          cachedWallet = parsed;
          setCustomerWalletSnapshot(parsed);
          setLoyaltyPoints(parsed.availablePoints);
        }
      }
    } catch {
      // ignore localStorage errors
    }

    let initializedInFirestore = false;
    const unsubscribeWallet = subscribeToCustomerWalletFull(customerUid, (liveWallet) => {
      if (liveWallet) {
        setCustomerWalletSnapshot(liveWallet);
        setLoyaltyPoints(liveWallet.availablePoints);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(liveWallet));
        } catch {
          // ignore
        }
        return;
      }

      // First-ever visit for this signed-in user: create permanent Firestore wallet ONCE with 90 welcome points
      if (!initializedInFirestore && currentUser && currentUser.uid === customerUid) {
        initializedInFirestore = true;
        const nowIso = new Date().toISOString();
        const expiryIso = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
        const initialPoints = cachedWallet ? Math.min(125, Math.max(90, cachedWallet.availablePoints)) : 90;
        const bootstrapWallet: PersistedCustomerWallet = {
          customerId: customerUid,
          customerName: customerProfile?.name || currentUser.displayName || undefined,
          availablePoints: initialPoints,
          totalEarnedPoints: cachedWallet?.totalEarnedPoints ?? initialPoints,
          totalRedeemedPoints: cachedWallet?.totalRedeemedPoints ?? 0,
          totalExpiredPoints: cachedWallet?.totalExpiredPoints ?? 0,
          welcomeBonusClaimed: true,
          completedOrdersCount: cachedWallet?.completedOrdersCount ?? 0,
          claimedSocialPages: cachedWallet?.claimedSocialPages ?? [],
          lastDailyLoginDate: cachedWallet?.lastDailyLoginDate,
          nextExpirationDate: cachedWallet?.nextExpirationDate || expiryIso,
          updatedAt: nowIso,
        };
        setCustomerWalletSnapshot(bootstrapWallet);
        setLoyaltyPoints(initialPoints);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(bootstrapWallet));
        } catch {
          // ignore
        }
        void saveCustomerWalletToFirestore(bootstrapWallet);
        void saveLoyaltyTransactionToFirestore({
          id: `TXN-WELCOME-${customerUid.slice(0, 24)}`,
          customerId: customerUid,
          type: 'welcome_bonus',
          points: 90,
          equivalentFils: 90,
          equivalentAed: 0.9,
          note: 'نقاط ترحيبية عند الانضمام إلى فلاستر',
          status: 'COMPLETED',
          createdAt: nowIso,
          expiryDate: expiryIso,
        });
      }
    });

    return () => {
      unsubscribeWallet();
    };
  }, [currentUser, customerProfile?.id, customerProfile?.name]);

  const handleLoyaltyPointsUpdated = React.useCallback((newPts: number) => {
    setLoyaltyPoints((prev) => (prev === newPts ? prev : newPts));
    setCustomerProfile((prev) =>
      prev && prev.loyaltyPoints !== newPts ? { ...prev, loyaltyPoints: newPts } : prev
    );
  }, []);

  // Helper to apply and persist any loyalty points delta (order earn / redeem / refund) to Firestore + localStorage
  const persistLoyaltyPointsDelta = (
    deltaPoints: number,
    txnType: string,
    note: string,
    relatedOrderId?: string
  ) => {
    const customerUid = currentUser?.uid || customerProfile?.id;
    const nextPoints = Math.max(0, loyaltyPoints + deltaPoints);
    setLoyaltyPoints(nextPoints);
    setCustomerProfile((prev) => (prev ? { ...prev, loyaltyPoints: nextPoints } : prev));

    if (!customerUid || customerUid === 'guest') return;
    const nowIso = new Date().toISOString();
    const expiryIso = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
    const base = customerWalletSnapshot;
    const updatedWallet: PersistedCustomerWallet = {
      customerId: customerUid,
      customerName: customerProfile?.name || currentUser?.displayName || base?.customerName,
      availablePoints: nextPoints,
      totalEarnedPoints: (base?.totalEarnedPoints ?? loyaltyPoints) + (deltaPoints > 0 ? deltaPoints : 0),
      totalRedeemedPoints: (base?.totalRedeemedPoints ?? 0) + (deltaPoints < 0 ? Math.abs(deltaPoints) : 0),
      totalExpiredPoints: base?.totalExpiredPoints ?? 0,
      welcomeBonusClaimed: base?.welcomeBonusClaimed ?? true,
      completedOrdersCount: (base?.completedOrdersCount ?? 0) + (txnType === 'order_completion' ? 1 : 0),
      claimedSocialPages: base?.claimedSocialPages ?? [],
      lastDailyLoginDate: base?.lastDailyLoginDate,
      nextExpirationDate: base?.nextExpirationDate || expiryIso,
      updatedAt: nowIso,
    };

    setCustomerWalletSnapshot(updatedWallet);
    try {
      localStorage.setItem(`flaster_wallet_v2_${customerUid}`, JSON.stringify(updatedWallet));
    } catch {
      // ignore
    }
    void saveCustomerWalletToFirestore(updatedWallet);
    void saveLoyaltyTransactionToFirestore({
      id: `TXN-${txnType.toUpperCase()}-${Date.now()}`,
      customerId: customerUid,
      type: txnType,
      points: deltaPoints,
      equivalentFils: deltaPoints,
      equivalentAed: Number((deltaPoints / 100).toFixed(2)),
      note,
      relatedOrderId,
      status: 'COMPLETED',
      createdAt: nowIso,
      expiryDate: deltaPoints > 0 ? expiryIso : undefined,
    });
  };

  // Favorite toggle handler
  const handleToggleFavorite = (itemId: string) => {
    setFavorites((prev) => {
      const exists = prev.includes(itemId);
      const next = exists ? prev.filter((id) => id !== itemId) : [...prev, itemId];
      setLiveNotification({
        title: exists 
          ? (lang === 'ar' ? 'تمت الإزالة من المفضلة' : 'Removed from favorites')
          : (lang === 'ar' ? 'تمت الإضافة للمفضلة ❤️' : 'Added to favorites ❤️'),
        body: exists 
          ? (lang === 'ar' ? 'يمكنك دائماً استكشاف وحفظ المطاعم من جديد' : 'Explore surplus deals anytime')
          : (lang === 'ar' ? 'ستصلك عروض الفائض اللحظية من هذا المطعم' : 'You will see live drops from this kitchen')
      });
      setTimeout(() => setLiveNotification(null), 3500);
      return next;
    });
  };

  // Cart calculations (includes blended customer item price transparently)
  const cartCount = cartItems.reduce((acc, ci) => acc + ci.quantity, 0);
  const cartTotal = cartItems.reduce(
    (acc, ci) => acc + getCustomerItemPriceAed(ci.item.discountedPrice) * ci.quantity,
    0
  );

  // Select item helper that tracks restaurant_viewed & item_viewed analytics
  const handleSelectItemWithAnalytics = (item: SurplusItem) => {
    setSelectedItem(item);
    const visitorId = currentUser?.uid || customerProfile?.id;
    trackAnalyticsEvent('item_viewed', {
      visitorId,
      itemId: item.id,
      itemTitle: item.title.en || item.title.ar,
      merchantId: item.merchant.id,
      merchantName: item.merchant.name || item.merchant.nameAr,
    });
    if (item.merchant.id || item.merchant.name) {
      trackAnalyticsEvent('restaurant_viewed', {
        visitorId,
        merchantId: item.merchant.id || item.merchant.name,
        merchantName: item.merchant.nameAr || item.merchant.name,
      });
    }
  };

  // Quick Add Item
  const handleQuickAdd = (item: SurplusItem) => {
    if (isItemStoreClosed(item)) {
      setLiveNotification({
        title: lang === 'ar' ? 'المتجر مغلق حالياً' : 'Store Currently Closed',
        body: lang === 'ar'
          ? 'عذراً، هذا المتجر مغلق حالياً ولا يستقبل طلبات جديدة.'
          : 'Sorry, this store is currently closed and not accepting orders.',
      });
      setTimeout(() => setLiveNotification(null), 4000);
      return;
    }
    trackAnalyticsEvent('add_to_cart', {
      visitorId: currentUser?.uid || customerProfile?.id,
      itemId: item.id,
      itemTitle: item.title.en || item.title.ar,
      merchantId: item.merchant.id,
      merchantName: item.merchant.name || item.merchant.nameAr,
    });
    setCartItems((prev) => {
      const existing = prev.find((ci) => ci.item.id === item.id);
      if (existing) {
        return prev.map((ci) =>
          ci.item.id === item.id ? { ...ci, quantity: ci.quantity + 1 } : ci
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
    setIsCartOpen(true);
  };

  // Add with specific quantity from Modal
  const handleAddToCartWithQty = (item: SurplusItem, quantity: number) => {
    if (isItemStoreClosed(item)) {
      setLiveNotification({
        title: lang === 'ar' ? 'المتجر مغلق حالياً' : 'Store Currently Closed',
        body: lang === 'ar'
          ? 'عذراً، هذا المتجر مغلق حالياً ولا يستقبل طلبات جديدة.'
          : 'Sorry, this store is currently closed and not accepting orders.',
      });
      setTimeout(() => setLiveNotification(null), 4000);
      return;
    }
    trackAnalyticsEvent('add_to_cart', {
      visitorId: currentUser?.uid || customerProfile?.id,
      itemId: item.id,
      itemTitle: item.title.en || item.title.ar,
      merchantId: item.merchant.id,
      merchantName: item.merchant.name || item.merchant.nameAr,
    });
    setCartItems((prev) => {
      const existing = prev.find((ci) => ci.item.id === item.id);
      if (existing) {
        return prev.map((ci) =>
          ci.item.id === item.id ? { ...ci, quantity: ci.quantity + quantity } : ci
        );
      }
      return [...prev, { item, quantity }];
    });
    setSelectedItem(null);
    setIsCartOpen(true);
  };

  const isCustomerVerified = Boolean(
    customerProfile?.phone &&
      customerProfile.phone.replace(/\D/g, '').length >= 7 &&
      (customerProfile?.emailVerified ||
        Boolean(customerProfile?.verificationProof) ||
        (currentUser && !currentUser.isAnonymous && currentUser.email))
  );

  // Initiate Direct Checkout from modal or map (Blocked until phone or fallback email is verified)
  const handleInitiateDirectCheckout = (item: SurplusItem, quantity: number = 1) => {
    if (isItemStoreClosed(item)) {
      setLiveNotification({
        title: lang === 'ar' ? 'المتجر مغلق حالياً' : 'Store Currently Closed',
        body: lang === 'ar'
          ? 'عذراً، هذا المتجر مغلق حالياً ولا يستقبل طلبات جديدة.'
          : 'Sorry, this store is currently closed and not accepting orders.',
      });
      setTimeout(() => setLiveNotification(null), 4000);
      return;
    }
    trackAnalyticsEvent('checkout_started', {
      visitorId: currentUser?.uid || customerProfile?.id,
      merchantId: item.merchant.id,
      merchantName: item.merchant.name || item.merchant.nameAr,
      itemId: item.id,
    });
    if (!isCustomerVerified) {
      setPendingCheckoutAfterAuth([{ item, quantity }]);
      setSelectedItem(null);
      setAuthRequiredForCheckout(true);
      setIsCustomerAuthOpen(true);
      return;
    }
    setCheckoutItems([{ item, quantity }]);
    setSelectedItem(null);
    setIsPaymentOpen(true);
  };

  // Initiate Checkout for Cart (Blocked until phone or fallback email is verified)
  const handleInitiateCartCheckout = () => {
    if (cartItems.length === 0) return;
    trackAnalyticsEvent('checkout_started', {
      visitorId: currentUser?.uid || customerProfile?.id,
      merchantId: cartItems[0]?.item.merchant.id,
      merchantName: cartItems[0]?.item.merchant.name || cartItems[0]?.item.merchant.nameAr,
    });
    if (!isCustomerVerified) {
      setPendingCheckoutAfterAuth(cartItems);
      setIsCartOpen(false);
      setAuthRequiredForCheckout(true);
      setIsCustomerAuthOpen(true);
      return;
    }
    setCheckoutItems(cartItems);
    setIsCartOpen(false);
    setIsPaymentOpen(true);
  };

  // Loud Annoying Phone Ring / Alarm for Merchant Order Notification
  const playOrderNotificationAlarm = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const playBeepCycle = (startTime: number) => {
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'square';
        osc1.frequency.setValueAtTime(880, startTime);
        osc1.frequency.setValueAtTime(1174.66, startTime + 0.1);
        gain1.gain.setValueAtTime(0.4, startTime);
        gain1.gain.exponentialRampToValueAtTime(0.01, startTime + 0.25);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(startTime);
        osc1.stop(startTime + 0.25);

        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'square';
        osc2.frequency.setValueAtTime(880, startTime + 0.3);
        osc2.frequency.setValueAtTime(1174.66, startTime + 0.4);
        gain2.gain.setValueAtTime(0.4, startTime + 0.3);
        gain2.gain.exponentialRampToValueAtTime(0.01, startTime + 0.55);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(startTime + 0.3);
        osc2.stop(startTime + 0.55);
      };
      const now = ctx.currentTime;
      playBeepCycle(now);
      playBeepCycle(now + 0.7);
      playBeepCycle(now + 1.4);
    } catch {
      // Audio autoplay policy fallback
    }
  };

  // Core Order Creation & Notification Helper (used both for direct completion and hosted payment return URL)
  const completeOrderCreation = async (
    itemsForOrder: { item: SurplusItem; quantity: number }[],
    details: {
      fulfillmentType: 'pickup' | 'delivery';
      customerName: string;
      customerPhone: string;
      deliveryAddress?: string;
      paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash';
      pointsRedeemed?: number;
      pointsDiscountAed?: number;
      paymentTransactionId?: string;
      paymentStatus?: Order['paymentStatus'];
      paymentGateway?: string;
    }
  ): Promise<{ success: boolean; error?: string }> => {
    if (itemsForOrder.length === 0) {
      return {
        success: false,
        error: lang === 'ar' ? 'السلة فارغة، يرجى اختيار صنف أولاً.' : 'No items selected for order.',
      };
    }

    const customerUid = currentUser?.uid || customerProfile?.id || 'customer-rak-demo';
    const firstItem = itemsForOrder[0]?.item;
    const matchedOrderPartner = merchantPartners.find(
      (m) =>
        (firstItem?.merchant.id && m.id === firstItem.merchant.id) ||
        (firstItem?.merchant.name && m.name.toLowerCase() === firstItem.merchant.name.toLowerCase()) ||
        (firstItem?.merchant.nameAr && m.nameAr === firstItem.merchant.nameAr)
    );
    const primaryMerchantId =
      firstItem?.merchant.id || matchedOrderPartner?.id || '';
    if (!primaryMerchantId) {
      return {
        success: false,
        error:
          lang === 'ar'
            ? 'تعذر تحديد المطعم لهذا الصنف. يرجى تحديث الصفحة والمحاولة مجدداً.'
            : 'Could not identify the restaurant for this item. Please refresh and try again.',
      };
    }

    const isRestaurantDelivery =
      details.fulfillmentType === 'delivery' &&
      Boolean(matchedOrderPartner?.offersDelivery || firstItem?.merchant.offersDelivery);
    const resolvedFulfillment: 'pickup' | 'delivery' = isRestaurantDelivery ? 'delivery' : 'pickup';
    const resolvedDeliveryFeeFils = isRestaurantDelivery
      ? Math.max(0, Math.round(matchedOrderPartner?.deliveryFeeFils ?? firstItem?.merchant.deliveryFeeFils ?? 0))
      : 0;

    // Submit authoritative order to backend endpoint (/api/orders/create) — Pay at Restaurant (Pickup or Optional Restaurant-Own Delivery)
    const serverRes = await submitOrderToBackend({
      customerId: customerUid,
      customerName: details.customerName,
      customerPhone: details.customerPhone,
      customerEmail: customerProfile?.email || currentUser?.email || undefined,
      verificationProof: customerProfile?.verificationProof,
      merchantId: primaryMerchantId,
      items: itemsForOrder.map((ci) => ({
        itemId: ci.item.id,
        quantity: ci.quantity,
      })),
      fulfillmentType: resolvedFulfillment,
      deliveryAddress: isRestaurantDelivery ? details.deliveryAddress?.trim() : undefined,
      paymentMethod: 'pickup_cash',
      paymentStatus: 'pay_at_pickup',
      paymentGateway: 'Pay at Restaurant',
      pointsToRedeem: details.pointsRedeemed || 0,
    });

    if (serverRes.serverRejected) {
      if (serverRes.verificationRequired) {
        setPendingCheckoutAfterAuth(itemsForOrder);
        setIsPaymentOpen(false);
        setAuthRequiredForCheckout(true);
        setIsCustomerAuthOpen(true);
      }
      const errorText =
        serverRes.error ||
        (lang === 'ar'
          ? 'تعذر تأكيد الطلب من الخادم. يرجى التحقق من الكمية والنقاط والمحاولة مجدداً.'
          : 'Order could not be confirmed by the server. Please check stock and points.');
      setLiveNotification({
        title: lang === 'ar' ? '⚠️ تعذر إتمام الطلب' : '⚠️ Order Rejected by Server',
        body: errorText,
      });
      setTimeout(() => setLiveNotification(null), 5500);
      return { success: false, error: errorText };
    }

    const authoritativePointsRedeemed = serverRes.success
      ? (serverRes.pointsRedeemed ?? 0)
      : (details.pointsRedeemed || 0);
    if (authoritativePointsRedeemed > 0) {
      persistLoyaltyPointsDelta(
        -authoritativePointsRedeemed,
        'order_redemption',
        lang === 'ar'
          ? `استبدال ${authoritativePointsRedeemed} نقطة كخصم في الطلب`
          : `Redeemed ${authoritativePointsRedeemed} pts on order`,
        serverRes.orderId
      );
    }

    const fallback6Digit = Math.floor(100000 + Math.random() * 900000).toString();
    const backendOrderId = serverRes.success && serverRes.orderId
      ? serverRes.orderId
      : `ord-${Date.now()}-${itemsForOrder[0]?.item.id || 'box'}`;
    const rawServerCode =
      (serverRes.success && (serverRes.pickupCode || serverRes.code)) || fallback6Digit;
    const digitsOnly = String(rawServerCode).replace(/\D/g, '');
    const backendPickupCode =
      digitsOnly.length === 6 ? digitsOnly : fallback6Digit;

    const nextInvSeq = invoiceCounter;
    setInvoiceCounter((prev) => prev + itemsForOrder.length);

    const enrichOrderMerchantPhone = (ord: Order): Order => {
      const normalizedPickupCode =
        String(ord.pickupCode || ord.code || backendPickupCode).replace(/\D/g, '').length === 6
          ? String(ord.pickupCode || ord.code || backendPickupCode).replace(/\D/g, '')
          : backendPickupCode;
      const baseOrd: Order = {
        ...ord,
        code: normalizedPickupCode,
        pickupCode: normalizedPickupCode,
        fulfillmentType: ord.fulfillmentType || resolvedFulfillment,
        deliveryAddress:
          (ord.fulfillmentType || resolvedFulfillment) === 'delivery'
            ? ord.deliveryAddress || details.deliveryAddress?.trim()
            : undefined,
        deliveryFeeFils:
          typeof ord.deliveryFeeFils === 'number' ? ord.deliveryFeeFils : resolvedDeliveryFeeFils,
        deliveryFeeAed:
          typeof ord.deliveryFeeAed === 'number'
            ? ord.deliveryFeeAed
            : filsToAed(typeof ord.deliveryFeeFils === 'number' ? ord.deliveryFeeFils : resolvedDeliveryFeeFils),
        paymentMethod: 'pickup_cash',
        paymentStatus: 'pay_at_pickup',
        paymentGateway: 'Pay at Restaurant',
      };
      if (baseOrd.item?.merchant?.phone) return baseOrd;
      const matchedPartner = merchantPartners.find(
        (m) =>
          (baseOrd.item?.merchant?.id && m.id === baseOrd.item.merchant.id) ||
          m.name === baseOrd.item?.merchant?.name ||
          m.nameAr === baseOrd.item?.merchant?.nameAr
      );
      if (!matchedPartner?.phone) return baseOrd;
      return {
        ...baseOrd,
        item: {
          ...baseOrd.item,
          merchant: {
            ...baseOrd.item.merchant,
            phone: matchedPartner.phone,
          },
        },
      };
    };

    const newOrders: Order[] =
      serverRes.success && serverRes.order && itemsForOrder.length === 1
        ? [enrichOrderMerchantPhone(serverRes.order)]
        : itemsForOrder.map((ci, idx) => {
            const subtotalFils =
              idx === 0 && serverRes.success && typeof serverRes.subtotalFils === 'number'
                ? serverRes.subtotalFils
                : aedToFils(ci.item.discountedPrice) * ci.quantity;
            const serviceFeeFils =
              idx === 0 && serverRes.success && typeof serverRes.serviceFeeFils === 'number'
                ? serverRes.serviceFeeFils
                : CUSTOMER_SERVICE_FEE_FILS * Math.max(1, ci.quantity);
            const deliveryFeeFils = idx === 0 ? resolvedDeliveryFeeFils : 0;
            const discountFils =
              idx === 0
                ? serverRes.success && typeof serverRes.pointsDiscountFils === 'number'
                  ? serverRes.pointsDiscountFils
                  : aedToFils(details.pointsDiscountAed || 0)
                : 0;
            const finalPaidFils =
              idx === 0 && serverRes.success && typeof serverRes.totalFils === 'number'
                ? serverRes.totalFils
                : Math.max(0, subtotalFils + serviceFeeFils + deliveryFeeFils - discountFils);
            const finalPaid = filsToAed(finalPaidFils);
            const seqNum = nextInvSeq + idx;
            const formattedInv =
              (idx === 0 && serverRes.success && serverRes.invoiceNumber) ||
              formatSequentialInvoiceNumber(seqNum);

            const matchedPartner = merchantPartners.find(
              (m) =>
                (ci.item.merchant.id && m.id === ci.item.merchant.id) ||
                m.name === ci.item.merchant.name ||
                m.nameAr === ci.item.merchant.nameAr
            );
            // Commission model: strictly on food subtotal only (never on delivery fee)
            const frozenCommissionPercent =
              matchedPartner?.commissionPercent ?? platformSettings.defaultCommissionPercent;
            const frozenCommissionFils = Math.round((subtotalFils * frozenCommissionPercent) / 100);
            const frozenMerchantEarningsFils = Math.max(0, subtotalFils - frozenCommissionFils);

            const enrichedItem: SurplusItem = {
              ...ci.item,
              merchant: {
                ...ci.item.merchant,
                id: ci.item.merchant.id || matchedPartner?.id || primaryMerchantId,
                phone: ci.item.merchant.phone || matchedPartner?.phone,
              },
            };

            const newOrderObj: Order = {
              id: idx === 0 ? backendOrderId : `${backendOrderId}-${idx}`,
              code: backendPickupCode,
              pickupCode: backendPickupCode,
              invoiceSequence: seqNum,
              invoiceNumber: formattedInv,
              receiptNumber: formattedInv,
              subtotalFils,
              serviceFeeFils,
              deliveryFeeFils,
              pointsDiscountFils: discountFils,
              totalFils: finalPaidFils,
              commissionPercentAtOrder: frozenCommissionPercent,
              platformCommissionFils: frozenCommissionFils,
              merchantEarningsFils: frozenMerchantEarningsFils,
              item: enrichedItem,
              quantity: ci.quantity,
              totalAed: finalPaid,
              serviceFeeAed: filsToAed(serviceFeeFils),
              deliveryFeeAed: filsToAed(deliveryFeeFils),
              pointsDiscountAed: filsToAed(discountFils),
              pointsRedeemed: idx === 0 ? authoritativePointsRedeemed : 0,
              refundStatus: 'none',
              co2SavedKg: Number((ci.item.co2SavedKg * ci.quantity).toFixed(1)),
              createdAt: new Date().toISOString(),
              pickupStart: ci.item.pickupStart,
              pickupEnd: ci.item.pickupEnd,
              pickupDate: ci.item.pickupDate,
              status: 'active',
              workflowStatus: 'placed',
              fulfillmentType: resolvedFulfillment,
              deliveryAddress: isRestaurantDelivery ? details.deliveryAddress?.trim() : undefined,
              customerId: customerUid,
              customerName: details.customerName,
              customerPhone: details.customerPhone,
              paymentMethod: 'pickup_cash',
              paymentStatus: 'pay_at_pickup',
              paymentGateway: 'Pay at Restaurant',
            };

            return newOrderObj;
          });

    newOrders.forEach((ord) => {
      void saveOrderToFirestore(ord, customerUid);
      void saveTransactionLedgerToFirestore(ord, customerUid);
    });

    trackAnalyticsEvent('order_placed', {
      visitorId: customerUid,
      merchantId: primaryMerchantId,
      merchantName: firstItem?.merchant.nameAr || firstItem?.merchant.name,
      itemId: firstItem?.id,
      itemTitle: firstItem?.title.en || firstItem?.title.ar,
    });

    // Decrement stock for each
    setItems((prev) =>
      prev.map((item) => {
        const inOrder = itemsForOrder.find((ci) => ci.item.id === item.id);
        if (inOrder) {
          return { ...item, stockRemaining: Math.max(0, item.stockRemaining - inOrder.quantity) };
        }
        return item;
      })
    );

    // Remove purchased items from cart if present
    setCartItems((prev) =>
      prev.filter((ci) => !itemsForOrder.some((b) => b.item.id === ci.item.id))
    );

    setOrders((prev) => {
      const existingIds = new Set(prev.map((o) => o.id));
      return [...newOrders.filter((o) => !existingIds.has(o.id)), ...prev];
    });
    
    // Play loud annoying order alarm for the merchant / cafe owner
    playOrderNotificationAlarm();

    setIsPaymentOpen(false);
    if (newOrders[0]) {
      setReceiptOrder(newOrders[0]);
      setIsReceiptModalOpen(true);
    } else {
      setIsOrdersOpen(true);
    }

    // Live in-app toast
    setLiveNotification({
      title: lang === 'ar' ? '🧾 تم تأكيد طلبك وإصدار فاتورة الشراء!' : '🧾 Order Confirmed & Invoice Ready!',
      body: lang === 'ar'
        ? `تم إشعار ${itemsForOrder[0]?.item.merchant.nameAr || 'المطعم'} بالطلب. احتفظ بصورة الفاتورة وأبرزها للمطعم عند الاستلام.`
        : `Store notified immediately. Save your purchase invoice and show it to the restaurant upon collection.`
    });
    setTimeout(() => setLiveNotification(null), 5500);

    try {
      confetti({
        particleCount: 110,
        spread: 80,
        origin: { y: 0.5 }
      });
    } catch {
      // safe fallback
    }
    return { success: true };
  };

  // Payment Success Execution from Modal
  const handlePaymentSuccess = async (details: {
    fulfillmentType: 'pickup' | 'delivery';
    customerName: string;
    customerPhone: string;
    deliveryAddress?: string;
    paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash';
    pointsRedeemed?: number;
    pointsDiscountAed?: number;
    paymentTransactionId?: string;
    paymentStatus?: Order['paymentStatus'];
    paymentGateway?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    return completeOrderCreation(checkoutItems, details);
  };

  // Update Order Workflow Status (placed -> accepted -> ready -> completed | cancelled)
  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderWorkflowStatus | 'collected' | 'new'
  ) => {
    const previousOrder = orders.find((o) => o.id === orderId);
    const isCompleting = status === 'completed' || status === 'collected';
    const mappedWorkflow: OrderWorkflowStatus =
      status === 'collected' ? 'completed' : status === 'new' ? 'placed' : status;

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              workflowStatus: mappedWorkflow,
              status: isCompleting ? 'collected' : status === 'cancelled' ? 'cancelled' : o.status
            }
          : o
      )
    );

    let serverStatus:
      | 'placed'
      | 'accepted'
      | 'preparing'
      | 'ready_for_pickup'
      | 'out_for_delivery'
      | 'completed'
      | 'cancelled'
      | null = null;
    if (status === 'placed' || status === 'new') serverStatus = 'placed';
    else if (status === 'accepted') serverStatus = 'accepted';
    else if (status === 'preparing') serverStatus = 'preparing';
    else if (status === 'ready') serverStatus = 'ready_for_pickup';
    else if (status === 'out_for_delivery') serverStatus = 'out_for_delivery';
    else if (status === 'completed' || status === 'collected' || status === 'picked_up' || status === 'delivered') serverStatus = 'completed';
    else if (status === 'cancelled') serverStatus = 'cancelled';

    if (serverStatus) {
      const res = await updateOrderStatusOnBackend({
        orderId,
        newStatus: serverStatus,
        updatedBy: 'merchant_kitchen'
      });
      if (res.serverRejected && previousOrder) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? previousOrder : o)));
        setLiveNotification({
          title: lang === 'ar' ? '⚠️ تعذر تحديث حالة الطلب' : '⚠️ Status Update Rejected',
          body: res.error || (lang === 'ar' ? 'انتقال الحالة غير مصرح به.' : 'Unauthorized status transition.'),
        });
        setTimeout(() => setLiveNotification(null), 4500);
      } else {
        void updateTransactionLedgerStatusInFirestore(
          orderId,
          isCompleting ? 'completed' : status === 'cancelled' ? 'cancelled' : 'active'
        );
      }
    }
  };

  // Update Cart Quantity
  const handleUpdateCartQuantity = (itemId: string, newQty: number) => {
    if (newQty <= 0) {
      setCartItems((prev) => prev.filter((ci) => ci.item.id !== itemId));
    } else {
      setCartItems((prev) =>
        prev.map((ci) => (ci.item.id === itemId ? { ...ci, quantity: newQty } : ci))
      );
    }
  };

  // Remove Item from Cart
  const handleRemoveFromCart = (itemId: string) => {
    setCartItems((prev) => prev.filter((ci) => ci.item.id !== itemId));
  };

  // Mark Order as Collected & Award 500 Welcome Bonus on First Completed Order (Step 2)
  const handleMarkOrderCollected = async (orderId: string, alreadyVerified: boolean = false) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    let bonusJustAwarded = false;

    if (!alreadyVerified && targetOrder?.pickupCode) {
      const res = await verifyPickupOnBackend({
        orderId,
        pickupCode: targetOrder.pickupCode,
        verifiedBy: 'store_counter'
      });
      if (res.serverRejected) {
        setLiveNotification({
          title: lang === 'ar' ? '⚠️ تعذر تأكيد الاستلام' : '⚠️ Pickup Verification Failed',
          body:
            res.error ||
            (lang === 'ar'
              ? 'يرجى التأكد من صلاحية البوابة وأن حالة الطلب جاهزة للاستلام.'
              : 'Please verify portal authorization and ensure order is ready for pickup.'),
        });
        setTimeout(() => setLiveNotification(null), 5000);
        return;
      }
      if (res.welcomeBonusAwarded) {
        bonusJustAwarded = true;
      }
      if (typeof res.newPointsBalance === 'number') {
        setLoyaltyPoints(res.newPointsBalance);
      }
    }

    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: 'collected', workflowStatus: 'completed' } : o))
    );
    void updateTransactionLedgerStatusInFirestore(orderId, 'completed');

    // Award +15 points on completed order and save permanently to Firestore + localStorage
    if (!firstOrderBonusClaimed && (customerProfile || currentUser)) {
      setFirstOrderBonusClaimed(true);
      if (!bonusJustAwarded) {
        persistLoyaltyPointsDelta(
          15,
          'order_completion',
          lang === 'ar' ? 'مكافأة إتمام واستلام الطلب (+15 نقطة)' : 'Completed order reward (+15 pts)',
          orderId
        );
      }
      setLiveNotification({
        title: lang === 'ar' ? '🎁 مبروك! ربحت 15 نقطة إضافية للطلب المكتمل!' : '🎁 15 Points Earned for Completed Order!',
        body: lang === 'ar'
          ? 'تمت إضافة 15 نقطة إلى محفظتك وحفظها في حسابك بنجاح!'
          : '15 loyalty points have been credited and saved to your wallet!'
      });
      setTimeout(() => setLiveNotification(null), 5500);
    }
  };

  // Merchant Portal Handlers (Synced live with Firestore items & backend catalog)
  const handleUpdateStock = (listingId: string, delta: number) => {
    setMerchantListings((prev) =>
      prev.map((item) =>
        item.id === listingId ? { ...item, stock: Math.max(0, item.stock + delta) } : item
      )
    );
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== listingId) return it;
        const updated = { ...it, stockRemaining: Math.max(0, it.stockRemaining + delta) };
        void saveSurplusItemToFirestore(updated);
        void registerCatalogItemOnBackend(updated);
        return updated;
      })
    );
  };

  const handleToggleStatus = (listingId: string) => {
    setPausedListingIds((prev) =>
      prev.includes(listingId) ? prev.filter((id) => id !== listingId) : [...prev, listingId]
    );
    setMerchantListings((prev) =>
      prev.map((item) => {
        if (item.id === listingId) {
          const nextStatus = item.status === 'paused' ? 'active' : 'paused';
          return { ...item, status: nextStatus };
        }
        return item;
      })
    );
  };

  // STEP 5: Server-Validated Refund Handler (Allowed ONLY before merchant accepts/prepares)
  const handleRefundOrder = async (orderId: string, reason: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;

    const currentStage = target.workflowStatus || (target.status === 'collected' ? 'completed' : 'placed');

    // Call server-side refund validator
    const serverRes = await requestOrderRefundOnBackend({
      orderId,
      reason,
      requestedBy: customerProfile?.phone || currentUser?.uid || 'customer'
    });

    // Enforce strict policy: allowed ONLY when placed / new (before merchant accepts)
    const isAllowedLocally = currentStage === 'placed' || currentStage === 'new';
    if (!serverRes.allowed || !isAllowedLocally) {
      setLiveNotification({
        title: lang === 'ar' ? '⚠️ تعذر إلغاء الطلب في هذه المرحلة' : '⚠️ Cancellation Not Allowed at This Stage',
        body:
          serverRes.error ||
          (lang === 'ar'
            ? 'يُسمح بإلغاء الطلب فقط قبل قبول المطعم له. لا يمكن الإلغاء بعد القبول أو التجهيز أو الاستلام.'
            : 'Order cancellation is only permitted before the restaurant accepts the order.')
      });
      setTimeout(() => setLiveNotification(null), 5500);
      return;
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === orderId) {
          return {
            ...o,
            status: 'cancelled',
            workflowStatus: 'cancelled',
            refundStatus: 'cancelled',
            refundReason: reason,
            refundedAt: new Date().toISOString()
          };
        }
        return o;
      })
    );
    void updateTransactionLedgerStatusInFirestore(orderId, 'cancelled');
    trackAnalyticsEvent('order_cancelled', {
      visitorId: currentUser?.uid || customerProfile?.id,
      merchantId: target.item?.merchant?.id,
      merchantName: target.item?.merchant?.nameAr || target.item?.merchant?.name,
    });

    if (target.pointsRedeemed && target.pointsRedeemed > 0) {
      persistLoyaltyPointsDelta(
        target.pointsRedeemed,
        'order_refund',
        lang === 'ar'
          ? `استرجاع ${target.pointsRedeemed} نقطة بعد إلغاء الطلب ${target.pickupCode || target.code}`
          : `Restored ${target.pointsRedeemed} pts for cancelled order ${target.pickupCode || target.code}`,
        orderId
      );
    }

    setLiveNotification({
      title: lang === 'ar' ? '✓ تم إلغاء الطلب بنجاح' : '✓ Order Cancelled Successfully',
      body: lang === 'ar' 
        ? `تم إلغاء الطلب ${target.pickupCode || target.code} قبل قبول المطعم وإرجاع أي نقاط ولاء مستبدلة إلى محفظتك فوراً.` 
        : `Order ${target.pickupCode || target.code} was cancelled before restaurant acceptance and any redeemed loyalty points were returned to your wallet.`
    });
    setTimeout(() => setLiveNotification(null), 4500);
  };

  // Customer Authentication Success — preserve saved points & resume pending checkout if gated
  const handleCustomerAuthSuccess = (profile: CustomerProfile) => {
    setCustomerProfile(profile);
    setLoyaltyPoints((prev) => Math.max(prev, profile.loyaltyPoints || 0));
    setIsCustomerAuthOpen(false);
    setAuthRequiredForCheckout(false);

    if (pendingCheckoutAfterAuth && pendingCheckoutAfterAuth.length > 0) {
      setCheckoutItems(pendingCheckoutAfterAuth);
      setPendingCheckoutAfterAuth(null);
      setIsPaymentOpen(true);
    }

    setLiveNotification({
      title: lang === 'ar' ? '🎉 تم التوثيق بنجاح!' : '🎉 Verified & Signed In!',
      body: lang === 'ar'
        ? 'تم توثيق حسابك بنجاح ويمكنك إتمام طلباتك الآن.'
        : 'Your account is verified and ready to place orders.'
    });
    setTimeout(() => setLiveNotification(null), 5000);
  };

  const handleViewModeChange = (targetMode: 'consumer' | 'merchant' | 'admin') => {
    if (targetMode === 'merchant') {
      if (isMerchantAuthenticated || isMasterFounder) {
        if (!isMerchantAuthenticated) {
          setIsMerchantAuthenticated(true);
        }
        if (!authenticatedMerchant && isMasterFounder) {
          setAuthenticatedMerchant({
            merchantId: merchantPartners[0]?.id || 'merchant-master',
            username: 'master_admin',
            name: merchantPartners[0]?.name || 'Master Founder',
            nameAr: merchantPartners[0]?.nameAr || 'المدير العام',
            phone: '+971500000000',
            disabled: false,
            failedAttempts: 0,
            lockedUntil: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
        setViewMode('merchant');
      } else {
        setIsAuthModalOpen(true);
      }
    } else if (targetMode === 'admin') {
      setViewMode('admin');
    } else {
      setViewMode('consumer');
    }
  };

  const handleAuthSuccess = (merchant?: MerchantAccountPublicInfo) => {
    setIsMerchantAuthenticated(true);
    if (merchant) {
      setAuthenticatedMerchant(merchant);
    }
    setIsAuthModalOpen(false);
    setViewMode('merchant');
  };

  const handleMerchantLogout = () => {
    clearPersistedPortalSessionToken();
    setPortalSessionToken(null);
    setIsMerchantAuthenticated(false);
    setAuthenticatedMerchant(null);
    setViewMode('consumer');
  };

  const handleAddMerchantListing = (newListingData: Omit<MerchantListing, 'id' | 'revenueAed'>) => {
    if (!newListingData.imageUrl || !newListingData.imageUrl.trim()) {
      setLiveNotification({
        title: lang === 'ar' ? '⚠️ صورة الصنف مطلوبة' : '⚠️ Product Photo Required',
        body:
          lang === 'ar'
            ? 'يرجى رفع صورة حقيقية لصنف الطعام من جهازك قبل النشر.'
            : 'Please upload a real photo of your food item before publishing.',
      });
      setTimeout(() => setLiveNotification(null), 4000);
      return;
    }

    const sharedItemId = `item-${Date.now()}`;
    const activePartner = merchantPartners.find(
      (m) =>
        authenticatedMerchant &&
        (m.id === authenticatedMerchant.merchantId || m.username === authenticatedMerchant.username)
    );

    const resolvedMerchantName =
      activePartner?.name || authenticatedMerchant?.name || newListingData.merchantName || 'Flaster Partner';
    const resolvedMerchantNameAr =
      activePartner?.nameAr ||
      authenticatedMerchant?.nameAr ||
      newListingData.merchantNameAr ||
      newListingData.merchantName ||
      'شريك فلاستر';
    const resolvedMerchantId =
      activePartner?.id || authenticatedMerchant?.merchantId || 'merchant-master';
    const resolvedNeighborhood =
      newListingData.neighborhood || activePartner?.neighborhood || 'Al Hamra Village';
    const resolvedNeighborhoodAr =
      newListingData.neighborhood || activePartner?.neighborhoodAr || activePartner?.neighborhood || 'رأس الخيمة';

    const newListing: MerchantListing = {
      ...newListingData,
      merchantName: resolvedMerchantName,
      merchantNameAr: resolvedMerchantNameAr,
      neighborhood: resolvedNeighborhoodAr,
      id: sharedItemId,
      revenueAed: 0,
    };
    setMerchantListings((prev) => [newListing, ...prev.filter((l) => l.id !== sharedItemId)]);

    // Push live food item to consumer catalog & Firestore with the exact uploaded photo
    const newSurplusItem: SurplusItem = {
      id: sharedItemId,
      title: {
        en: newListingData.title,
        ar: newListingData.titleAr || newListingData.title,
      },
      merchant: {
        id: resolvedMerchantId,
        name: resolvedMerchantName,
        nameAr: resolvedMerchantNameAr,
        verified: true,
        rating: activePartner?.rating || 4.9,
        reviewsCount: 1,
        neighborhood: resolvedNeighborhood,
        neighborhoodAr: resolvedNeighborhoodAr,
        distanceKm: 1.5,
        avatar: activePartner?.avatar || newListingData.imageUrl,
        address: activePartner?.address || `${resolvedNeighborhood}, Ras Al Khaimah`,
        addressAr: activePartner?.addressAr || `${resolvedNeighborhoodAr}، رأس الخيمة`,
        phone: activePartner?.phone || authenticatedMerchant?.phone,
        isOpen: activePartner?.isOpen !== false,
        offersDelivery: Boolean(activePartner?.offersDelivery),
        deliveryFeeFils: activePartner?.deliveryFeeFils,
        minDeliveryOrderFils: activePartner?.minDeliveryOrderFils,
        acceptsCardAtRestaurant: activePartner?.acceptsCardAtRestaurant,
        lat: activePartner?.lat ?? 25.7925,
        lng: activePartner?.lng ?? 55.9555,
      },
      category: newListingData.category,
      offerType: newListingData.offerType === 'discounted' ? 'discounted' : 'surplus',
      deliveryAvailable: newListingData.deliveryAvailable !== false,
      imageUrl: newListingData.imageUrl,
      discountPercent: Math.max(
        5,
        Math.round(
          ((newListingData.originalPrice - newListingData.discountedPrice) /
            Math.max(1, newListingData.originalPrice)) *
            100
        )
      ),
      originalPrice: newListingData.originalPrice,
      discountedPrice: newListingData.discountedPrice,
      originalPriceFils: aedToFils(newListingData.originalPrice),
      discountedPriceFils: aedToFils(newListingData.discountedPrice),
      stockRemaining: newListingData.stock,
      pickupStart: newListingData.pickupWindow.split('-')[0]?.trim() || '21:00',
      pickupEnd: newListingData.pickupWindow.split('-')[1]?.trim() || '22:30',
      pickupDate: 'today',
      expiryTime: newListingData.expiryTime || new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
      co2SavedKg: 2.8,
      description: {
        en: 'Freshly prepared food item crafted today by our kitchen chefs. Ready for self-pickup.',
        ar: 'صنف طعام طازج أعدّه طهاة المطعم اليوم بأعلى معايير الجودة والنكهة، جاهز للاستلام المباشر.'
      },
      possibleContents: {
        en: ['Fresh chef-prepared dish', 'Original kitchen packaging'],
        ar: ['وجبة طازجة من إعداد الشيف', 'تغليف صحي ومحكم من المطعم']
      },
      allergens: newListingData.allergens && newListingData.allergens.length > 0 ? newListingData.allergens : ['Gluten', 'Dairy'],
      ingredients: {
        en: newListingData.ingredients || 'Fresh kitchen ingredients',
        ar: newListingData.ingredientsAr || newListingData.ingredients || 'مكونات طازجة يومياً'
      },
      isHalal: true,
      tags: ['Fresh Food Item', 'Self-Pickup']
    };

    recentlyAddedItemsRef.current = [
      newSurplusItem,
      ...recentlyAddedItemsRef.current.filter((it) => it.id !== sharedItemId),
    ];
    setItems((prev) => [newSurplusItem, ...prev.filter((it) => it.id !== sharedItemId)]);
    // Guarantee the newly added item is immediately visible on the Home Screen in its matching section
    setSelectedOfferSection(newSurplusItem.offerType === 'discounted' ? 'discounted' : 'surplus');
    setSelectedCategory('all');
    setShowFavoritesOnly(false);
    setFilterExpiringOnly(false);
    setSearchQuery('');
    try {
      const existingCustomStr = localStorage.getItem('flaster_custom_surplus_items');
      const existingCustom: SurplusItem[] = existingCustomStr ? JSON.parse(existingCustomStr) : [];
      const nextCustom = [newSurplusItem, ...existingCustom.filter((it) => it.id !== sharedItemId)];
      localStorage.setItem('flaster_custom_surplus_items', JSON.stringify(nextCustom));
    } catch {
      // Storage quota fallback: item remains persisted via recentlyAddedItemsRef + backend catalog + Firestore
    }
    void saveSurplusItemToFirestore(newSurplusItem);
    void registerCatalogItemOnBackend(newSurplusItem);

    setLiveNotification({
      title: lang === 'ar' ? '✅ تم نشر الصنف في الشاشة الرئيسية!' : '✅ Item Published Live on Home Screen!',
      body:
        lang === 'ar'
          ? `تمت إضافة «${newSurplusItem.title.ar}» بنجاح وأصبح ظاهراً للعملاء في الشاشة الرئيسية.`
          : `"${newSurplusItem.title.en}" has been published and is now live on the Home Screen.`,
    });
    setTimeout(() => setLiveNotification(null), 5000);
  };

  const handleEditMerchantListing = (listingId: string, updated: Partial<MerchantListing>) => {
    const existingListing = merchantListings.find((l) => l.id === listingId);
    setMerchantListings((prev) =>
      prev.map((item) => (item.id === listingId ? { ...item, ...updated } : item))
    );

    // Sync changes to matching item in consumer catalog & Firestore
    setItems((prev) =>
      prev.map((it) => {
        const matchesId = it.id === listingId;
        const matchesTitle =
          existingListing &&
          (it.title.en === existingListing.title || it.title.ar === existingListing.titleAr);
        if (!matchesId && !matchesTitle) return it;

        const nextOriginal = updated.originalPrice ?? it.originalPrice;
        const nextDiscounted = updated.discountedPrice ?? it.discountedPrice;
        const nextPickupStart = updated.pickupWindow
          ? updated.pickupWindow.split('-')[0]?.trim() || it.pickupStart
          : it.pickupStart;
        const nextPickupEnd = updated.pickupWindow
          ? updated.pickupWindow.split('-')[1]?.trim() || it.pickupEnd
          : it.pickupEnd;

        const updatedItem: SurplusItem = {
          ...it,
          title: {
            en: updated.title || it.title.en,
            ar: updated.titleAr || updated.title || it.title.ar,
          },
          category: updated.category || it.category,
          offerType: updated.offerType ?? it.offerType ?? 'surplus',
          deliveryAvailable: updated.deliveryAvailable ?? it.deliveryAvailable ?? true,
          imageUrl: updated.imageUrl || it.imageUrl,
          originalPrice: nextOriginal,
          discountedPrice: nextDiscounted,
          originalPriceFils: aedToFils(nextOriginal),
          discountedPriceFils: aedToFils(nextDiscounted),
          discountPercent: Math.max(
            5,
            Math.round(((nextOriginal - nextDiscounted) / Math.max(1, nextOriginal)) * 100)
          ),
          stockRemaining: updated.stock ?? it.stockRemaining,
          pickupStart: nextPickupStart,
          pickupEnd: nextPickupEnd,
          expiryTime: updated.expiryTime || it.expiryTime,
        };

        try {
          const existingCustomStr = localStorage.getItem('flaster_custom_surplus_items');
          if (existingCustomStr) {
            const existingCustom: SurplusItem[] = JSON.parse(existingCustomStr);
            const nextCustom = existingCustom.map((item) => (item.id === updatedItem.id ? updatedItem : item));
            localStorage.setItem('flaster_custom_surplus_items', JSON.stringify(nextCustom));
          }
        } catch {
          // ignore
        }

        void saveSurplusItemToFirestore(updatedItem);
        void registerCatalogItemOnBackend(updatedItem);
        return updatedItem;
      })
    );

    setLiveNotification({
      title: lang === 'ar' ? '✓ تم تحديث الصنف وأوقات العرض' : '✓ Item & Offer Times Updated',
      body:
        lang === 'ar'
          ? 'تم حفظ تعديلات الصنف وأوقات الاستلام وتحديثها في المتجر فوراً.'
          : 'Your item details and pickup window have been updated live in the store.',
    });
    setTimeout(() => setLiveNotification(null), 4000);
  };

  const handleDeleteMerchantListing = (listingId: string) => {
    const existingListing = merchantListings.find((l) => l.id === listingId);
    setMerchantListings((prev) => prev.filter((item) => item.id !== listingId));
    setPausedListingIds((prev) => prev.filter((id) => id !== listingId));
    const matchingItemIds = items
      .filter(
        (it) =>
          it.id === listingId ||
          (existingListing &&
            (it.title.en === existingListing.title || it.title.ar === existingListing.titleAr))
      )
      .map((it) => it.id);
    if (matchingItemIds.length === 0) {
      void deleteSurplusItemFromFirestore(listingId);
    } else {
      matchingItemIds.forEach((id) => {
        void deleteSurplusItemFromFirestore(id);
      });
    }
    setItems((prev) =>
      prev.filter(
        (it) =>
          it.id !== listingId &&
          (!existingListing ||
            (it.title.en !== existingListing.title && it.title.ar !== existingListing.titleAr))
      )
    );
    try {
      const existingCustomStr = localStorage.getItem('flaster_custom_surplus_items');
      if (existingCustomStr) {
        const existingCustom: SurplusItem[] = JSON.parse(existingCustomStr);
        const nextCustom = existingCustom.filter(
          (it) =>
            it.id !== listingId &&
            (!existingListing ||
              (it.title.en !== existingListing.title && it.title.ar !== existingListing.titleAr))
        );
        localStorage.setItem('flaster_custom_surplus_items', JSON.stringify(nextCustom));
      }
    } catch {
      // ignore
    }
  };

  // Derive live Partner Portal listings directly from Firestore items + local listings for the active store
  const derivedMerchantListings = React.useMemo<MerchantListing[]>(() => {
    const activeMerchantId = authenticatedMerchant?.merchantId;
    const activeName = authenticatedMerchant?.name;
    const activeNameAr = authenticatedMerchant?.nameAr;

    const matchingStoreItems = authenticatedMerchant
      ? items.filter(
          (it) =>
            it.merchant.id === activeMerchantId ||
            (activeName && it.merchant.name === activeName) ||
            (activeNameAr && it.merchant.nameAr === activeNameAr)
        )
      : items;

    const fromFirestore: MerchantListing[] = matchingStoreItems.map((it) => {
      const itemSalesAed = orders
        .filter((o) => o.status !== 'cancelled' && o.item?.id === it.id)
        .reduce((sum, o) => sum + o.item.discountedPrice * o.quantity, 0);

      return {
        id: it.id,
        title: it.title.en,
        titleAr: it.title.ar,
        merchantName: it.merchant.name,
        merchantNameAr: it.merchant.nameAr,
        neighborhood: it.merchant.neighborhoodAr || it.merchant.neighborhood,
        category: it.category,
        offerType: it.offerType === 'discounted' ? 'discounted' : 'surplus',
        deliveryAvailable: it.deliveryAvailable !== false,
        originalPrice: it.originalPrice,
        discountedPrice: it.discountedPrice,
        stock: it.stockRemaining,
        initialStock: it.stockRemaining,
        pickupWindow: `${it.pickupStart} - ${it.pickupEnd}`,
        expiryTime: it.expiryTime,
        imageUrl: it.imageUrl,
        status:
          it.stockRemaining <= 0
            ? 'sold_out'
            : pausedListingIds.includes(it.id)
              ? 'paused'
              : 'active',
        revenueAed: Number(itemSalesAed.toFixed(2)),
        allergens: it.allergens,
        ingredients:
          typeof it.ingredients === 'string' ? it.ingredients : it.ingredients?.en,
        ingredientsAr:
          typeof it.ingredients === 'string' ? it.ingredients : it.ingredients?.ar,
      };
    });

    const firestoreIds = new Set(fromFirestore.map((l) => l.id));
    const localExtras = merchantListings.filter((l) => {
      if (firestoreIds.has(l.id)) return false;
      if (!authenticatedMerchant) return true;
      return (
        !l.merchantName ||
        l.merchantName === authenticatedMerchant.name ||
        l.merchantNameAr === authenticatedMerchant.nameAr
      );
    });

    return [...fromFirestore, ...localExtras];
  }, [items, merchantListings, authenticatedMerchant, orders, pausedListingIds]);

  // Live section counts for Consumer Marketplace tabs (Surplus vs Discounted Meals)
  const offerSectionCounts = React.useMemo(() => {
    let surplus = 0;
    let discounted = 0;
    for (const item of items) {
      if (pausedListingIds.includes(item.id)) continue;
      if (isSurplusItemExpired(item.expiryTime)) continue;
      if (item.offerType === 'discounted') {
        discounted += 1;
      } else {
        surplus += 1;
      }
    }
    return { all: surplus + discounted, surplus, discounted };
  }, [items, pausedListingIds]);

  // Max-Tier Promotional Showcase items for the Main Homepage (strictly consumer-facing — zero subscription details shown)
  const maxFeaturedItems = React.useMemo(() => {
    const maxMerchantIds = new Set(
      merchantPartners
        .filter((m) => (m.isSpotlight || (m.subscriptionTier === 'max' && !m.disabled)) && m.isOpen !== false)
        .map((m) => m.id)
    );
    if (maxMerchantIds.size === 0) return [];
    return items
      .filter(
        (item) =>
          Boolean(item.merchant.id && maxMerchantIds.has(item.merchant.id)) &&
          !pausedListingIds.includes(item.id) &&
          !isSurplusItemExpired(item.expiryTime) &&
          item.stockRemaining > 0
      )
      .slice(0, 8);
  }, [items, merchantPartners, pausedListingIds]);

  // Filter items for Consumer Marketplace with Smart RAK Proximity Fallback (at least 10 closest stores)
  const filteredItems = React.useMemo(() => {
    const baseList = items.filter((item) => {
      if (pausedListingIds.includes(item.id)) return false;
      if (isSurplusItemExpired(item.expiryTime)) return false;
      if (selectedOfferSection) {
        const itemSection: OfferSection = item.offerType === 'discounted' ? 'discounted' : 'surplus';
        if (itemSection !== selectedOfferSection) return false;
      }
      if (showFavoritesOnly && !favorites.includes(item.id)) return false;
      if (selectedCategory !== 'all') {
        const isDirectMatch = item.category === selectedCategory;
        let isAliasMatch = false;
        if (selectedCategory === 'restaurants_cafeterias') {
          isAliasMatch = item.category === 'buffet' || item.category === 'gourmet';
        } else if (selectedCategory === 'bakeries_coffeeshops') {
          isAliasMatch = item.category === 'bakery' || item.category === 'cafe';
        } else if (selectedCategory === 'supermarkets_groceries') {
          isAliasMatch = item.category === 'grocery';
        }
        if (!isDirectMatch && !isAliasMatch) return false;
      }
      if (filterExpiringOnly && item.stockRemaining > 2) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchEn =
          item.title.en.toLowerCase().includes(q) ||
          item.merchant.name.toLowerCase().includes(q) ||
          item.merchant.neighborhood.toLowerCase().includes(q);
        const matchAr =
          item.title.ar.toLowerCase().includes(q) ||
          item.merchant.nameAr.toLowerCase().includes(q) ||
          item.merchant.neighborhoodAr.toLowerCase().includes(q);
        if (!matchEn && !matchAr) return false;
      }
      return true;
    });

    const applyPriceSort = (list: SurplusItem[]) => {
      if (priceSort === 'default') return list;
      return [...list].sort((a, b) => {
        const priceA = getCustomerItemPriceAed(a.discountedPrice);
        const priceB = getCustomerItemPriceAed(b.discountedPrice);
        return priceSort === 'price_asc' ? priceA - priceB : priceB - priceA;
      });
    };

    if (!selectedLocation || selectedLocation === 'region-all' || selectedLocation === 'rak_all') {
      return applyPriceSort(baseList);
    }

    const activeReg = regions.find((r) => r.id === selectedLocation);
    if (!activeReg) return applyPriceSort(baseList);

    const exactMatches = baseList.filter((item) =>
      item.merchant.neighborhood.toLowerCase().includes(activeReg.name.toLowerCase()) ||
      item.merchant.neighborhoodAr.includes(activeReg.nameAr) ||
      activeReg.name.toLowerCase().includes(item.merchant.neighborhood.toLowerCase()) ||
      activeReg.nameAr.includes(item.merchant.neighborhoodAr)
    );

    // If region has 20-30 or enough items, return them. If fewer than 10, pad with closest items until at least 10.
    if (exactMatches.length >= 10 || exactMatches.length >= baseList.length) {
      return applyPriceSort(exactMatches);
    }

    const otherItems = baseList.filter((item) => !exactMatches.includes(item));
    return applyPriceSort([...exactMatches, ...otherItems].slice(0, Math.max(10, exactMatches.length)));
  }, [items, pausedListingIds, selectedOfferSection, selectedLocation, regions, selectedCategory, showFavoritesOnly, favorites, filterExpiringOnly, searchQuery, priceSort]);

  // Debounced privacy-safe search analytics (tracks term + whether it had results)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const timer = window.setTimeout(() => {
      trackAnalyticsEvent('search_used', {
        visitorId: currentUser?.uid || customerProfile?.id,
        searchTerm: q,
        hadResults: filteredItems.length > 0,
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [searchQuery, filteredItems.length, currentUser?.uid, customerProfile?.id]);

  const activeOrdersList = orders.filter(
    (o) =>
      o.status === 'active' &&
      o.workflowStatus !== 'completed' &&
      o.workflowStatus !== 'cancelled'
  );
  const activeOrdersCount = activeOrdersList.length;
  const primaryActiveOrder = activeOrdersList[0] || null;
  const rescuedMealsCount = orders.reduce((sum, o) => sum + o.quantity, 0);
  const totalSavedAed = orders.reduce((sum, o) => sum + (o.item.originalPrice - o.item.discountedPrice) * o.quantity, 0);

  // Resolve restaurant delivery config for current checkout items
  const activeCheckoutMerchantConfig = React.useMemo(() => {
    const firstItem = checkoutItems[0]?.item;
    if (!firstItem) return undefined;
    const partner = merchantPartners.find(
      (m) =>
        (firstItem.merchant.id && m.id === firstItem.merchant.id) ||
        m.name === firstItem.merchant.name ||
        m.nameAr === firstItem.merchant.nameAr
    );
    const allItemsDeliverable = checkoutItems.every((ci) => ci.item.deliveryAvailable !== false);
    return {
      offersDelivery: Boolean((partner?.offersDelivery || firstItem.merchant.offersDelivery) && allItemsDeliverable),
      deliveryFeeFils: partner?.deliveryFeeFils ?? firstItem.merchant.deliveryFeeFils ?? 0,
      minDeliveryOrderFils: partner?.minDeliveryOrderFils ?? firstItem.merchant.minDeliveryOrderFils ?? 0,
      acceptsCardAtRestaurant: Boolean(partner?.acceptsCardAtRestaurant ?? firstItem.merchant.acceptsCardAtRestaurant ?? true),
    };
  }, [checkoutItems, merchantPartners]);

  return (
    <div className="flaster-page-canvas pwa-safe-bottom min-h-screen w-full max-w-full flex flex-col bg-white text-[#1C1917] selection:bg-[#DC2626] selection:text-white relative transition-colors duration-200">
      <GlobalDomTranslator lang={lang} />
      
      {/* Floating Live Notification Alert Toast */}
      {liveNotification && (
        <div className="fixed bottom-6 start-6 end-6 sm:end-auto z-[9999] max-w-md bg-stone-900 text-stone-100 rounded-2xl p-4 shadow-2xl border border-stone-800 flex items-start gap-3.5 animate-in slide-in-from-bottom-5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#DC2626] to-amber-500 text-white flex items-center justify-center shrink-0 shadow">
            <BellRing className="w-5 h-5 animate-bounce" />
          </div>
          <div className="flex-1 space-y-0.5">
            <h5 className="font-headline font-bold text-xs text-white">
              {liveNotification.title}
            </h5>
            <p className="text-[11px] text-slate-300 leading-snug">
              {liveNotification.body}
            </p>
          </div>
          <button
            onClick={() => setLiveNotification(null)}
            className="text-slate-400 hover:text-white text-xs p-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Brand Sticky Header */}
      <Header
        lang={lang}
        onLanguageChange={setLang}
        selectedLocation={selectedLocation}
        onLocationChange={setSelectedLocation}
        regions={regions}
        cartCount={cartCount}
        cartTotal={cartTotal}
        onOpenCart={() => setIsCartOpen(true)}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        isMerchantAuthenticated={isMerchantAuthenticated}
        activeOrdersCount={activeOrdersCount}
        onOpenOrders={() => setIsOrdersOpen(true)}
        onOpenImpact={() => setIsImpactOpen(true)}
        onOpenHowItWorks={() => setIsHowItWorksOpen(true)}
        loyaltyPoints={loyaltyPoints}
        onOpenLoyalty={() => setIsLoyaltyOpen(true)}
        customerProfile={customerProfile}
        onOpenAuth={() => setIsCustomerAuthOpen(true)}
        onOpenFaq={() => setIsFaqModalOpen(true)}
        onOpenSupport={() => setIsSupportModalOpen(true)}
        isDarkMode={isDarkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenWebsiteQR={() => setIsWebsiteQROpen(true)}
        onOpenLegal={() => {
          setLegalInitialTab('terms');
          setIsLegalModalOpen(true);
        }}
        onOpenLegalTab={(tab) => {
          setLegalInitialTab(tab);
          setIsLegalModalOpen(true);
        }}
        onOpenPartnerModal={() => setIsPartnerModalOpen(true)}
        onLogoutCustomer={async () => {
          trackAnalyticsEvent('sign_out', {
            visitorId: currentUser?.uid || customerProfile?.id,
          });
          // 1. Fully sign out Firebase Auth & clear AuthContext synchronously
          try {
            await signOut();
          } catch {
            // continue local session cleanup even if network signOut fails
          }

          // 2. Clear all locally stored user/session/wallet/cart/portal state (keeps SW & Web Push intact)
          clearPersistedPortalSessionToken();
          setPortalSessionToken(null);
          clearLocalUserSessionStorage();
          lastSyncedAuthUidRef.current = null;

          // 3. Reset all in-memory user, profile, cart, orders, wallet, and modal states
          //    (also causes all user-scoped Firestore onSnapshot listeners to unsubscribe cleanly)
          setCustomerProfile(null);
          setOrders([]);
          setCartItems([]);
          setCheckoutItems([]);
          setPendingCheckoutAfterAuth(null);
          setFavorites([]);
          setLoyaltyPoints(0);
          setCustomerWalletSnapshot(null);
          setFirstOrderBonusClaimed(false);
          setReceiptOrder(null);
          setMagicLinkVerifiedResult(null);
          setAuthRequiredForCheckout(false);
          setIsMerchantAuthenticated(false);
          setAuthenticatedMerchant(null);
          setIsOrdersOpen(false);
          setIsCartOpen(false);
          setIsLoyaltyOpen(false);
          setIsPaymentOpen(false);
          setIsReceiptModalOpen(false);
          setViewMode('consumer');

          setLiveNotification({
            title: lang === 'ar' ? 'تم تسجيل الخروج بالكامل' : 'Signed Out',
            body:
              lang === 'ar'
                ? 'يمكنك الآن تسجيل الدخول بحساب مختلف في أي وقت.'
                : 'You are signed out and can sign in with a different account anytime.',
          });
          setTimeout(() => setLiveNotification(null), 3500);
        }}
      />

      {/* Main View Router: Consumer Marketplace vs Kitchen Merchant Hub vs Admin Dashboard */}
      {viewMode === 'admin' ? (
        <main className="flex-1">
          <AdminFoundersDashboard
            orders={orders}
            listings={merchantListings}
            lang={lang}
            regions={regions}
            categories={categories}
            onRefreshRegionsCategories={refreshRegionsAndCategories}
            commissionRate={platformCommissionRate}
            onCommissionRateChange={setPlatformCommissionRate}
            merchantPartners={merchantPartners}
            onUpdateMerchantCommission={handleUpdateMerchantCommission}
            onUpdateMerchantTier={handleUpdateMerchantTier}
            onAddPartnerStore={handleAddPartnerStore}
            onDeleteMerchant={handleDeleteMerchant}
            onUpdateMerchantStatus={handleUpdateMerchantStatus}
            onUpdateMerchantNotificationSettings={handleUpdateMerchantNotificationSettings}
            platformSettings={platformSettings}
            onUpdatePlatformSettings={setPlatformSettings}
            monthlyInvoices={monthlyInvoices}
            onSaveMonthlyInvoice={handleSaveMonthlyInvoice}
            onSwitchToMarketplace={() => setViewMode('consumer')}
            onOpenReceipt={(ord) => {
              setReceiptOrder(ord);
              setIsReceiptModalOpen(true);
            }}
            onRefundOrder={handleRefundOrder}
          />
        </main>
      ) : viewMode === 'merchant' ? (
        <main className="flex-1">
          <MerchantWorkspace
            initialTab={merchantInitialTab}
            listings={derivedMerchantListings}
            orders={
              authenticatedMerchant
                ? orders.filter(
                    (o) =>
                      o.item?.merchant?.id === authenticatedMerchant.merchantId ||
                      o.item?.merchant?.name === authenticatedMerchant.name ||
                      o.item?.merchant?.nameAr === authenticatedMerchant.nameAr
                  )
                : orders
            }
            lang={lang}
            regions={regions}
            categories={categories}
            authenticatedMerchant={authenticatedMerchant}
            merchantPartners={
              isMasterFounder
                ? merchantPartners
                : merchantPartners.filter(
                    (m) => authenticatedMerchant && m.id === authenticatedMerchant.merchantId
                  )
            }
            isMasterFounder={isMasterFounder}
            onSelectMerchant={
              isMasterFounder
                ? (partner) =>
                    setAuthenticatedMerchant({
                      merchantId: partner.id,
                      username: partner.username || partner.id.replace(/^merchant-/, ''),
                      name: partner.name,
                      nameAr: partner.nameAr,
                      phone: partner.phone || '+971500000000',
                      disabled: Boolean(partner.disabled),
                      failedAttempts: 0,
                      lockedUntil: 0,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    })
                : undefined
            }
            onToggleMerchantOpen={handleToggleMerchantOpen}
            onUpdateMerchantNotificationSettings={handleUpdateMerchantNotificationSettings}
            onUpdateMerchantDeliverySettings={handleUpdateMerchantDeliverySettings}
            platformCommissionPercent={platformCommissionRate}
            platformSettings={platformSettings}
            onUpdateStock={handleUpdateStock}
            onToggleStatus={handleToggleStatus}
            onAddListing={handleAddMerchantListing}
            onEditListing={handleEditMerchantListing}
            onDeleteListing={handleDeleteMerchantListing}
            onMarkOrderCollected={handleMarkOrderCollected}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onSwitchToMarketplace={() => setViewMode('consumer')}
            onLogout={handleMerchantLogout}
          />
        </main>
      ) : (
        <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 w-full">

          {/* Compact Live Active-Order Tracking Bar (shown when customer has an active order) */}
          {primaryActiveOrder && (
            <button
              type="button"
              onClick={() => setIsOrdersOpen(true)}
              className="w-full min-h-[56px] px-4 py-3 rounded-2xl bg-[#9E1B28] hover:bg-[#821520] text-white shadow-md flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-300 animate-pulse shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold truncate">
                    {lang === 'ar'
                      ? `طلبك النشط من ${primaryActiveOrder.item.merchant.nameAr || primaryActiveOrder.item.merchant.name}`
                      : `Active order at ${primaryActiveOrder.item.merchant.name}`}
                    {activeOrdersCount > 1 ? ` (+${activeOrdersCount - 1})` : ''}
                  </div>
                  <div className="text-[11px] text-amber-200 font-bold truncate">
                    {(() => {
                      const wf = primaryActiveOrder.workflowStatus || 'placed';
                      if (wf === 'out_for_delivery') return lang === 'ar' ? 'الحالة: في الطريق للتوصيل' : 'Status: Out for delivery';
                      if (wf === 'ready') return lang === 'ar' ? 'الحالة: جاهز للاستلام الآن' : 'Status: Ready for pickup';
                      if (wf === 'preparing') return lang === 'ar' ? 'الحالة: جاري التحضير في المطبخ' : 'Status: Preparing';
                      if (wf === 'accepted') return lang === 'ar' ? 'الحالة: تم قبول الطلب من المطعم' : 'Status: Accepted by restaurant';
                      return lang === 'ar' ? 'الحالة: تم إرسال الطلب للمطعم' : 'Status: Placed — awaiting restaurant';
                    })()}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-white/15 text-xs font-extrabold shrink-0">
                {lang === 'ar' ? 'متابعة الطلب' : 'Track Order'}
              </span>
            </button>
          )}
          
          {/* Official Linktree Hub Banner (Follow Rewards Live Inside My Points Modal) */}
          <SocialLinksRewardsBanner
            lang={lang}
            onOpenLoyalty={() => setIsLoyaltyOpen(true)}
          />

          {/* Urgent Sunset Rescue Countdown Carousel */}
          <SunsetUrgencyBanner
            items={items}
            lang={lang}
            onSelectItem={handleSelectItemWithAnalytics}
          />

          {/* Main Homepage Promotional Showcase (Max-tier Partner Stores & Featured Items — No Subscription Info Shown to Consumers) */}
          {maxFeaturedItems.length > 0 && (
            <section className="rounded-2xl bg-gradient-to-br from-[#FFF9EB] via-[#FFFDF9] to-[#FEF3C7]/40 border border-[#F4C430]/70 p-4 sm:p-5 shadow-xs space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#9E1B28] text-[#F4C430] flex items-center justify-center shadow-xs shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-headline font-extrabold text-sm sm:text-base text-[#1C1917]">
                      {lang === 'ar' ? 'المتاجر والعروض المميزة اليوم' : 'Featured Stores & Spotlight Deals'}
                    </h2>
                    <p className="text-[11px] text-[#78716C]">
                      {lang === 'ar' ? 'مختارات مميزة من أبرز شركائنا بأسعار وعروض حصرية' : 'Curated spotlight picks from our top featured partners'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex gap-3.5 overflow-x-auto pb-1.5 snap-x snap-mandatory">
                {maxFeaturedItems.map((featured) => {
                  const titleText = lang === 'ar' ? featured.title.ar || featured.title.en : featured.title.en || featured.title.ar;
                  const storeText = lang === 'ar' ? featured.merchant.nameAr || featured.merchant.name : featured.merchant.name || featured.merchant.nameAr;
                  const customerPrice = getCustomerItemPriceAed(featured.discountedPrice);
                  return (
                    <button
                      key={featured.id}
                      type="button"
                      onClick={() => handleSelectItemWithAnalytics(featured)}
                      className="snap-start shrink-0 w-64 sm:w-72 rounded-xl bg-white border border-[#EAE4DC] hover:border-[#9E1B28] overflow-hidden text-start shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                    >
                      <div className="relative h-32 bg-stone-100 overflow-hidden">
                        <img
                          src={featured.imageUrl}
                          alt={titleText}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <span className="absolute top-2 start-2 px-2 py-0.5 rounded-md bg-[#9E1B28] text-[#F4C430] text-[10px] font-extrabold shadow-xs">
                          {lang === 'ar' ? 'عرض مميز ★' : 'Featured ★'}
                        </span>
                        {featured.discountPercent > 0 && (
                          <span className="absolute top-2 end-2 px-2 py-0.5 rounded-md bg-black/75 text-white font-metric text-[10px] font-extrabold">
                            -{featured.discountPercent}%
                          </span>
                        )}
                      </div>
                      <div className="p-3 space-y-1">
                        <p className="text-[11px] font-bold text-[#9E1B28] truncate">{storeText}</p>
                        <h3 className="font-headline font-extrabold text-xs sm:text-sm text-[#1C1917] line-clamp-1">
                          {titleText}
                        </h3>
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-baseline gap-1.5 font-metric">
                            <span className="text-sm font-black text-[#1C1917] tabular-nums">
                              {customerPrice.toFixed(2)} {t.currency}
                            </span>
                            {featured.originalPrice > customerPrice && (
                              <span className="text-[10px] text-stone-400 line-through tabular-nums">
                                {featured.originalPrice.toFixed(2)}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                            {lang === 'ar' ? `متبقي ${featured.stockRemaining}` : `${featured.stockRemaining} left`}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Primary Section Tabs: Surplus Food vs Discounted Meals */}
          <section className="space-y-4">
            <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-2 shadow-sm grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedOfferSection('surplus')}
                className={`py-3 px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  selectedOfferSection === 'surplus'
                    ? 'bg-[#6E8462] text-white shadow-sm'
                    : 'bg-transparent text-[#4F6345] hover:bg-[#EFF4EC]'
                }`}
              >
                <Leaf className="w-4 h-4 shrink-0" />
                <span className="truncate">{lang === 'ar' ? 'الفائض' : 'Surplus'}</span>
                <span
                  className={`font-metric text-[11px] px-1.5 py-0.5 rounded-md tabular-nums ${
                    selectedOfferSection === 'surplus'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#EFF4EC] text-[#4F6345]'
                  }`}
                >
                  {offerSectionCounts.surplus}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedOfferSection('discounted')}
                className={`py-3 px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  selectedOfferSection === 'discounted'
                    ? 'bg-[#F4C430] text-[#2D2200] shadow-sm'
                    : 'bg-transparent text-[#854D0E] hover:bg-[#FEF9E1]'
                }`}
              >
                <Tag className={`w-4 h-4 shrink-0 ${selectedOfferSection === 'discounted' ? 'text-[#9E1B28]' : ''}`} />
                <span className="truncate">{lang === 'ar' ? 'العروض والتخفيضات' : 'Deals & Discounts'}</span>
                <span
                  className={`font-metric text-[11px] px-1.5 py-0.5 rounded-md tabular-nums ${
                    selectedOfferSection === 'discounted'
                      ? 'bg-[#2D2200]/15 text-[#2D2200]'
                      : 'bg-[#FEF9E1] text-[#854D0E]'
                  }`}
                >
                  {offerSectionCounts.discounted}
                </span>
              </button>
            </div>

            <CategoryFilter
              lang={lang}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              categoriesList={categories}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              filterExpiringOnly={filterExpiringOnly}
              onToggleExpiringOnly={() => setFilterExpiringOnly(!filterExpiringOnly)}
              showFavoritesOnly={showFavoritesOnly}
              onToggleFavoritesOnly={() => setShowFavoritesOnly(!showFavoritesOnly)}
              isMapView={isMapView}
              onToggleMapView={() => setIsMapView(!isMapView)}
              favoritesCount={favorites.length}
              regions={regions}
              selectedLocation={selectedLocation}
              onLocationChange={setSelectedLocation}
              priceSort={priceSort}
              onPriceSortChange={setPriceSort}
            />
          </section>

          {/* Marketplace Catalog Section: Map View vs Grid View */}
          <section className="space-y-4">
            
            <div className="flex items-center justify-between">
              <div>
                <h2 className={`font-headline font-extrabold text-xl sm:text-2xl ${isDarkMode ? 'text-white' : 'text-[#0F172A]'}`}>
                  {showFavoritesOnly
                    ? (lang === 'ar' ? 'مطاعمك ومتاجرك المفضلة ❤️' : 'Your Favorite Stores ❤️')
                    : isMapView
                    ? (lang === 'ar' ? 'خريطة المطاعم والمتاجر الحية 🗺️' : 'Live Stores on Map 🗺️')
                    : selectedOfferSection === 'surplus'
                    ? (lang === 'ar' ? 'قسم الفائض' : 'Surplus Section')
                    : selectedOfferSection === 'discounted'
                    ? (lang === 'ar' ? 'قسم العروض والتخفيضات' : 'Deals & Discounts Section')
                    : selectedCategory === 'all'
                    ? (lang === 'ar' ? 'الفائض والعروض والتخفيضات اليوم' : 'Today\'s Surplus & Deals')
                    : (lang === 'ar' ? `عروض ${t[selectedCategory] || selectedCategory}` : `${t[selectedCategory] || selectedCategory} Offerings`)}
                </h2>
                <p className={`text-xs mt-0.5 ${isDarkMode ? 'text-stone-300' : 'text-[#64748B]'}`}>
                  {showFavoritesOnly
                    ? (lang === 'ar' ? 'قائمتك المختارة من المتاجر المفضلة لمتابعة عروضها فور نشرها' : 'Your curated list of favorite stores and kitchens')
                    : isMapView
                    ? (lang === 'ar' ? 'انقر على أي نقطة على الخريطة لمشاهدة العروض المتوفرة وموعد استلامها' : 'Tap any pin on the map to inspect available items')
                    : selectedOfferSection === 'discounted'
                    ? (lang === 'ar'
                      ? 'عروض وتخفيضات حصرية على المنتجات والأصناف من متاجر ومطاعم رأس الخيمة'
                      : 'Exclusive deals and discounts on products and items across RAK')
                    : selectedOfferSection === 'surplus'
                    ? (lang === 'ar'
                      ? 'فائض طازج أُعد اليوم ويُحجز بخصم 50% إلى 70% للاستلام المباشر'
                      : 'Fresh surplus prepared today, reserved at 50-70% off for self-pickup')
                    : (lang === 'ar'
                      ? 'قسم الفائض وقسم العروض والتخفيضات بأسعار مميزة من متاجر ومطاعم رأس الخيمة'
                      : 'Surplus items and exclusive deals from top RAK stores & restaurants')}
                </p>
              </div>

              <span className="font-metric text-xs font-semibold text-[#4F6345] bg-[#EFF4EC] px-3 py-1.5 rounded-lg border border-[#6E8462]/30 shadow-2xs shrink-0">
                {filteredItems.length} {lang === 'ar' ? 'صنف متوفر' : 'items available'}
              </span>
            </div>

            {isMapView ? (
              <InteractiveMapView
                items={filteredItems}
                lang={lang}
                favorites={favorites}
                regions={regions}
                onToggleFavorite={handleToggleFavorite}
                onSelectItem={handleSelectItemWithAnalytics}
                onQuickAdd={handleQuickAdd}
                onDirectCheckout={(item) => handleInitiateDirectCheckout(item, 1)}
                onOpenAdminAddStore={() => handleViewModeChange('admin')}
              />
            ) : filteredItems.length === 0 ? (
              <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-12 text-center space-y-3 shadow-sm">
                <div className="w-16 h-16 rounded-full bg-amber-100 text-[#DC2626] mx-auto flex items-center justify-center">
                  <Utensils className="w-8 h-8" />
                </div>
                <h3 className="font-headline font-bold text-lg text-[#1C1917]">
                  {showFavoritesOnly
                    ? (lang === 'ar' ? 'لم تقم بإضافة متاجر إلى المفضلة بعد' : 'No favorite stores saved yet')
                    : selectedOfferSection === 'discounted'
                    ? (lang === 'ar' ? 'لا توجد عروض وتخفيضات متوفرة حالياً' : 'No deals & discounts available right now')
                    : selectedOfferSection === 'surplus'
                    ? (lang === 'ar' ? 'لا توجد عروض في قسم الفائض حالياً' : 'No surplus items available right now')
                    : (lang === 'ar' ? 'لا توجد عروض مطابقة لبحثك حالياً' : 'No items match your search')}
                </h3>
                <p className="text-xs text-[#78716C] max-w-sm mx-auto">
                  {showFavoritesOnly
                    ? (lang === 'ar' ? 'اضغط على رمز القلب (❤️) على أي متجر لحفظه هنا والوصول إليه بسرعة.' : 'Click the heart icon on any venue to save it here for quick access.')
                    : (lang === 'ar'
                      ? 'جرب التبديل إلى قسم آخر أو عرض جميع الأصناف لاستعراض كل العروض المتوفرة اليوم.'
                      : 'Try switching sections or viewing all available items today.')}
                </p>
                <button
                  onClick={() => {
                    setSelectedOfferSection('surplus');
                    setSelectedCategory('all');
                    setSearchQuery('');
                    setFilterExpiringOnly(false);
                    setShowFavoritesOnly(false);
                    setPriceSort('default');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold shadow-md shadow-red-600/20 transition-all cursor-pointer"
                >
                  {lang === 'ar' ? 'عرض جميع الأصناف' : 'Reset All Filters'}
                </button>
              </div>
            ) : (
              /* Responsive Breakpoints & Adapters as mandated in specs:
                 Mobile (<768px): 1-col; Tablet (768-1024px): 2-col; Desktop (>1024px): 3-col or 4-col */
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
                {filteredItems.map((item) => (
                  <SurplusCard
                    key={item.id}
                    item={item}
                    lang={lang}
                    isFavorite={favorites.includes(item.id)}
                    isStoreClosed={isItemStoreClosed(item)}
                    onToggleFavorite={handleToggleFavorite}
                    onSelect={handleSelectItemWithAnalytics}
                    onQuickAdd={handleQuickAdd}
                  />
                ))}
              </div>
            )}

          </section>

          {/* Commercial Value & Quality Guarantee Bar */}
          <section className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-6 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FDF2F3] text-[#9E1B28] border border-[#9E1B28]/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-headline font-bold text-sm text-[#1C1917]">
                    {t.valueBox1Title}
                  </h4>
                  <p className="text-[#78716C] text-[11px] mt-0.5 leading-relaxed">
                    {t.valueBox1Desc}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EFF4EC] text-[#4F6345] border border-[#6E8462]/30 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-headline font-bold text-sm text-[#1C1917]">
                    {t.valueBox2Title}
                  </h4>
                  <p className="text-[#64748B] text-[11px] mt-0.5 leading-relaxed">
                    {t.valueBox2Desc}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FEF9E1] text-[#854D0E] border border-[#F4C430] flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-headline font-bold text-sm text-[#1C1917]">
                    {t.valueBox3Title}
                  </h4>
                  <p className="text-[#64748B] text-[11px] mt-0.5 leading-relaxed">
                    {t.valueBox3Desc}
                  </p>
                </div>
              </div>

            </div>
          </section>

        </main>
      )}

      {/* Minimal Footer: Copyright & Ras Al Khaimah Licensing Statement */}
      <footer className="bg-[#FFFDF9] border-t border-[#EAE4DC] mt-16 text-xs text-[#78716C] py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-[#78716C] text-center sm:text-start">
            <p className="font-semibold text-[#1C1917]">
              © {new Date().getFullYear()} Flaster • فلاستر. {lang === 'ar' ? 'جميع الحقوق محفوظة.' : 'All rights reserved.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 font-metric">
              <span>
                {lang === 'ar'
                  ? 'مرخص ومعتمد في إمارة رأس الخيمة • دولة الإمارات العربية المتحدة'
                  : 'Licensed and certified in Ras Al Khaimah • United Arab Emirates'}
              </span>
            </div>
          </div>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <ItemDetailModal
        item={selectedItem}
        lang={lang}
        isFavorite={selectedItem ? favorites.includes(selectedItem.id) : false}
        isStoreClosed={selectedItem ? isItemStoreClosed(selectedItem) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setSelectedItem(null)}
        onReserveNow={(it, qty) => handleInitiateDirectCheckout(it, qty)}
        onAddToCart={handleAddToCartWithQty}
      />

      <ActiveOrdersModal
        isOpen={isOrdersOpen}
        orders={orders}
        lang={lang}
        onClose={() => setIsOrdersOpen(false)}
        onViewReceipt={(ord) => {
          setReceiptOrder(ord);
          setIsReceiptModalOpen(true);
        }}
        onRequestRefund={(ord) => {
          handleRefundOrder(ord.id, lang === 'ar' ? 'طلب إلغاء من العميل قبل قبول المطعم' : 'Customer cancellation request before restaurant acceptance');
        }}
      />

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cartItems={cartItems}
        lang={lang}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveFromCart}
        onCheckout={handleInitiateCartCheckout}
      />

      <PaymentModal
        isOpen={isPaymentOpen}
        onClose={() => setIsPaymentOpen(false)}
        itemsToBuy={checkoutItems}
        lang={lang}
        customerPointsBalance={loyaltyPoints}
        customerProfile={customerProfile}
        platformSettings={platformSettings}
        merchantDeliveryConfig={activeCheckoutMerchantConfig}
        onPaymentSuccess={handlePaymentSuccess}
      />

      <LoyaltyWalletModal
        isOpen={isLoyaltyOpen}
        onClose={() => setIsLoyaltyOpen(false)}
        lang={lang}
        customerId={currentUser?.uid || customerProfile?.id || 'guest'}
        currentPoints={loyaltyPoints}
        customerName={customerProfile?.name || currentUser?.displayName || undefined}
        isAuthenticated={Boolean((currentUser && !currentUser.isAnonymous) || customerProfile)}
        onRequireAuth={() => {
          setIsLoyaltyOpen(false);
          setIsCustomerAuthOpen(true);
        }}
        onPointsUpdated={handleLoyaltyPointsUpdated}
      />

      <ImpactModal
        isOpen={isImpactOpen}
        onClose={() => setIsImpactOpen(false)}
        lang={lang}
        rescuedMealsCount={rescuedMealsCount}
        totalSavedAed={totalSavedAed}
      />

      <HowItWorksModal
        isOpen={isHowItWorksOpen}
        onClose={() => setIsHowItWorksOpen(false)}
        lang={lang}
        onOpenMerchant={() => handleViewModeChange('merchant')}
      />

      <MerchantAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        lang={lang}
        onSuccess={handleAuthSuccess}
      />

      {/* Customer Email Verification (6-Digit Code + Magic Link) & Required Phone Auth Modal */}
      <CustomerAuthModal
        isOpen={isCustomerAuthOpen}
        onClose={() => {
          setIsCustomerAuthOpen(false);
          setAuthRequiredForCheckout(false);
        }}
        lang={lang}
        onAuthSuccess={handleCustomerAuthSuccess}
        initialProfile={customerProfile}
        requireVerificationNotice={authRequiredForCheckout}
        magicLinkVerifiedResult={magicLinkVerifiedResult}
        onClearMagicLinkResult={() => setMagicLinkVerifiedResult(null)}
      />

      {/* Official UAE Digital Receipt & Order Cancellation Modal */}
      <DigitalReceiptModal
        isOpen={isReceiptModalOpen}
        onClose={() => {
          setIsReceiptModalOpen(false);
          setReceiptOrder(null);
        }}
        order={receiptOrder || orders[0]}
        lang={lang}
        platformSettings={platformSettings}
        onRequestRefund={async (orderId, reason) => {
          await handleRefundOrder(orderId, reason);
          setIsReceiptModalOpen(false);
        }}
      />

      {/* Frequently Asked Questions (FAQ) Modal */}
      <FAQModal
        isOpen={isFaqModalOpen}
        onClose={() => setIsFaqModalOpen(false)}
        lang={lang}
        onOpenSupport={() => {
          setIsFaqModalOpen(false);
          setIsSupportModalOpen(true);
        }}
      />

      {/* Direct Customer Support & WhatsApp Modal */}
      <CustomerSupportModal
        isOpen={isSupportModalOpen}
        onClose={() => setIsSupportModalOpen(false)}
        lang={lang}
        platformSettings={platformSettings}
      />

      {/* UAE Licensed Commercial Privacy Policy, Terms, Refund, Food Safety & Contact Modal */}
      <LegalModal
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
        lang={lang}
        initialTab={legalInitialTab}
        platformSettings={platformSettings}
      />

      {/* Official Flaster Social Media Kit & Family Share Modal */}
      <SocialMediaKitModal
        isOpen={isSocialMediaKitOpen}
        onClose={() => setIsSocialMediaKitOpen(false)}
        lang={lang}
      />

      {/* Official RAK Restaurant & Bakery Partner Pitch Modal */}
      <RestaurantPartnerModal
        isOpen={isPartnerModalOpen}
        onClose={() => setIsPartnerModalOpen(false)}
        lang={lang}
        onOpenKitchenDemo={() => setViewMode('merchant')}
      />

      {/* UAE PDPL Legal Consent Modal */}
      <LegalConsentModal
        isOpen={isLegalConsentOpen}
        onAccept={() => {
          localStorage.setItem('flaster_legal_accepted', 'true');
          setIsLegalConsentOpen(false);
        }}
        lang={lang}
      />

      {/* Official Website QR Code Modal (https://flaster.ae) */}
      <WebsiteQRModal
        isOpen={isWebsiteQROpen}
        onClose={() => setIsWebsiteQROpen(false)}
        lang={lang}
      />

      {/* Non-intrusive PWA Update Banner (only shown if update awaits user confirmation) */}
      <PWAUpdateBanner lang={lang} />

      {/* Privacy & Anonymous Usage Statistics Notice Banner */}
      <AnalyticsConsentBanner
        lang={lang}
        onOpenPrivacy={() => {
          setLegalInitialTab('privacy');
          setIsLegalModalOpen(true);
        }}
      />

    </div>
  );
}
