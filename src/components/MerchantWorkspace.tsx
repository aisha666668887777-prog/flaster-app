import React, { useState, useEffect, useRef } from 'react';
import { 
  Plus, 
  Store, 
  Clock, 
  TrendingUp, 
  CheckCircle2, 
  AlertCircle, 
  DollarSign, 
  Layers, 
  Sparkles, 
  RotateCcw,
  Lock,
  QrCode,
  Search,
  CheckCircle,
  X,
  ShieldCheck,
  Bell, 
  Volume2, 
  VolumeX, 
  MessageSquare, 
  ChefHat, 
  Building2,
  CreditCard,
  Download,
  FileSpreadsheet,
  Banknote,
  Upload,
  Camera,
  Trash2,
  Utensils,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Leaf,
  Tag,
  Power,
  BellRing,
  BellOff,
  Calendar,
  Crown,
  Megaphone,
  Package,
  Check,
  Truck,
  Mail,
  Smartphone,
  RefreshCw,
  Send,
  AlertTriangle
} from 'lucide-react';
import {
  MerchantListing,
  Category,
  OfferSection,
  Language,
  Order,
  OrderWorkflowStatus,
  DynamicRegion,
  DynamicCategory,
  MerchantAccountPublicInfo,
  MerchantPartner,
} from '../types';
import { translations } from '../translations';
import { verifyPickupOnBackend } from '../firebase/orders';
import {
  isSurplusItemExpired,
  updateMerchantOpenStatusInFirestore,
  updateMerchantDeliveryStatusInFirestore,
  updateMerchantNotificationEmailInFirestore,
  updateMerchantPushStatusInFirestore,
} from '../firebase/db';
import { getAuthHeaders } from '../firebase/authHeaders';
import {
  isWebPushSupported,
  isIosSafariNotStandalone,
  detectDeviceLabel,
  getCurrentDevicePushSubscription,
  subscribeCurrentDeviceToPush,
  unsubscribeCurrentDeviceFromPush,
} from '../pwa/pushClient';
import { PWAInstallButton } from './PWAInstallButton';
import {
  CUSTOMER_SERVICE_FEE_AED,
  CUSTOMER_SERVICE_FEE_FILS,
  DEFAULT_PLATFORM_SETTINGS,
  MIN_MERCHANT_ITEM_PRICE_AED,
  PlatformSettings,
  SubscriptionTierId,
  aedToFils,
  filsToAed,
  calculateIncludedVatFils,
  getPlanDisplayDetails,
  resolveEffectiveMerchantCommission,
} from '../config/platformConfig';

interface MerchantWorkspaceProps {
  listings: MerchantListing[];
  orders: Order[];
  lang: Language;
  regions?: DynamicRegion[];
  categories?: DynamicCategory[];
  authenticatedMerchant?: MerchantAccountPublicInfo | null;
  merchantPartners?: MerchantPartner[];
  isMasterFounder?: boolean;
  initialTab?: 'inventory' | 'live_orders' | 'subscriptions' | 'settlements';
  onSelectMerchant?: (partner: MerchantPartner) => void;
  onToggleMerchantOpen?: (merchantId: string, isOpen: boolean) => void;
  onToggleMerchantDelivery?: (merchantId: string, offersDelivery: boolean) => void;
  onUpdateMerchantNotificationSettings?: (
    merchantId: string,
    updates: {
      notificationEmail?: string;
      pushEnabled?: boolean;
      pushSubscriptionCount?: number;
    }
  ) => void;
  onSubscriptionUpdated?: (updatedMerchant: MerchantPartner) => void;
  onUpdateStock: (id: string, delta: number) => void;
  onToggleStatus: (id: string) => void;
  onAddListing: (newListing: Omit<MerchantListing, 'id' | 'revenueAed'>) => void;
  onEditListing?: (id: string, updated: Partial<MerchantListing>) => void;
  onDeleteListing?: (id: string) => void;
  onMarkOrderCollected: (orderId: string, alreadyVerified?: boolean) => void;
  onUpdateOrderStatus?: (orderId: string, status: OrderWorkflowStatus) => void;
  onSwitchToMarketplace: () => void;
  onLogout: () => void;
  platformCommissionPercent?: number;
  platformSettings?: PlatformSettings;
}

export const MerchantWorkspace: React.FC<MerchantWorkspaceProps> = ({
  listings,
  orders,
  lang,
  regions = [],
  authenticatedMerchant = null,
  merchantPartners = [],
  isMasterFounder = false,
  initialTab = 'inventory',
  onSelectMerchant,
  onToggleMerchantOpen,
  onToggleMerchantDelivery,
  onUpdateMerchantNotificationSettings,
  onSubscriptionUpdated,
  onUpdateStock,
  onToggleStatus,
  onAddListing,
  onEditListing,
  onDeleteListing,
  onMarkOrderCollected,
  onUpdateOrderStatus,
  onSwitchToMarketplace,
  onLogout,
  platformCommissionPercent = 15,
  platformSettings,
}) => {
  const t = translations[lang];
  const isArabic = lang === 'ar';

  // Resolve live partner record from Firestore-synced merchantPartners
  const activePartnerRecord = merchantPartners.find(
    (m) =>
      authenticatedMerchant &&
      (m.id === authenticatedMerchant.merchantId || m.username === authenticatedMerchant.username)
  );
  const effectiveCommissionPercent = activePartnerRecord
    ? resolveEffectiveMerchantCommission(activePartnerRecord, platformSettings)
    : platformCommissionPercent;
  const activeStoreId = activePartnerRecord?.id || authenticatedMerchant?.merchantId || '';
  const activeStoreNameAr = activePartnerRecord?.nameAr || authenticatedMerchant?.nameAr || '';
  const activeStoreNameEn = activePartnerRecord?.name || authenticatedMerchant?.name || '';
  const activeStoreNeighborhood =
    activePartnerRecord?.neighborhoodAr ||
    activePartnerRecord?.neighborhood ||
    (isArabic ? 'رأس الخيمة' : 'Ras Al Khaimah');
  const isStoreOpen = activePartnerRecord ? activePartnerRecord.isOpen !== false : true;
  const isStoreDeliveryEnabled = Boolean(activePartnerRecord?.offersDelivery);

  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifiedSuccess, setVerifiedSuccess] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<'inventory' | 'live_orders' | 'subscriptions' | 'settlements'>(initialTab);
  const [pushStatus, setPushStatus] = useState<{
    configured: boolean;
    enabled: boolean;
    subscriptionCount: number;
    emailFallbackConfigured: boolean;
    emailProvider: string;
    loaded: boolean;
  }>({
    configured: false,
    enabled: Boolean(activePartnerRecord?.pushEnabled),
    subscriptionCount: activePartnerRecord?.pushSubscriptionCount || 0,
    emailFallbackConfigured: false,
    emailProvider: 'none',
    loaded: false,
  });
  const [thisDeviceSubscribed, setThisDeviceSubscribed] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [fallbackEmailInput, setFallbackEmailInput] = useState<string>(
    activePartnerRecord?.notificationEmail || ''
  );
  const [fallbackEmailSaving, setFallbackEmailSaving] = useState(false);
  const [fallbackEmailFeedback, setFallbackEmailFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showSubscriptionBanner, setShowSubscriptionBanner] = useState(true);
  const [subCheckoutLoadingTier, setSubCheckoutLoadingTier] = useState<SubscriptionTierId | null>(null);
  const [subAutoRenew, setSubAutoRenew] = useState<boolean>(activePartnerRecord?.autoRenew ?? true);
  const [isSavingAutoRenew, setIsSavingAutoRenew] = useState(false);
  const [subStatusFeedback, setSubStatusFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingSandboxSub, setPendingSandboxSub] = useState<{
    intentId: string;
    tier: SubscriptionTierId;
    amountAed: number;
    autoRenew: boolean;
  } | null>(null);
  const [isConfirmingSandboxSub, setIsConfirmingSandboxSub] = useState(false);
  const [isCancellingSub, setIsCancellingSub] = useState(false);
  const [kitchenChimeEnabled, setKitchenChimeEnabled] = useState(true);
  const [chimeTestFeedback, setChimeTestFeedback] = useState<string | null>(null);
  const [isTogglingOpen, setIsTogglingOpen] = useState(false);
  const [isTogglingDelivery, setIsTogglingDelivery] = useState(false);
  const [showExpiredListings, setShowExpiredListings] = useState(false);
  const [priceValidationError, setPriceValidationError] = useState<string | null>(null);
  const [imageValidationError, setImageValidationError] = useState<string | null>(null);
  const [bankName, setBankName] = useState('بنك أبوظبي الأول (FAB) / Wio Bank');
  const [wioIban, setWioIban] = useState(activePartnerRecord?.iban || '');

  useEffect(() => {
    setWorkspaceTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setFallbackEmailInput(activePartnerRecord?.notificationEmail || '');
  }, [activePartnerRecord?.id, activePartnerRecord?.notificationEmail]);

  // Load real Web Push + Email Fallback status from server and inspect current device subscription
  const refreshPushNotificationStatus = async (merchantId: string) => {
    if (!merchantId) return;
    try {
      const headers = await getAuthHeaders();
      const [statusRes, localSub] = await Promise.all([
        fetch(`/api/push/status/${encodeURIComponent(merchantId)}`, { headers }),
        getCurrentDevicePushSubscription(),
      ]);
      const data = await statusRes.json();
      if (statusRes.ok && data?.success) {
        setPushStatus({
          configured: Boolean(data.configured),
          enabled: Boolean(data.enabled),
          subscriptionCount: Number(data.subscriptionCount || 0),
          emailFallbackConfigured: Boolean(data.emailFallbackConfigured),
          emailProvider: data.emailProvider || 'none',
          loaded: true,
        });
        if (typeof data.notificationEmail === 'string' && data.notificationEmail) {
          setFallbackEmailInput((prev) => prev || data.notificationEmail);
        }
        const serverEndpoints: string[] = Array.isArray(data.subscriptions)
          ? data.subscriptions.map((s: { endpoint?: string }) => s.endpoint || '')
          : [];
        setThisDeviceSubscribed(Boolean(localSub && serverEndpoints.includes(localSub.endpoint)));
      } else {
        setThisDeviceSubscribed(Boolean(localSub));
      }
    } catch {
      const localSub = await getCurrentDevicePushSubscription();
      setThisDeviceSubscribed(Boolean(localSub));
    }
  };

  useEffect(() => {
    if (!activeStoreId) return;
    void refreshPushNotificationStatus(activeStoreId);
  }, [activeStoreId]);

  // Listen to real-time Service Worker Web Push messages while dashboard tab is open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'FLASTER_NEW_ORDER_PUSH') {
        if (kitchenChimeEnabled) {
          try {
            playKitchenBell();
          } catch {
            // ignore Web Audio autoplay restriction
          }
        }
        try {
          navigator.vibrate?.([300, 120, 300, 120, 450]);
        } catch {
          // ignore unsupported vibrate API
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [kitchenChimeEnabled]);

  const handleEnableOrderNotifications = async () => {
    if (!activeStoreId) return;
    setPushLoading(true);
    setPushFeedback(null);

    try {
      if (isIosSafariNotStandalone()) {
        setPushFeedback({
          ok: false,
          text: isArabic
            ? 'على جهاز iPhone/iPad، يرجى أولاً تثبيت التطبيق على الشاشة الرئيسية (Add to Home Screen) ثم فتحه لتفعيل إشعارات الدفع.'
            : 'On iPhone/iPad, tap Share → Add to Home Screen first, then open the installed app to enable Web Push notifications.',
        });
        return;
      }

      if (!isWebPushSupported()) {
        setPushFeedback({
          ok: false,
          text: isArabic
            ? 'متصفحك الحالي لا يدعم إشعارات Web Push. يرجى استخدام Chrome أو Edge أو Safari المثبت، أو حفظ بريد الإشعارات الاحتياطي أدناه.'
            : 'Your current browser does not support Web Push. Use Chrome/Edge/Safari PWA, or set your fallback email below.',
        });
        return;
      }

      const keyRes = await fetch('/api/push/vapid-public-key');
      const keyData = await keyRes.json();
      if (!keyRes.ok || !keyData?.configured || !keyData?.publicKey) {
        setPushStatus((prev) => ({ ...prev, configured: false, loaded: true }));
        setPushFeedback({
          ok: false,
          text: isArabic
            ? 'مفاتيح Web Push (VAPID) غير مضبوطة بعد على الخادم. يرجى إضافة VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY أولاً.'
            : 'Web Push is not configured on the server yet. Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY environment variables first.',
        });
        return;
      }

      const { subscription, deviceLabel } = await subscribeCurrentDeviceToPush(keyData.publicKey);

      const headers = await getAuthHeaders();
      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: activeStoreId,
          subscription,
          deviceLabel: deviceLabel || detectDeviceLabel(),
        }),
      });
      const saveData = await saveRes.json();

      if (!saveRes.ok || !saveData?.success) {
        setPushFeedback({
          ok: false,
          text: saveData?.error || (isArabic ? 'تعذر حفظ اشتراك الإشعارات.' : 'Failed to save push subscription.'),
        });
        return;
      }

      const nextCount = Number(saveData.subscriptionCount || 1);
      setThisDeviceSubscribed(true);
      setPushStatus((prev) => ({
        ...prev,
        configured: true,
        enabled: true,
        subscriptionCount: nextCount,
        loaded: true,
      }));
      onUpdateMerchantNotificationSettings?.(activeStoreId, {
        pushEnabled: true,
        pushSubscriptionCount: nextCount,
      });
      void updateMerchantPushStatusInFirestore(activeStoreId, true, nextCount);

      setPushFeedback({
        ok: true,
        text: isArabic
          ? `تم تفعيل إشعارات الطلبات الفورية على هذا الجهاز ✓ (${nextCount} جهاز مسجّل)`
          : `Order notifications enabled on this device ✓ (${nextCount} subscribed device${nextCount === 1 ? '' : 's'})`,
      });
    } catch (err: unknown) {
      setPushFeedback({
        ok: false,
        text: err instanceof Error ? err.message : isArabic ? 'تعذر الاتصال بالخادم.' : 'Network error.',
      });
    } finally {
      setPushLoading(false);
    }
  };

  const handleDisableOrderNotifications = async () => {
    if (!activeStoreId) return;
    setPushLoading(true);
    setPushFeedback(null);
    try {
      const endpoint = await unsubscribeCurrentDeviceFromPush();
      if (endpoint) {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers,
          body: JSON.stringify({ merchantId: activeStoreId, endpoint }),
        });
        const data = await res.json();
        const nextCount = Number(data?.subscriptionCount ?? 0);
        const stillEnabled = nextCount > 0;
        setThisDeviceSubscribed(false);
        setPushStatus((prev) => ({
          ...prev,
          enabled: stillEnabled,
          subscriptionCount: nextCount,
        }));
        onUpdateMerchantNotificationSettings?.(activeStoreId, {
          pushEnabled: stillEnabled,
          pushSubscriptionCount: nextCount,
        });
        void updateMerchantPushStatusInFirestore(activeStoreId, stillEnabled, nextCount);
      } else {
        setThisDeviceSubscribed(false);
      }
      setPushFeedback({
        ok: true,
        text: isArabic
          ? 'تم إيقاف إشعارات الطلبات على هذا الجهاز.'
          : 'Order notifications disabled on this device.',
      });
    } catch {
      setPushFeedback({
        ok: false,
        text: isArabic ? 'تعذر إيقاف الاشتراك.' : 'Failed to disable notifications on this device.',
      });
    } finally {
      setPushLoading(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!activeStoreId) return;
    setPushTesting(true);
    setPushFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({ merchantId: activeStoreId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setPushFeedback({
          ok: false,
          text:
            data?.error ||
            (isArabic ? 'تعذر إرسال إشعار تجريبي.' : 'Could not send test push notification.'),
        });
        return;
      }
      setPushFeedback({
        ok: true,
        text: isArabic
          ? `تم إرسال إشعار تجريبي بصوت واهتزاز إلى ${data.sentCount} جهاز ✓`
          : `Test push notification sent to ${data.sentCount} subscribed device(s) ✓`,
      });
    } catch {
      setPushFeedback({
        ok: false,
        text: isArabic ? 'تعذر الاتصال بالخادم.' : 'Network error while sending test push.',
      });
    } finally {
      setPushTesting(false);
    }
  };

  const handleSaveFallbackEmail = async () => {
    if (!activeStoreId) return;
    setFallbackEmailSaving(true);
    setFallbackEmailFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/push/email-settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          merchantId: activeStoreId,
          notificationEmail: fallbackEmailInput.trim().toLowerCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFallbackEmailFeedback({
          ok: false,
          text: data?.error || (isArabic ? 'تعذر حفظ البريد الإلكتروني الاحتياطي.' : 'Could not save fallback email.'),
        });
        return;
      }
      const savedEmail = data.notificationEmail || '';
      setFallbackEmailInput(savedEmail);
      onUpdateMerchantNotificationSettings?.(activeStoreId, { notificationEmail: savedEmail });
      void updateMerchantNotificationEmailInFirestore(activeStoreId, savedEmail);
      setFallbackEmailFeedback({
        ok: true,
        text: savedEmail
          ? isArabic
            ? `تم حفظ البريد الاحتياطي (${savedEmail}) بنجاح ✓`
            : `Fallback email saved (${savedEmail}) ✓`
          : isArabic
            ? 'تم مسح البريد الاحتياطي.'
            : 'Fallback email cleared.',
      });
    } catch {
      setFallbackEmailFeedback({
        ok: false,
        text: isArabic ? 'تعذر الاتصال بالخادم.' : 'Network error.',
      });
    } finally {
      setFallbackEmailSaving(false);
    }
  };

  useEffect(() => {
    if (typeof activePartnerRecord?.autoRenew === 'boolean') {
      setSubAutoRenew(activePartnerRecord.autoRenew);
    }
  }, [activePartnerRecord?.id, activePartnerRecord?.autoRenew]);

  const handleToggleAutoRenew = async () => {
    const nextValue = !subAutoRenew;
    setSubAutoRenew(nextValue);
    if (!activeStoreId) return;
    setIsSavingAutoRenew(true);
    setSubStatusFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/payments/subscription-autorenew', {
        method: 'POST',
        headers,
        body: JSON.stringify({ merchantId: activeStoreId, autoRenew: nextValue }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.merchant) {
        onSubscriptionUpdated?.(data.merchant);
        setSubStatusFeedback({
          type: 'success',
          text: nextValue
            ? isArabic
              ? 'تم تفعيل التجديد والتحويل التلقائي الشهري لمتجرك.'
              : 'Monthly automatic renewal enabled for your store.'
            : isArabic
              ? 'تم إيقاف التجديد التلقائي الشهري — يمكنك التجديد يدوياً في أي وقت.'
              : 'Monthly automatic renewal paused — you can renew manually anytime.',
        });
      } else {
        setSubAutoRenew(!nextValue);
        setSubStatusFeedback({
          type: 'error',
          text: data.error || (isArabic ? 'تعذر حفظ إعداد التجديد التلقائي.' : 'Could not save auto-renewal setting.'),
        });
      }
    } catch {
      setSubAutoRenew(!nextValue);
      setSubStatusFeedback({
        type: 'error',
        text: isArabic ? 'تعذر الاتصال بالخادم لحفظ الإعداد.' : 'Network error while saving auto-renewal.',
      });
    } finally {
      setIsSavingAutoRenew(false);
    }
  };

  const handleStartPlanSwitch = async (targetTier: SubscriptionTierId) => {
    if (!activeStoreId) {
      setSubStatusFeedback({
        type: 'error',
        text: isArabic
          ? 'يرجى تحديد متجر فعّال من الأعلى أولاً لتغيير باقته.'
          : 'Please select an active store first before switching plans.',
      });
      return;
    }

    setSubCheckoutLoadingTier(targetTier);
    setSubStatusFeedback(null);
    setPendingSandboxSub(null);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/payments/subscription-checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tier: targetTier,
          merchantId: activeStoreId,
          autoRenew: subAutoRenew,
          originUrl: window.location.origin,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setSubStatusFeedback({
          type: 'error',
          text: data.error || (isArabic ? 'تعذر بدء عملية تغيير الباقة.' : 'Could not start plan switch checkout.'),
        });
        return;
      }

      if (data.autoActivated && data.merchant) {
        onSubscriptionUpdated?.(data.merchant);
        setSubStatusFeedback({
          type: 'success',
          text: isArabic
            ? `تم تغيير وتفعيل باقة ${targetTier.toUpperCase()} لمتجرك بنجاح فوراً!`
            : `Your store is now active on the ${targetTier.toUpperCase()} plan!`,
        });
        return;
      }

      if (typeof data.redirectUrl === 'string' && data.redirectUrl.startsWith('https://')) {
        window.location.href = data.redirectUrl;
        return;
      }

      if (data.provider === 'sandbox' && data.intentId) {
        setPendingSandboxSub({
          intentId: data.intentId,
          tier: targetTier,
          amountAed: Number(data.amountAed || 0),
          autoRenew: Boolean(data.autoRenew ?? subAutoRenew),
        });
      }
    } catch {
      setSubStatusFeedback({
        type: 'error',
        text: isArabic
          ? 'حدث خطأ أثناء الاتصال ببوابة الدفع. يرجى المحاولة مرة أخرى.'
          : 'Network error connecting to payment gateway. Please try again.',
      });
    } finally {
      setSubCheckoutLoadingTier(null);
    }
  };

  const handleConfirmSandboxSubscription = async () => {
    if (!pendingSandboxSub || !activeStoreId) return;
    setIsConfirmingSandboxSub(true);
    setSubStatusFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/payments/subscription-confirm', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          intentId: pendingSandboxSub.intentId,
          merchantId: activeStoreId,
          tier: pendingSandboxSub.tier,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.paid && data.merchant) {
        onSubscriptionUpdated?.(data.merchant);
        setPendingSandboxSub(null);
        setSubStatusFeedback({
          type: 'success',
          text: isArabic
            ? `🎉 تم تغيير باقة متجرك إلى ${pendingSandboxSub.tier.toUpperCase()} وتفعيل جميع مزاياها فوراً!`
            : `🎉 Your store has switched to the ${pendingSandboxSub.tier.toUpperCase()} plan immediately!`,
        });
      } else {
        setSubStatusFeedback({
          type: 'error',
          text: data.error || (isArabic ? 'تعذر تأكيد تفعيل الباقة.' : 'Could not confirm plan activation.'),
        });
      }
    } catch {
      setSubStatusFeedback({
        type: 'error',
        text: isArabic ? 'حدث خطأ أثناء تأكيد الدفع.' : 'Network error while confirming subscription.',
      });
    } finally {
      setIsConfirmingSandboxSub(false);
    }
  };

  const handleCancelMonthlySubscription = async () => {
    if (!activeStoreId) return;
    setIsCancellingSub(true);
    setSubStatusFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/payments/subscription-cancel', {
        method: 'POST',
        headers,
        body: JSON.stringify({ merchantId: activeStoreId }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.merchant) {
        setSubAutoRenew(false);
        onSubscriptionUpdated?.(data.merchant);
        setSubStatusFeedback({
          type: 'success',
          text: isArabic
            ? 'تم إيقاف التجديد الشهري التلقائي بنجاح. لن يتم خصم مبلغ للشهر القادم، ويمكنك الاشتراك في أي باقة أخرى متى شئت.'
            : 'Monthly auto-renewal has been stopped. You will not be billed next month and can switch to any plan anytime.',
        });
      } else {
        setSubStatusFeedback({
          type: 'error',
          text: data.error || (isArabic ? 'تعذر إيقاف التجديد الشهري.' : 'Could not cancel monthly renewal.'),
        });
      }
    } catch {
      setSubStatusFeedback({
        type: 'error',
        text: isArabic ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'Network error cancelling renewal.',
      });
    } finally {
      setIsCancellingSub(false);
    }
  };
  const [isIbanEditing, setIsIbanEditing] = useState(false);
  const [statementSuccessMsg, setStatementSuccessMsg] = useState<string | null>(null);

  const activeTier = activePartnerRecord?.subscriptionTier;
  const activeStorePhone = activePartnerRecord?.phone || authenticatedMerchant?.phone || '';
  const supportWhatsappDigits = (
    platformSettings?.supportWhatsappDigits ||
    DEFAULT_PLATFORM_SETTINGS.supportWhatsappDigits
  ).replace(/[^0-9]/g, '');

  const subRenewsMs = activePartnerRecord?.subscriptionRenewsAt
    ? Date.parse(activePartnerRecord.subscriptionRenewsAt)
    : NaN;
  const subDaysRemaining = Number.isFinite(subRenewsMs)
    ? Math.ceil((subRenewsMs - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  const isSubscriptionExpired = Boolean(
    activeTier &&
      activeTier !== 'custom' &&
      (activePartnerRecord?.subscriptionStatus === 'expired' ||
        (subDaysRemaining !== null && subDaysRemaining <= 0))
  );
  const isSubscriptionExpiringSoon = Boolean(
    activeTier &&
      activeTier !== 'custom' &&
      !isSubscriptionExpired &&
      subDaysRemaining !== null &&
      subDaysRemaining <= 3
  );

  // Sync monthly subscription expiry status with server & trigger automatic WhatsApp reminder if expired
  useEffect(() => {
    if (!activeStoreId || !activeTier || activeTier === 'custom' || !activePartnerRecord?.subscriptionRenewsAt) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/payments/subscription-check-expiry', {
          method: 'POST',
          headers,
          body: JSON.stringify({ merchantId: activeStoreId }),
        });
        const data = await res.json();
        if (!cancelled && res.ok && data.success && data.merchant && data.expired) {
          onSubscriptionUpdated?.(data.merchant);
        }
      } catch {
        // Non-blocking background check
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId, activeTier, activePartnerRecord?.subscriptionRenewsAt]);

  // Loud 5-Minute Continuous Kitchen Alarm Engine (300 seconds) + Real Browser Notifications
  const ALARM_DURATION_SECONDS = 300; // Full 5 minutes
  const [isAlarmRinging, setIsAlarmRinging] = useState(false);
  const [alarmSecondsLeft, setAlarmSecondsLeft] = useState(0);
  const [alarmOrderBannerText, setAlarmOrderBannerText] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const audioCtxRef = useRef<AudioContext | null>(null);
  const alarmSoundIntervalRef = useRef<number | null>(null);
  const alarmCountdownIntervalRef = useRef<number | null>(null);

  const ensureAudioContext = (): AudioContext | null => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  // High-volume piercing restaurant kitchen siren-bell burst (maximized via DynamicsCompressor)
  const playLoudKitchenAlarmBurst = () => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, ctx.currentTime);
      compressor.knee.setValueAtTime(10, ctx.currentTime);
      compressor.ratio.setValueAtTime(12, ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, ctx.currentTime);
      compressor.release.setValueAtTime(0.15, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(1.0, ctx.currentTime);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // 6 intense alternating high-impact pulses per burst (~1.6 seconds loud ring)
      const freqs: [number, number][] = [
        [987.77, 1479.98], // B5 + F#6
        [1318.51, 1760.0], // E6 + A6
        [987.77, 1479.98],
        [1318.51, 1760.0],
        [1174.66, 1567.98], // D6 + G6
        [1567.98, 2093.0], // G6 + C7
      ];

      freqs.forEach(([f1, f2], idx) => {
        const start = ctx.currentTime + idx * 0.25;
        const duration = 0.22;

        const osc1 = ctx.createOscillator();
        const g1 = ctx.createGain();
        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(f1, start);
        g1.gain.setValueAtTime(0.9, start);
        g1.gain.setValueAtTime(0.9, start + duration - 0.03);
        g1.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc1.connect(g1);
        g1.connect(compressor);
        osc1.start(start);
        osc1.stop(start + duration);

        const osc2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        osc2.type = 'square';
        osc2.frequency.setValueAtTime(f2, start + 0.03);
        g2.gain.setValueAtTime(0.85, start + 0.03);
        g2.gain.setValueAtTime(0.85, start + duration - 0.03);
        g2.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc2.connect(g2);
        g2.connect(compressor);
        osc2.start(start + 0.03);
        osc2.stop(start + duration);
      });

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([350, 120, 350, 120, 500]);
      }
    } catch {
      // Ignore browser autoplay restrictions until user interacts
    }
  };

  const stopKitchenAlarm = () => {
    if (alarmSoundIntervalRef.current !== null) {
      window.clearInterval(alarmSoundIntervalRef.current);
      alarmSoundIntervalRef.current = null;
    }
    if (alarmCountdownIntervalRef.current !== null) {
      window.clearInterval(alarmCountdownIntervalRef.current);
      alarmCountdownIntervalRef.current = null;
    }
    setIsAlarmRinging(false);
    setAlarmSecondsLeft(0);
    setAlarmOrderBannerText(null);
  };

  const startKitchenAlarm = (bannerMessage?: string) => {
    stopKitchenAlarm();
    setIsAlarmRinging(true);
    setAlarmSecondsLeft(ALARM_DURATION_SECONDS);
    setAlarmOrderBannerText(
      bannerMessage ||
        (isArabic
          ? 'طلب جديد وصل إلى متجرك! ستستمر الرنة القوية لمدة 5 دقائق حتى تضغط على إيقاف.'
          : 'New order received for your store! Loud alarm will ring for 5 minutes until stopped.')
    );

    playLoudKitchenAlarmBurst();
    alarmSoundIntervalRef.current = window.setInterval(() => {
      playLoudKitchenAlarmBurst();
    }, 2100);

    const endsAt = Date.now() + ALARM_DURATION_SECONDS * 1000;
    alarmCountdownIntervalRef.current = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setAlarmSecondsLeft(remaining);
      if (remaining <= 0) {
        stopKitchenAlarm();
      }
    }, 1000);
  };

  // Cleanup active alarm intervals on unmount
  useEffect(() => {
    return () => {
      if (alarmSoundIntervalRef.current !== null) window.clearInterval(alarmSoundIntervalRef.current);
      if (alarmCountdownIntervalRef.current !== null) window.clearInterval(alarmCountdownIntervalRef.current);
    };
  }, []);

  const playKitchenBell = () => {
    playLoudKitchenAlarmBurst();
  };

  const handleEnableDeviceNotifications = async () => {
    ensureAudioContext();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setChimeTestFeedback(
        isArabic
          ? '⚠️ هذا المتصفح لا يدعم إشعارات النظام — لكن تنبيه الطلبات القوي (5 دقائق) وإشعارات واتساب التلقائية مفعّلة.'
          : '⚠️ Browser system notifications are unsupported here, but the 5-minute loud alarm and WhatsApp alerts remain active.'
      );
      setTimeout(() => setChimeTestFeedback(null), 4500);
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      if (result === 'granted') {
        playLoudKitchenAlarmBurst();
        new Notification(isArabic ? '🔔 تم تفعيل إشعارات طلبات متجرك في فلاستر' : '🔔 Flaster Store Order Alerts Active', {
          body: isArabic
            ? 'ستصلك تنبيهات فورية ورنة قوية لمدة 5 دقائق عند وصول أي طلب جديد لمتجرك.'
            : 'You will receive instant alerts and a loud 5-minute alarm on every new store order.',
          requireInteraction: true,
        });
        setChimeTestFeedback(
          isArabic
            ? '✓ تم تفعيل إشعارات الجهاز والصوت العالي بنجاح!'
            : '✓ Device notifications and loud audio alarm activated!'
        );
      } else {
        setChimeTestFeedback(
          isArabic
            ? '⚠️ يرجى السماح بالإشعارات من إعدادات المتصفح لتصل التنبيهات فوراً.'
            : '⚠️ Please allow notifications in browser settings to receive alerts.'
        );
      }
      setTimeout(() => setChimeTestFeedback(null), 4500);
    } catch {
      // Ignore notification request errors
    }
  };

  const handleToggleStoreOpen = async () => {
    if (!activeStoreId || isTogglingOpen) return;
    const nextOpen = !isStoreOpen;
    setIsTogglingOpen(true);
    try {
      if (onToggleMerchantOpen) {
        onToggleMerchantOpen(activeStoreId, nextOpen);
      }
      void updateMerchantOpenStatusInFirestore(activeStoreId, nextOpen);
      try {
        const headers = await getAuthHeaders();
        await fetch(`/api/finance/merchants/${encodeURIComponent(activeStoreId)}/open-status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ isOpen: nextOpen }),
        });
      } catch {
        // Firestore & UI state already updated
      }
      setChimeTestFeedback(
        nextOpen
          ? isArabic
            ? '🟢 تم فتح المتجر الآن — يمكن للزبائن مشاهدة العروض والطلب مباشرة!'
            : '🟢 Store is now OPEN — customers can place orders!'
          : isArabic
            ? '🔴 تم إغلاق المتجر مؤقتاً — لن يتمكن الزبائن من الطلب حتى تعيد فتحه.'
            : '🔴 Store is now CLOSED — new customer orders are paused until you reopen.'
      );
      setTimeout(() => setChimeTestFeedback(null), 4500);
    } finally {
      setIsTogglingOpen(false);
    }
  };

  const handleToggleStoreDelivery = async () => {
    if (!activeStoreId || isTogglingDelivery) return;
    const nextOffersDelivery = !isStoreDeliveryEnabled;
    setIsTogglingDelivery(true);
    try {
      if (onToggleMerchantDelivery) {
        onToggleMerchantDelivery(activeStoreId, nextOffersDelivery);
      }
      void updateMerchantDeliveryStatusInFirestore(activeStoreId, nextOffersDelivery);
      try {
        const headers = await getAuthHeaders();
        await fetch(`/api/finance/merchants/${encodeURIComponent(activeStoreId)}/delivery-status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ offersDelivery: nextOffersDelivery }),
        });
      } catch {
        // Firestore & UI state already updated
      }
      setChimeTestFeedback(
        nextOffersDelivery
          ? isArabic
            ? '🚚 تم تفعيل توصيل المطعم المباشر — سيظهر خيار التوصيل للزبائن عند الطلب من متجرك.'
            : '🚚 Store direct delivery ENABLED — customers can now choose delivery at checkout.'
          : isArabic
            ? '🏪 تم إيقاف التوصيل — ستكون الطلبات للاستلام المباشر من الفرع فقط.'
            : '🏪 Direct delivery disabled — orders will be self-pickup only.'
      );
      setTimeout(() => setChimeTestFeedback(null), 4500);
    } finally {
      setIsTogglingDelivery(false);
    }
  };

  // Automatically trigger 5-minute loud alarm + browser system notification when a new order arrives
  const prevOrdersCountRef = useRef(orders.length);
  useEffect(() => {
    if (orders.length > prevOrdersCountRef.current) {
      const latestOrder = orders[0];
      const summary = latestOrder
        ? isArabic
          ? `🔔 طلب جديد (${latestOrder.code}) — ${latestOrder.item?.title?.ar || ''} • ${latestOrder.customerName || 'عميل'}`
          : `🔔 New Order (${latestOrder.code}) — ${latestOrder.item?.title?.en || ''}`
        : undefined;

      if (kitchenChimeEnabled) {
        startKitchenAlarm(summary);
      }

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(
            isArabic ? '🚨 طلب جديد في متجرك على فلاستر!' : '🚨 New Store Order on Flaster!',
            {
              body: summary || (isArabic ? 'افتح بوابة الشركاء فوراً لتجهيز الطلب.' : 'Open Partner Portal now.'),
              requireInteraction: true,
              tag: latestOrder?.id || `order-${Date.now()}`,
            }
          );
        } catch {
          // Ignore notification errors
        }
      }
    }
    prevOrdersCountRef.current = orders.length;
  }, [orders.length, kitchenChimeEnabled]);

  const handleVerifyCodeDirectly = async (targetOrder?: Order, codeToTest?: string) => {
    const rawInput = (codeToTest || verifyCodeInput).trim();
    const rawDigits = rawInput.replace(/[^0-9]/g, '');

    let matchedOrder: Order | undefined = targetOrder;
    if (!matchedOrder && rawInput) {
      matchedOrder = orders.find(
        (o) =>
          o.code.toLowerCase().includes(rawInput.toLowerCase()) ||
          (rawDigits.length >= 3 && o.code.replace(/[^0-9]/g, '').includes(rawDigits)) ||
          Boolean(o.pickupCode && o.pickupCode === rawDigits)
      );
    }

    if (!matchedOrder && (!rawDigits || rawDigits.length < 3)) {
      setVerifyError(
        isArabic
          ? 'يرجى إدخال رقم التذكرة أو الضغط على زر "تسليم الطلب ✓" بجانب الطلب أدناه.'
          : 'Please enter a valid ticket code or click "Hand Over ✓" next to the order below.'
      );
      return;
    }

    setIsVerifying(true);
    setVerifyError(null);

    try {
      const orderIdToVerify = matchedOrder?.id || '';
      if (!orderIdToVerify) {
        setVerifyError(
          isArabic
            ? 'لم يتم العثور على طلب مطابق لهذا الرمز. اختر الطلب من القائمة أدناه مباشرة.'
            : 'No matching order found. Select the order from the list below.'
        );
        return;
      }

      const pickupDigits =
        rawDigits.length === 6
          ? rawDigits
          : matchedOrder?.pickupCode || rawDigits.padStart(6, '0');

      const res = await verifyPickupOnBackend({
        orderId: orderIdToVerify,
        pickupCode: pickupDigits,
        verifiedBy: 'merchant_counter',
      });

      if (!res.success) {
        setVerifyError(
          res.error ||
            (isArabic
              ? 'فشل التحقق من رمز الاستلام على الخادم. يرجى التأكد من الرمز وحالة الطلب.'
              : 'Pickup verification failed on server. Check code and order readiness.')
        );
        return;
      }

      onMarkOrderCollected(orderIdToVerify, true);
      if (kitchenChimeEnabled) playKitchenBell();
      setVerifiedSuccess(
        res.message ||
          (isArabic
            ? `✓ تم التحقق من التذكرة (${matchedOrder?.code || orderIdToVerify}) وتسليم الطلب للزبون بنجاح!`
            : `✓ Ticket (${matchedOrder?.code || orderIdToVerify}) verified and order handed over!`)
      );
      setVerifyCodeInput('');
      setVerifyError(null);
      setTimeout(() => setVerifiedSuccess(null), 5000);
    } catch (err: unknown) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : isArabic
            ? 'حدث خطأ أثناء التحقق من رمز الاستلام.'
            : 'An error occurred while verifying the pickup code.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Lock background body scroll whenever modal is open to prevent scroll-leak bug
  useEffect(() => {
    if (showBroadcastModal || showVerifyModal) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [showBroadcastModal, showVerifyModal]);

  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    restaurantName: activeStoreNameAr || activeStoreNameEn || '',
    neighborhood: activePartnerRecord?.neighborhood || 'Al Hamra Village',
    title: '',
    titleAr: '',
    category: (activePartnerRecord?.category || 'restaurants_cafeterias') as Category,
    offerType: 'surplus' as OfferSection,
    imageUrl: '',
    stock: 5,
    originalPrice: 45,
    discountedPrice: 20,
    pickupWindow: '20:00 - 22:30',
    expiryHours: 4,
    allergens: '',
    ingredients: '',
  });

  // Sync form restaurant defaults whenever the selected/authenticated store updates
  useEffect(() => {
    setFormData((prev) => ({
      ...prev,
      restaurantName: activeStoreNameAr || activeStoreNameEn || prev.restaurantName,
      neighborhood: activePartnerRecord?.neighborhood || prev.neighborhood,
      category: (activePartnerRecord?.category || prev.category) as Category,
    }));
    if (activePartnerRecord?.iban) {
      setWioIban(activePartnerRecord.iban);
    }
  }, [activeStoreNameAr, activeStoreNameEn, activePartnerRecord?.neighborhood, activePartnerRecord?.category, activePartnerRecord?.iban]);

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const rawData = event.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 720;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.72);
          setFormData((prev) => ({ ...prev, imageUrl: compressed }));
          setImageValidationError(null);
          setFormSubmitError(null);
        } else {
          setFormData((prev) => ({ ...prev, imageUrl: rawData }));
          setImageValidationError(null);
          setFormSubmitError(null);
        }
      };
      img.src = rawData;
    };
    reader.readAsDataURL(file);
  };

  // Auto-hide expired items unless merchant toggles showExpiredListings
  const visibleListings = listings.filter((item) => {
    const expired = isSurplusItemExpired(item.expiryTime) || item.status === 'expired';
    if (expired && !showExpiredListings) return false;
    return true;
  });

  const expiredCount = listings.filter((item) => isSurplusItemExpired(item.expiryTime) || item.status === 'expired').length;
  const totalSalvagedRevenue = listings.reduce((sum, item) => sum + item.revenueAed, 0);
  const totalStockLeft = visibleListings.reduce((sum, item) => sum + item.stock, 0);
  const activeListingsCount = visibleListings.filter((item) => item.status === 'active').length;
  const activeOrdersCount = orders.filter((o) => o.status === 'active').length;

  const handleOpenEditModal = (item: MerchantListing) => {
    setEditingListingId(item.id);
    setPriceValidationError(null);
    setImageValidationError(null);
    let remainingHours = 4;
    if (item.expiryTime) {
      const parsedExp = Date.parse(item.expiryTime);
      if (!Number.isNaN(parsedExp) && parsedExp > Date.now()) {
        const hrs = Math.round((parsedExp - Date.now()) / (3600 * 1000));
        if (hrs >= 600) remainingHours = 720;
        else if (hrs >= 420) remainingHours = 504;
        else if (hrs >= 250) remainingHours = 336;
        else if (hrs >= 100) remainingHours = 168;
        else if (hrs >= 16) remainingHours = 24;
        else remainingHours = Math.max(1, hrs);
      }
    }
    setFormData({
      restaurantName: item.merchantNameAr || item.merchantName || activeStoreNameAr || '',
      neighborhood: item.neighborhood || activePartnerRecord?.neighborhood || 'Al Hamra Village',
      title: item.title,
      titleAr: item.titleAr || item.title,
      category: item.category,
      offerType: item.offerType === 'discounted' ? 'discounted' : 'surplus',
      imageUrl: item.imageUrl || '',
      stock: item.stock,
      originalPrice: Math.max(0, item.originalPrice),
      discountedPrice: Math.max(0, item.discountedPrice),
      pickupWindow: item.pickupWindow,
      expiryHours: remainingHours,
      allergens: item.allergens ? item.allergens.join(', ') : '',
      ingredients: item.ingredients || '',
    });
    setShowBroadcastModal(true);
  };

  const handleSubmitBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    setPriceValidationError(null);
    setImageValidationError(null);
    setFormSubmitError(null);

    const resolvedTitleAr = formData.titleAr.trim();
    const resolvedTitleEn = formData.title.trim();
    if (!resolvedTitleAr && !resolvedTitleEn) {
      setFormSubmitError(
        isArabic
          ? 'يرجى كتابة اسم الوجبة أو العرض أولاً قبل النشر.'
          : 'Please enter the meal or offer name before publishing.'
      );
      return;
    }

    // Strictly require real uploaded product photo (no photo bank allowed)
    if (!formData.imageUrl || !formData.imageUrl.trim()) {
      const msg = isArabic
        ? 'يجب رفع صورة حقيقية للمنتج أو العرض من جهازك أو الكاميرا قبل النشر.'
        : 'You must upload a real photo of your product or offer before publishing.';
      setImageValidationError(msg);
      setFormSubmitError(msg);
      return;
    }

    if (!Number.isFinite(formData.discountedPrice) || formData.discountedPrice < MIN_MERCHANT_ITEM_PRICE_AED) {
      const msg = isArabic
        ? 'يرجى إدخال سعر بيع صحيح أكبر من 0 درهم.'
        : 'Please enter a valid selling price greater than 0 AED.';
      setPriceValidationError(msg);
      setFormSubmitError(msg);
      return;
    }

    const safeStock = Math.max(1, Math.round(Number(formData.stock) || 1));
    const safeStoreName =
      formData.restaurantName.trim() ||
      activeStoreNameAr ||
      activeStoreNameEn ||
      (isArabic ? 'شريك فلاستر' : 'Flaster Partner');
    const safePickupWindow = formData.pickupWindow.trim() || '20:00 - 22:30';
    const safeDiscountedPrice = Number(formData.discountedPrice);
    const safeOriginalPrice = Math.max(safeDiscountedPrice, Number(formData.originalPrice) || safeDiscountedPrice);

    const expiryIso = new Date(Date.now() + Math.max(1, formData.expiryHours) * 3600 * 1000).toISOString();
    const parsedAllergens = formData.allergens
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);

    if (editingListingId && onEditListing) {
      onEditListing(editingListingId, {
        title: resolvedTitleEn || resolvedTitleAr,
        titleAr: resolvedTitleAr || resolvedTitleEn,
        merchantName: safeStoreName,
        merchantNameAr: safeStoreName,
        neighborhood: formData.neighborhood,
        category: formData.category,
        offerType: formData.offerType,
        imageUrl: formData.imageUrl,
        stock: safeStock,
        originalPrice: safeOriginalPrice,
        discountedPrice: safeDiscountedPrice,
        pickupWindow: safePickupWindow,
        expiryTime: expiryIso,
        allergens: parsedAllergens,
        ingredients: formData.ingredients,
        ingredientsAr: formData.ingredients,
      });
    } else {
      onAddListing({
        title: resolvedTitleEn || resolvedTitleAr,
        titleAr: resolvedTitleAr || resolvedTitleEn,
        merchantName: safeStoreName,
        merchantNameAr: safeStoreName,
        neighborhood: formData.neighborhood,
        category: formData.category,
        offerType: formData.offerType,
        imageUrl: formData.imageUrl,
        stock: safeStock,
        initialStock: safeStock,
        originalPrice: safeOriginalPrice,
        discountedPrice: safeDiscountedPrice,
        pickupWindow: safePickupWindow,
        expiryTime: expiryIso,
        allergens: parsedAllergens,
        ingredients: formData.ingredients,
        ingredientsAr: formData.ingredients,
        status: 'active',
      });
    }

    setEditingListingId(null);
    setPriceValidationError(null);
    setImageValidationError(null);
    setFormSubmitError(null);
    setFormData({
      restaurantName: activeStoreNameAr || activeStoreNameEn || '',
      neighborhood: activePartnerRecord?.neighborhood || 'Al Hamra Village',
      title: '',
      titleAr: '',
      category: (activePartnerRecord?.category || 'restaurants_cafeterias') as Category,
      offerType: 'surplus',
      imageUrl: '',
      stock: 5,
      originalPrice: 45,
      discountedPrice: 20,
      pickupWindow: '20:00 - 22:30',
      expiryHours: 4,
      allergens: '',
      ingredients: '',
    });
    setShowBroadcastModal(false);
  };

  // Exact Integer-Fils Accounting Helper for Every Order (Cash vs Electronic Settlement)
  const computeOrderLedger = (o: Order) => {
    const qty = Math.max(1, o.quantity || 1);
    const merchantSubtotalFils =
      typeof o.subtotalFils === 'number'
        ? Math.round(o.subtotalFils)
        : aedToFils(o.item.discountedPrice) * qty;
    const platformServiceFeeFils =
      typeof o.serviceFeeFils === 'number'
        ? Math.round(o.serviceFeeFils)
        : CUSTOMER_SERVICE_FEE_FILS * qty;
    const pointsDiscountFils =
      typeof o.pointsDiscountFils === 'number'
        ? Math.round(o.pointsDiscountFils)
        : aedToFils(o.pointsDiscountAed || 0);
    const customerPaidFils =
      typeof o.totalFils === 'number'
        ? Math.round(o.totalFils)
        : Math.max(0, merchantSubtotalFils + platformServiceFeeFils - pointsDiscountFils);
    const orderCommissionPercent =
      typeof o.commissionPercentAtOrder === 'number'
        ? o.commissionPercentAtOrder
        : effectiveCommissionPercent;
    const commissionFils =
      typeof o.platformCommissionFils === 'number'
        ? Math.round(o.platformCommissionFils)
        : Math.round((merchantSubtotalFils * orderCommissionPercent) / 100);
    const merchantNetEarningsFils =
      typeof o.merchantEarningsFils === 'number'
        ? Math.round(o.merchantEarningsFils)
        : Math.max(0, merchantSubtotalFils - commissionFils);
    const isCash = o.paymentMethod === 'pickup_cash';

    // Cash order: Merchant collects customerPaidFils at counter, keeps merchantNetEarningsFils, owes platform the difference
    // Online order: Platform collects customerPaidFils online, owes merchant merchantNetEarningsFils
    const merchantOwesPlatformFils = isCash
      ? Math.max(0, customerPaidFils - merchantNetEarningsFils)
      : 0;
    const platformOwesMerchantFils = isCash
      ? Math.max(0, merchantNetEarningsFils - customerPaidFils)
      : merchantNetEarningsFils;

    return {
      isCash,
      merchantSubtotalFils,
      platformServiceFeeFils,
      customerPaidFils,
      commissionFils,
      merchantNetEarningsFils,
      merchantOwesPlatformFils,
      platformOwesMerchantFils,
    };
  };

  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  const electronicOrders = validOrders.filter((o) => o.paymentMethod !== 'pickup_cash');
  const cashOrders = validOrders.filter((o) => o.paymentMethod === 'pickup_cash');

  const ledgerTotals = validOrders.reduce(
    (acc, o) => {
      const l = computeOrderLedger(o);
      acc.merchantSubtotalFils += l.merchantSubtotalFils;
      acc.customerPaidFils += l.customerPaidFils;
      acc.commissionFils += l.commissionFils;
      acc.merchantNetEarningsFils += l.merchantNetEarningsFils;
      acc.merchantOwesPlatformFils += l.merchantOwesPlatformFils;
      acc.platformOwesMerchantFils += l.platformOwesMerchantFils;
      if (l.isCash) {
        acc.cashCollectedFils += l.customerPaidFils;
      } else {
        acc.onlineCollectedFils += l.customerPaidFils;
      }
      return acc;
    },
    {
      merchantSubtotalFils: 0,
      customerPaidFils: 0,
      commissionFils: 0,
      merchantNetEarningsFils: 0,
      merchantOwesPlatformFils: 0,
      platformOwesMerchantFils: 0,
      cashCollectedFils: 0,
      onlineCollectedFils: 0,
    }
  );

  const totalGrossSales = filsToAed(ledgerTotals.merchantSubtotalFils);
  const electronicSales = filsToAed(ledgerTotals.onlineCollectedFils);
  const cashSales = filsToAed(ledgerTotals.cashCollectedFils);
  const platformCommissionTotal = filsToAed(ledgerTotals.commissionFils);
  const merchantNetEarningsTotal = filsToAed(ledgerTotals.merchantNetEarningsFils);
  const merchantOwesPlatformTotal = filsToAed(ledgerTotals.merchantOwesPlatformFils);
  const platformOwesMerchantTotal = filsToAed(ledgerTotals.platformOwesMerchantFils);
  // Positive = Platform owes Merchant; Negative = Merchant owes Platform
  const netBalanceFils = ledgerTotals.platformOwesMerchantFils - ledgerTotals.merchantOwesPlatformFils;
  const netBalanceAed = filsToAed(Math.abs(netBalanceFils));

  const handleExportSettlementCSV = () => {
    const headers = [
      'Order Code',
      'Date',
      'Food Item',
      'Payment Method',
      'Customer Paid (AED)',
      'Merchant Base Price (AED)',
      `Commission (${effectiveCommissionPercent}%) AED`,
      'Merchant Net Earnings (AED)',
      'Merchant Owes Platform - Cash (AED)',
      'Platform Owes Merchant - Online (AED)',
    ];
    const rows = validOrders.map((o) => {
      const l = computeOrderLedger(o);
      return [
        `"${o.code}"`,
        `"${new Date(o.createdAt).toLocaleDateString()}"`,
        `"${(isArabic ? o.item.title.ar : o.item.title.en).replace(/"/g, '""')}"`,
        `"${l.isCash ? 'Cash on Pickup' : 'Online Payment'}"`,
        filsToAed(l.customerPaidFils).toFixed(2),
        filsToAed(l.merchantSubtotalFils).toFixed(2),
        filsToAed(l.commissionFils).toFixed(2),
        filsToAed(l.merchantNetEarningsFils).toFixed(2),
        filsToAed(l.merchantOwesPlatformFils).toFixed(2),
        filsToAed(l.platformOwesMerchantFils).toFixed(2),
      ].join(',');
    });
    const csvString = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Flaster_Store_Settlement_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatementSuccessMsg(isArabic ? '✓ تم تصدير كشف الحساب والتسوية المالية بنجاح!' : '✓ Settlement statement exported successfully!');
    setTimeout(() => setStatementSuccessMsg(null), 4000);
  };

  const formattedAlarmCountdown = `${String(Math.floor(alarmSecondsLeft / 60)).padStart(2, '0')}:${String(
    alarmSecondsLeft % 60
  ).padStart(2, '0')}`;

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-in fade-in duration-200">
      {/* ACTIVE 5-MINUTE LOUD KITCHEN ALARM BANNER */}
      {isAlarmRinging && (
        <div className="rounded-2xl bg-[#DC2626] border-4 border-[#F4C430] text-white p-5 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4 animate-pulse">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-[#F4C430] text-[#1C1917] flex items-center justify-center shrink-0 shadow-lg">
              <BellRing className="w-8 h-8 animate-bounce" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-headline font-black text-base sm:text-lg">
                  {isArabic ? '🚨 تنبيه طلب جديد — رنة الطلبات تعمل!' : '🚨 NEW ORDER — STORE ALARM RINGING!'}
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-black/35 font-metric font-black text-sm tabular-nums">
                  {formattedAlarmCountdown}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-amber-100 font-bold mt-0.5">
                {alarmOrderBannerText}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={stopKitchenAlarm}
            className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-[#F4C430] hover:bg-amber-300 text-[#1C1917] font-headline font-black text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all shrink-0"
          >
            <BellOff className="w-5 h-5" />
            <span>{isArabic ? 'إيقاف الرنة وتأكيد الاستلام 🔕' : 'Stop Alarm & Acknowledge 🔕'}</span>
          </button>
        </div>
      )}
      
      {/* Live Synced Partner Store Selector Bar (Visible to Founder/Admin whenever stores exist in Admin) */}
      {isMasterFounder && (
        <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#DC2626]" />
              <span className="font-headline font-bold text-xs text-[#1C1917]">
                {isArabic
                  ? `المتاجر المسجّلة في الإدارة العامة (${merchantPartners.length}) — متزامنة لحظياً:`
                  : `Live Synced Partner Stores from Admin (${merchantPartners.length}):`}
              </span>
            </div>
            <span className="text-[11px] text-[#78716C]">
              {isArabic
                ? 'أي متجر تضيفه في الإدارة العامة يظهر هنا فوراً كمتجر إلكتروني مصغر'
                : 'Any store added in Admin appears here instantly as a mini-store'}
            </span>
          </div>

          {merchantPartners.length === 0 ? (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 font-semibold">
              {isArabic
                ? 'لا توجد متاجر مضافة بعد. أضف أول متجر من لوحة الإدارة العامة وسيظهر هنا تلقائياً فوراً.'
                : 'No stores added yet. Add your first store in Admin Dashboard and it will appear here instantly.'}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {merchantPartners.map((partner) => {
                const isSelected = authenticatedMerchant?.merchantId === partner.id;
                return (
                  <button
                    key={partner.id}
                    type="button"
                    onClick={() => onSelectMerchant && onSelectMerchant(partner)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${
                      isSelected
                        ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-sm'
                        : 'bg-[#FAF7F2] text-[#1C1917] border-[#EAE4DC] hover:border-amber-400'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>{isArabic ? partner.nameAr : partner.name}</span>
                    <span className={`text-[10px] font-metric ${isSelected ? 'text-amber-200' : 'text-[#78716C]'}`}>
                      ({partner.commissionPercent}%)
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Top Banner / Mini E-Commerce Storefront Identity */}
      <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-6 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#DC2626] to-[#991B1B] text-white flex items-center justify-center shadow-md shrink-0">
            <Store className="w-7 h-7" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C]">
              <span className="font-bold text-[#059669]">
                {isArabic ? 'متجر إلكتروني مصغر نشط' : 'Live Mini-Storefront'}
              </span>
              {authenticatedMerchant?.username && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-metric font-bold text-[#1C1917]" dir="ltr">
                    @{authenticatedMerchant.username}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{activeStoreNeighborhood}</span>
              <span aria-hidden="true">·</span>
              <span className="font-metric font-semibold text-[#DC2626]">
                {isArabic ? `عمولة المنصة ${effectiveCommissionPercent}%` : `Commission ${effectiveCommissionPercent}%`}
              </span>
            </div>
            <h1 className="font-headline font-extrabold text-2xl text-[#1C1917] mt-1">
              {activeStoreNameAr || activeStoreNameEn
                ? isArabic
                  ? activeStoreNameAr || activeStoreNameEn
                  : activeStoreNameEn || activeStoreNameAr
                : isArabic
                  ? 'بوابة الشركاء — متجرك الإلكتروني المصغر'
                  : 'Partner Portal — Your Mini Store'}
            </h1>
            <p className="text-xs text-[#78716C]">
              {isArabic
                ? 'أضف منتجاتك أو عروضك بصورها الحقيقية، حدد الأسعار والكميات، استقبل الطلبات فورياً، وتابع أرباحك وحساب النقدي والإلكتروني لحظياً'
                : 'List your products and offers with real photos, set prices and stock, receive instant orders, and track cash vs online settlements live'}
            </p>
          </div>
        </div>

        {/* Quick Action Buttons + Store Open/Closed Toggle */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {activeStoreId && (
            <button
              type="button"
              disabled={isTogglingOpen}
              onClick={() => void handleToggleStoreOpen()}
              className={`flex-1 md:flex-initial h-11 px-4 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap border-2 ${
                isStoreOpen
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                  : 'bg-stone-900 hover:bg-stone-800 text-amber-300 border-stone-950'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>
                {isStoreOpen
                  ? isArabic
                    ? 'حالة المتجر: مفتوح 🟢 (اضغط للإغلاق)'
                    : 'Store: OPEN 🟢 (Tap to Close)'
                  : isArabic
                    ? 'حالة المتجر: مغلق 🔴 (اضغط للفتح)'
                    : 'Store: CLOSED 🔴 (Tap to Open)'}
              </span>
            </button>
          )}

          {activeStoreId && (
            <button
              type="button"
              disabled={isTogglingDelivery}
              onClick={() => void handleToggleStoreDelivery()}
              className={`flex-1 md:flex-initial h-11 px-4 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap border-2 ${
                isStoreDeliveryEnabled
                  ? 'bg-[#6E8462] hover:bg-[#5B7050] text-white border-[#4F6345]'
                  : 'bg-white hover:bg-stone-50 text-[#1C1917] border-[#EAE4DC]'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>
                {isStoreDeliveryEnabled
                  ? isArabic
                    ? 'توصيل المطعم: متاح 🚚 (اضغط للإيقاف)'
                    : 'Store Delivery: ON 🚚 (Tap to Disable)'
                  : isArabic
                    ? 'توصيل المطعم: غير متاح 🏪 (اضغط للتفعيل)'
                    : 'Store Delivery: OFF 🏪 (Tap to Enable)'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setEditingListingId(null);
              setPriceValidationError(null);
              setImageValidationError(null);
              setFormData((prev) => ({
                ...prev,
                restaurantName: activeStoreNameAr || activeStoreNameEn || prev.restaurantName,
                title: '',
                titleAr: '',
                imageUrl: '',
              }));
              setShowBroadcastModal(true);
            }}
            className="flex-1 md:flex-initial h-11 px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{isArabic ? 'إضافة منتج أو عرض جديد' : 'Add Product / Offer'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVerifyModal(true)}
            className="flex-1 md:flex-initial h-11 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap"
          >
            <QrCode className="w-4 h-4" />
            <span>{isArabic ? 'تسليم طلب (كود الاستلام)' : 'Verify Pickup Code'}</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToMarketplace}
            className="flex-1 md:flex-initial h-11 px-4 rounded-xl bg-white border border-[#EAE4DC] hover:bg-[#FAF7F2] text-[#1C1917] font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 text-[#78716C]" />
            <span>{t.consumerMarketplace}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex-1 md:flex-initial h-11 px-4 rounded-xl bg-[#FAF7F2] hover:bg-stone-200 border border-[#EAE4DC] text-stone-800 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            title={lang === 'ar' ? 'تسجيل الخروج' : 'Logout'}
          >
            <Lock className="w-3.5 h-3.5 text-[#DC2626]" />
            <span>{isArabic ? 'خروج' : 'Logout'}</span>
          </button>
        </div>
      </div>

      {/* MONTHLY SUBSCRIPTION EXPIRED / EXPIRING SOON NOTIFICATION BANNER (Always visible on all partner tabs) */}
      {(isSubscriptionExpired || isSubscriptionExpiringSoon) && (
        <div
          className={`rounded-2xl p-4 sm:p-5 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-2 animate-in fade-in ${
            isSubscriptionExpired
              ? 'bg-gradient-to-r from-[#7F141F] via-[#9E1B28] to-[#B91C1C] border-[#F4C430] text-white'
              : 'bg-gradient-to-r from-amber-50 via-[#FFF8E7] to-white border-[#F4C430] text-[#1C1917]'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
                isSubscriptionExpired ? 'bg-[#F4C430] text-[#1C1917]' : 'bg-[#9E1B28] text-[#F4C430]'
              }`}
            >
              <BellRing className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="font-headline font-extrabold text-sm sm:text-base">
                {isSubscriptionExpired
                  ? isArabic
                    ? `⏰ انتهى اشتراكك الشهري في باقة ${String(activeTier).toUpperCase()} — اشترك معنا مرة ثانية!`
                    : `⏰ Your Monthly ${String(activeTier).toUpperCase()} Plan Has Expired — Renew Now!`
                  : isArabic
                    ? `🔔 تذكير: اشتراكك الشهري في باقة ${String(activeTier).toUpperCase()} ينتهي خلال ${Math.max(1, subDaysRemaining || 1)} أيام`
                    : `🔔 Reminder: Your ${String(activeTier).toUpperCase()} Plan Expires in ${Math.max(1, subDaysRemaining || 1)} Days`}
              </div>
              <p
                className={`text-xs leading-relaxed ${
                  isSubscriptionExpired ? 'text-amber-100' : 'text-[#57534E]'
                }`}
              >
                {isSubscriptionExpired
                  ? isArabic
                    ? 'انتهت فترتك الشهرية (30 يوم). جدّد اشتراكك الآن بضغطة زر عبر زينا (Ziina) أو بدّل لباقة Normal أو Pro أو Max لاستمرار مزايا متجرك.'
                    : 'Your 30-day cycle has ended. Renew in one click via Ziina or switch to Normal, Pro, or Max to keep your store perks active.'
                  : isArabic
                    ? 'جدّد اشتراكك الشهري عبر زينا (Ziina) أو اختر باقة أخرى (Normal / Pro / Max) قبل انتهاء الفترة الشهرية.'
                    : 'Renew your monthly plan via Ziina or switch tiers before your current 30-day cycle ends.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setWorkspaceTab('subscriptions')}
              className={`flex-1 md:flex-initial px-4 py-2.5 rounded-xl font-headline font-extrabold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 ${
                isSubscriptionExpired
                  ? 'bg-[#F4C430] hover:bg-amber-300 text-[#1C1917]'
                  : 'bg-[#9E1B28] hover:bg-[#7F141F] text-white'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>
                {isSubscriptionExpired
                  ? isArabic
                    ? 'اشترك معنا مرة ثانية عبر زينا'
                    : 'Renew via Ziina Now'
                  : isArabic
                    ? 'تجديد أو تغيير الباقة عبر زينا'
                    : 'Renew / Switch via Ziina'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* PARTNER-ONLY SUBSCRIPTION PLANS NOTIFICATION BANNER (Strictly Hidden from Consumers) */}
      {showSubscriptionBanner && workspaceTab !== 'subscriptions' && !isSubscriptionExpired && (
        <div className="rounded-2xl bg-gradient-to-r from-[#FFF8E7] via-[#FEF3C7] to-[#FFFDF9] border-2 border-[#F4C430] p-4 sm:p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#9E1B28] text-[#F4C430] flex items-center justify-center shrink-0 shadow-sm">
              <Crown className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-headline font-extrabold text-sm text-[#1C1917]">
                  {isArabic
                    ? '📢 إشعار حصري للشركاء: تتوفر باقات اشتراك مميزة لمتجرك (Normal / Pro / Max)'
                    : '📢 Partner Notice: Store Subscription Plans Available (Normal / Pro / Max)'}
                </span>
                {activeTier && activeTier !== 'custom' && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold">
                    {isArabic ? `باقتك الحالية: ${activeTier.toUpperCase()}` : `Current Plan: ${activeTier.toUpperCase()}`}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#57534E] leading-relaxed">
                {isArabic
                  ? 'اختر ما يناسب متجرك: تخفيض العمولة (Normal)، أو إضافة متجرك ورفع صورك من فريقنا (Pro)، أو إبراز متجرك ومنتجاتك في الواجهة الإعلانية الرئيسية للتطبيق (Max).'
                  : 'Choose what fits your store: reduced commission (Normal), full store & photo setup by our team (Pro), or main homepage advertising showcase (Max).'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setWorkspaceTab('subscriptions')}
              className="flex-1 md:flex-initial px-4 py-2.5 rounded-xl bg-[#9E1B28] hover:bg-[#7F141F] text-white font-headline font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-all whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F4C430]" />
              <span>{isArabic ? 'عرض باقات وأسعار المتاجر' : 'View Store Plans & Pricing'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSubscriptionBanner(false)}
              className="w-9 h-9 rounded-xl bg-white/80 hover:bg-white border border-amber-300 text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
              title={isArabic ? 'إخفاء الإشعار' : 'Dismiss'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Real-Time Mini-Store Earnings & Cash/Electronic Settlement KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-metric">
        {/* Card 1: Total Store Net Earnings */}
        <div className="bg-[#FFFDF9] rounded-xl p-5 border border-[#EAE4DC] shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#78716C] font-sans">
            <span>{isArabic ? 'صافي أرباح متجرك' : 'Your Net Earnings'}</span>
            <DollarSign className="w-4 h-4 text-[#059669]" />
          </div>
          <div className="text-2xl font-extrabold text-[#1C1917] tabular-nums">
            {merchantNetEarningsTotal.toFixed(2)}{' '}
            <span className="text-xs font-semibold text-[#059669]">{t.currency}</span>
          </div>
          <p className="text-[11px] text-[#78716C] font-sans">
            {isArabic
              ? `من ${validOrders.length} حجز (بعد خصم عمولة ${effectiveCommissionPercent}%)`
              : `From ${validOrders.length} bookings (after ${effectiveCommissionPercent}% fee)`}
          </p>
        </div>

        {/* Card 2: Cash Orders — What Merchant Owes Platform */}
        <div className="bg-amber-50/70 rounded-xl p-5 border border-amber-300 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-amber-950 font-sans font-bold">
            <span>{isArabic ? 'عليك تدفعه لنا (الدفع النقدي)' : 'You Owe Us (Cash Orders)'}</span>
            <ArrowUpRight className="w-4 h-4 text-[#DC2626]" />
          </div>
          <div className="text-2xl font-extrabold text-[#DC2626] tabular-nums">
            {merchantOwesPlatformTotal.toFixed(2)}{' '}
            <span className="text-xs font-semibold">{t.currency}</span>
          </div>
          <p className="text-[11px] text-amber-900 font-sans">
            {isArabic
              ? `استلمت ${cashSales.toFixed(2)} د.إ كاش (${cashOrders.length} طلب)`
              : `Collected ${cashSales.toFixed(2)} AED cash (${cashOrders.length} orders)`}
          </p>
        </div>

        {/* Card 3: Electronic Orders — What Platform Owes Merchant */}
        <div className="bg-emerald-50/70 rounded-xl p-5 border border-emerald-300 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-emerald-950 font-sans font-bold">
            <span>{isArabic ? 'علينا ندفعه لك (الدفع الإلكتروني)' : 'We Owe You (Online Orders)'}</span>
            <ArrowDownLeft className="w-4 h-4 text-[#059669]" />
          </div>
          <div className="text-2xl font-extrabold text-[#059669] tabular-nums">
            {platformOwesMerchantTotal.toFixed(2)}{' '}
            <span className="text-xs font-semibold">{t.currency}</span>
          </div>
          <p className="text-[11px] text-emerald-900 font-sans">
            {isArabic
              ? `مبيعات إلكترونية ${electronicSales.toFixed(2)} د.إ (${electronicOrders.length} طلب)`
              : `Online sales ${electronicSales.toFixed(2)} AED (${electronicOrders.length} orders)`}
          </p>
        </div>

        {/* Card 4: Net Final Settlement + Active Items */}
        <div className="bg-[#FFFDF9] rounded-xl p-5 border border-[#EAE4DC] shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#78716C] font-sans font-bold">
            <span>{isArabic ? 'صافي التسوية النهائي' : 'Net Final Balance'}</span>
            <Wallet className="w-4 h-4 text-[#1C1917]" />
          </div>
          <div
            className={`text-2xl font-extrabold tabular-nums ${
              netBalanceFils > 0
                ? 'text-[#059669]'
                : netBalanceFils < 0
                  ? 'text-[#DC2626]'
                  : 'text-[#1C1917]'
            }`}
          >
            {netBalanceAed.toFixed(2)} <span className="text-xs font-semibold">{t.currency}</span>
          </div>
          <p className="text-[11px] font-sans font-semibold text-[#57534E]">
            {netBalanceFils > 0
              ? isArabic
                ? 'المستحق لك للتحويل من المنصة'
                : 'Net payout due to your store'
              : netBalanceFils < 0
                ? isArabic
                  ? 'المستحق عليك تحويله للمنصة'
                  : 'Net balance payable to Flaster'
                : isArabic
                  ? `${activeListingsCount} أصناف معروضة • ${totalStockLeft} قطعة متوفرة`
                  : `${activeListingsCount} active items • ${totalStockLeft} in stock`}
          </p>
        </div>
      </div>

      {/* Workspace Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD5E1] pb-2">
        <div className="flex flex-wrap items-center gap-2">
          
          <button
            onClick={() => setWorkspaceTab('inventory')}
            className={`px-4 py-2.5 rounded-xl font-headline font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
              workspaceTab === 'inventory'
                ? 'bg-slate-900 text-white shadow-md'
                : 'bg-white text-[#64748B] hover:text-[#0F172A] border border-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{isArabic ? 'منتجات وعروض المتجر' : 'Store Products & Offers'}</span>
            <span className="font-metric text-[10px] bg-white/20 px-1.5 py-0.5 rounded">
              {listings.length}
            </span>
          </button>

          <button
            onClick={() => setWorkspaceTab('live_orders')}
            className={`px-4 py-2.5 rounded-xl font-headline font-bold text-xs flex items-center gap-2 transition-all relative cursor-pointer ${
              workspaceTab === 'live_orders'
                ? 'bg-[#DC2626] text-white shadow-md'
                : 'bg-white text-[#64748B] hover:text-[#DC2626] border border-slate-200'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>{isArabic ? 'مركز استقبال الطلبات الحية' : 'Live Orders Center'}</span>
            {activeOrdersCount > 0 && (
              <span className="font-metric text-[10px] bg-white text-[#DC2626] font-extrabold px-2 py-0.5 rounded-full shadow-sm">
                {activeOrdersCount} {isArabic ? 'جديد' : 'new'}
              </span>
            )}
          </button>

          <button
            onClick={() => setWorkspaceTab('subscriptions')}
            className={`px-4 py-2.5 rounded-xl font-headline font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
              workspaceTab === 'subscriptions'
                ? 'bg-[#9E1B28] text-white shadow-md'
                : 'bg-amber-50 text-amber-950 hover:bg-amber-100 border border-amber-300'
            }`}
          >
            <Crown className={`w-4 h-4 ${workspaceTab === 'subscriptions' ? 'text-[#F4C430]' : 'text-[#9E1B28]'}`} />
            <span>{isArabic ? 'باقات وأسعار المتاجر' : 'Store Plans & Pricing'}</span>
          </button>

          <button
            onClick={() => setWorkspaceTab('settlements')}
            className={`px-4 py-2.5 rounded-xl font-headline font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
              workspaceTab === 'settlements'
                ? 'bg-amber-400 text-stone-950 shadow-md'
                : 'bg-white text-[#64748B] hover:text-[#0F172A] border border-slate-200'
            }`}
          >
            <Banknote className="w-4 h-4 text-[#059669]" />
            <span>{isArabic ? 'حسابات المتجر والتسويات البنكية' : 'Store Bank & Settlements'}</span>
          </button>
        </div>

        {/* Permanent 5-Minute Loud Order Alarm Controls + Real Device Notifications (No Experimental/Test Buttons) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const nextState = !kitchenChimeEnabled;
              setKitchenChimeEnabled(nextState);
              if (!nextState) {
                stopKitchenAlarm();
              } else {
                ensureAudioContext();
                setChimeTestFeedback(
                  isArabic
                    ? '🔔 تم تفعيل تنبيه الطلبات القوي تلقائياً (يرن لمدة 5 دقائق عند كل طلب جديد يصل لمتجرك).'
                    : '🔔 Automatic 5-minute loud order alarm enabled for incoming store orders.'
                );
                setTimeout(() => setChimeTestFeedback(null), 3500);
              }
            }}
            className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-1.5 transition-all cursor-pointer font-bold ${
              kitchenChimeEnabled
                ? 'bg-amber-100 text-amber-950 border-amber-400 shadow-2xs'
                : 'bg-slate-100 text-slate-500 border-slate-300'
            }`}
            title={isArabic ? 'تفعيل أو كتم رنة الطلبات التلقائية (5 دقائق)' : 'Toggle Automatic 5-Minute Order Alarm'}
          >
            {kitchenChimeEnabled ? <Volume2 className="w-4 h-4 text-[#DC2626] animate-pulse" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
            <span>
              {isArabic
                ? kitchenChimeEnabled
                  ? 'رنة الطلبات (5 دقائق): مفعّلة تلقائياً 🔊'
                  : 'رنة الطلبات: صامت 🔇'
                : t.soundAlertToggle}
            </span>
          </button>

          {isAlarmRinging && (
            <button
              type="button"
              onClick={stopKitchenAlarm}
              className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-[#F4C430] font-extrabold text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <BellOff className="w-4 h-4" />
              <span>{isArabic ? `إيقاف الرنة (${formattedAlarmCountdown})` : `Stop Alarm (${formattedAlarmCountdown})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleEnableDeviceNotifications()}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              notificationPermission === 'granted'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                : 'bg-white text-[#1C1917] border-[#EAE4DC] hover:border-[#DC2626]'
            }`}
          >
            <Bell className={`w-3.5 h-3.5 ${notificationPermission === 'granted' ? 'text-emerald-600' : 'text-[#DC2626]'}`} />
            <span>
              {notificationPermission === 'granted'
                ? isArabic
                  ? 'إشعارات الجهاز: مفعّلة ✓'
                  : 'Device Alerts: ON ✓'
                : isArabic
                  ? 'تفعيل إشعارات الجهاز'
                  : 'Enable Device Alerts'}
            </span>
          </button>

          <div
            className={`hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
              isStoreOpen
                ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                : 'bg-red-100 text-red-900 border-red-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${isStoreOpen ? 'bg-emerald-500 animate-ping' : 'bg-red-600'}`} />
            <span>
              {isStoreOpen
                ? isArabic
                  ? 'المتجر مفتوح ويستقبل الطلبات'
                  : 'Store Open & Live'
                : isArabic
                  ? 'المتجر مغلق حالياً'
                  : 'Store Currently Closed'}
            </span>
          </div>
        </div>
      </div>

      {chimeTestFeedback && (
        <div className="p-3.5 rounded-xl bg-amber-100 border border-amber-400 text-amber-950 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#DC2626]" />
            <span>{chimeTestFeedback}</span>
          </div>
          <button onClick={() => setChimeTestFeedback(null)} className="font-bold cursor-pointer">✕</button>
        </div>
      )}

      {/* TAB 1: Mini E-Commerce Storefront Items Catalog */}
      {workspaceTab === 'inventory' && (
        <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] shadow-xs overflow-hidden animate-in fade-in">
          <div className="p-5 border-b border-[#EAE4DC] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-headline font-bold text-lg text-[#1C1917] flex items-center gap-2">
                <Package className="w-5 h-5 text-[#DC2626]" />
                <span>{isArabic ? 'منتجات وعروض متجرك الإلكتروني' : 'Products & Offers in Your Store'}</span>
              </h3>
              <p className="text-xs text-[#78716C]">
                {isArabic
                  ? 'أضف منتجاتك المخفضة أو قريبة الصلاحية أو الفائض اليومي بصورها الحقيقية، وحدد السعر والكمية ومدة العرض مباشرة'
                  : 'Add discounted, near-expiry, or surplus products with real photos, set prices, stock, and offer duration'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {expiredCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExpiredListings(!showExpiredListings)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer"
                >
                  {showExpiredListings
                    ? (isArabic ? 'إخفاء المنتهية تلقائياً' : 'Auto-hide Expired')
                    : (isArabic ? `إظهار المنتهية (${expiredCount})` : `Show Expired (${expiredCount})`)}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingListingId(null);
                  setPriceValidationError(null);
                  setImageValidationError(null);
                  setFormData((prev) => ({
                    ...prev,
                    restaurantName: activeStoreNameAr || activeStoreNameEn || prev.restaurantName,
                    title: '',
                    titleAr: '',
                    imageUrl: '',
                  }));
                  setShowBroadcastModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isArabic ? 'إضافة منتج أو عرض' : 'Add Product / Offer'}</span>
              </button>
            </div>
          </div>

          {visibleListings.length === 0 ? (
            <div className="p-12 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-[#DC2626] mx-auto flex items-center justify-center">
                <Package className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="font-headline font-bold text-base text-[#1C1917]">
                  {isArabic ? 'متجرك جاهز — أضف أول منتج أو عرض الآن' : 'Your Store is Ready — Add Your First Product or Offer'}
                </h4>
                <p className="text-xs text-[#78716C] max-w-md mx-auto">
                  {isArabic
                    ? 'ارفع صورة حقيقية للمنتج أو العرض، حدد السعر الذي يناسبك والكمية ومدة العرض ليظهر للزبائن فوراً.'
                    : 'Upload a real photo of your product or offer, set your price, stock, and duration to go live immediately.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingListingId(null);
                  setPriceValidationError(null);
                  setImageValidationError(null);
                  setShowBroadcastModal(true);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isArabic ? 'إضافة أول منتج أو عرض' : 'Add First Product / Offer'}</span>
              </button>
            </div>
          ) : (
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleListings.map((item) => {
                const title = isArabic ? item.titleAr || item.title : item.title;
                const isSoldOut = item.stock === 0 || item.status === 'sold_out';
                const isPaused = item.status === 'paused';
                const isExpired = isSurplusItemExpired(item.expiryTime) || item.status === 'expired';
                const merchantPriceFils = aedToFils(item.discountedPrice);
                const merchantNetPerUnitAed = filsToAed(
                  merchantPriceFils - Math.round((merchantPriceFils * effectiveCommissionPercent) / 100)
                );

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#EAE4DC] bg-white overflow-hidden flex flex-col justify-between shadow-2xs"
                  >
                    {/* Uploaded Product Photo */}
                    <div className="relative aspect-[16/10] bg-stone-100 overflow-hidden">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-stone-400">
                          <Camera className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-md text-[10px] font-bold bg-black/70 text-white">
                        {isExpired
                          ? isArabic ? 'منتهي الصلاحية' : 'Expired'
                          : isSoldOut
                            ? isArabic ? 'نفدت الكمية' : 'Sold Out'
                            : isPaused
                              ? isArabic ? 'متوقف مؤقتاً' : 'Paused'
                              : isArabic ? 'متاح للحجز' : 'Live'}
                      </div>
                    </div>

                    {/* Item Details */}
                    <div className="p-4 space-y-3 flex-1 flex flex-col justify-between text-xs">
                      <div className="space-y-1">
                        <h4 className="font-headline font-bold text-sm text-[#1C1917] line-clamp-1">
                          {title}
                        </h4>
                        <div className="flex items-center justify-between text-[11px] text-[#78716C] font-metric">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>{item.pickupWindow}</span>
                          </span>
                          <span>
                            {isArabic ? 'ربحك الصافي/قطعة:' : 'Your Net/unit:'}{' '}
                            <strong className="text-[#059669] tabular-nums">
                              {merchantNetPerUnitAed.toFixed(2)} {t.currency}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {/* Price & Stock Controls */}
                      <div className="flex items-center justify-between pt-2 border-t border-[#F5EFEB]">
                        <div className="font-metric">
                          <span className="text-[10px] text-stone-400 line-through block">
                            {item.originalPrice.toFixed(2)} {t.currency}
                          </span>
                          <strong className="text-base font-extrabold text-[#1C1917] tabular-nums">
                            {item.discountedPrice.toFixed(2)} {t.currency}
                          </strong>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onUpdateStock(item.id, -1)}
                            disabled={item.stock <= 0}
                            className="w-8 h-8 rounded-lg border border-[#EAE4DC] bg-[#FAF7F2] hover:bg-amber-50 disabled:opacity-30 text-[#1C1917] font-bold cursor-pointer"
                          >
                            -
                          </button>
                          <span className="font-metric font-extrabold text-sm w-7 text-center tabular-nums">
                            {item.stock}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateStock(item.id, 1)}
                            className="w-8 h-8 rounded-lg border border-[#EAE4DC] bg-[#FAF7F2] hover:bg-amber-50 text-[#1C1917] font-bold cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(item)}
                          className="flex-1 py-2 px-2.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 cursor-pointer"
                        >
                          {isArabic ? 'تعديل السعر والصنف' : 'Edit Item'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStatus(item.id)}
                          className="py-2 px-2.5 rounded-lg text-xs font-semibold border border-[#EAE4DC] bg-[#FAF7F2] hover:bg-stone-100 text-stone-700 cursor-pointer"
                        >
                          {isPaused ? t.resumeListing : t.pauseListing}
                        </button>
                        {onDeleteListing && (
                          <button
                            type="button"
                            onClick={() => onDeleteListing(item.id)}
                            title={isArabic ? 'حذف الصنف' : 'Delete'}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50 border border-red-200/70 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Live Store Orders Dispatch Center */}
      {workspaceTab === 'live_orders' && (
        <div className="space-y-4 animate-in fade-in">
          
          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-headline font-bold text-lg text-[#1C1917] flex items-center gap-2">
                  <Store className="w-5 h-5 text-[#DC2626]" />
                  <span>{isArabic ? 'طلبات الزبائن الواردة لحظياً لمتجرك' : 'Incoming Real-Time Store Orders'}</span>
                </h3>
                <p className="text-xs text-[#78716C]">
                  {isArabic
                    ? 'فعّل إشعارات الطلبات الفورية (Web Push) لتصل تنبيهات الصوت والاهتزاز إلى جهازك حتى عند إغلاق المتصفح، مع بريد إلكتروني احتياطي تلقائي.'
                    : 'Enable Web Push order notifications to receive instant alerts with sound and vibration even when the browser is closed, backed by an automatic fallback email.'}
                </p>
              </div>
              <span className="font-metric text-xs bg-[#FAF7F2] border border-[#EAE4DC] px-3 py-1.5 rounded-full text-[#1C1917] font-bold shrink-0">
                {orders.length} {isArabic ? 'إجمالي طلبات اليوم' : 'total today'}
              </span>
            </div>

            {/* Real Web Push (PWA) Order Notifications + Email Fallback Card */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {pushStatus.enabled ? (
                    <BellRing className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <BellOff className="w-4 h-4 text-amber-600" />
                  )}
                  <span className="text-xs font-extrabold text-slate-900">
                    {isArabic
                      ? 'إشعارات الطلبات الفورية (Web Push PWA)'
                      : 'Restaurant Order Notifications (Web Push PWA)'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {pushStatus.enabled ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {isArabic
                        ? `مفعّلة ✓ (${pushStatus.subscriptionCount} جهاز)`
                        : `Notifications Enabled ✓ (${pushStatus.subscriptionCount} device${pushStatus.subscriptionCount === 1 ? '' : 's'})`}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {isArabic ? 'غير مفعّلة' : 'Notifications Not Enabled'}
                    </span>
                  )}
                  <PWAInstallButton lang={lang} compact />
                </div>
              </div>

              {/* Honest Not Configured warning when VAPID keys are missing on server */}
              {pushStatus.loaded && !pushStatus.configured && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    {isArabic
                      ? 'مفاتيح Web Push (VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY) غير مضبوطة على الخادم بعد. أضفها في متغيرات البيئة لتفعيل الإشعارات الفورية.'
                      : 'Server Web Push keys (VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY) are not configured yet. Add them to your server environment variables to activate push delivery.'}
                  </span>
                </div>
              )}

              {/* iOS Safari standalone notice */}
              {isIosSafariNotStandalone() && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-950 text-[11px] flex items-start gap-2">
                  <Smartphone className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  <span>
                    {isArabic
                      ? 'على iPhone/iPad: اضغط زر المشاركة (Share) ← «إضافة إلى الشاشة الرئيسية» (Add to Home Screen)، ثم افتح التطبيق المثبت لتفعيل إشعارات الطلبات.'
                      : 'On iPhone/iPad: tap Share → Add to Home Screen first, then open the installed app to enable Web Push alerts.'}
                  </span>
                </div>
              )}

              {/* Action Buttons Row */}
              <div className="flex flex-wrap items-center gap-2">
                {!thisDeviceSubscribed ? (
                  <button
                    type="button"
                    disabled={pushLoading}
                    onClick={() => void handleEnableOrderNotifications()}
                    className="h-9 px-4 rounded-lg bg-[#9E1B28] hover:bg-[#7F1D1D] text-white font-bold text-xs inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {pushLoading ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BellRing className="w-3.5 h-3.5" />
                    )}
                    <span>{isArabic ? 'تفعيل إشعارات الطلبات' : 'Enable order notifications'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={pushTesting}
                      onClick={() => void handleSendTestPush()}
                      className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {pushTesting ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{isArabic ? 'إرسال إشعار تجريبي' : 'Send Test Notification'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={pushLoading}
                      onClick={() => void handleDisableOrderNotifications()}
                      className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <BellOff className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'إيقاف على هذا الجهاز' : 'Disable on this device'}</span>
                    </button>
                  </>
                )}
              </div>

              {pushFeedback && (
                <p className={`text-[11px] font-bold ${pushFeedback.ok ? 'text-emerald-800' : 'text-red-700'}`}>
                  {pushFeedback.text}
                </p>
              )}

              {/* Automatic Email Fallback Settings */}
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-600" />
                    <span>
                      {isArabic
                        ? 'البريد الإلكتروني الاحتياطي للطلبات (يُرسل تلقائياً إذا لم يصل إشعار Web Push):'
                        : 'Fallback Order Alert Email (automatically sent if Web Push is off or fails):'}
                    </span>
                  </label>
                  {pushStatus.loaded && (
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                        pushStatus.emailFallbackConfigured
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {pushStatus.emailFallbackConfigured
                        ? isArabic
                          ? `خادم البريد جاهز (${pushStatus.emailProvider})`
                          : `Email server ready (${pushStatus.emailProvider})`
                        : isArabic
                          ? 'خادم البريد غير مضبوط بعد'
                          : 'Email server not configured yet'}
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="email"
                    dir="ltr"
                    value={fallbackEmailInput}
                    onChange={(e) => setFallbackEmailInput(e.target.value)}
                    placeholder="orders@restaurant.ae"
                    className="h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs font-metric text-slate-900 focus:outline-none focus:border-slate-800 flex-1 max-w-sm"
                  />
                  <button
                    type="button"
                    disabled={fallbackEmailSaving}
                    onClick={() => void handleSaveFallbackEmail()}
                    className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {fallbackEmailSaving
                      ? isArabic
                        ? 'جاري الحفظ...'
                        : 'Saving...'
                      : isArabic
                        ? 'حفظ البريد الاحتياطي'
                        : 'Save Fallback Email'}
                  </button>
                </div>

                {fallbackEmailFeedback && (
                  <p className={`text-[11px] font-bold ${fallbackEmailFeedback.ok ? 'text-emerald-800' : 'text-red-700'}`}>
                    {fallbackEmailFeedback.text}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Orders Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {orders.map((order) => {
              const isCollected = order.status === 'collected';
              const title = isArabic ? order.item.title.ar : order.item.title.en;
              const currentStatus = order.workflowStatus || (isCollected ? 'collected' : 'ready');

              return (
                <div 
                  key={order.id}
                  className={`bg-[#FFFDF9] rounded-xl border p-5 shadow-xs space-y-4 transition-all ${
                    currentStatus === 'new'
                      ? 'border-[#DC2626] ring-2 ring-red-500/15'
                      : 'border-[#EAE4DC]'
                  }`}
                >
                  {/* Top Card Badge & Timestamp */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-metric font-extrabold text-sm text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200">
                        {order.code}
                      </span>
                      {currentStatus === 'new' && (
                        <span className="bg-[#DC2626] text-white font-bold text-[10px] px-2 py-0.5 rounded-full animate-pulse">
                          {isArabic ? 'طلب جديد وارد' : 'New Order'}
                        </span>
                      )}
                    </div>

                    <span className="text-[11px] text-[#78716C] font-metric">
                      {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  {/* Item Details */}
                  <div className="space-y-1">
                    <h4 className="font-headline font-bold text-sm text-[#1C1917] line-clamp-1">
                      {title}
                    </h4>
                    <p className="text-xs text-[#78716C]">
                      {order.quantity}x {isArabic ? 'منتج / عرض' : 'item / offer'} • <strong className="text-[#1C1917] font-metric">{order.totalAed.toFixed(2)} {t.currency}</strong>
                    </p>
                  </div>

                  {/* Fulfillment mode: Strictly Self-Pickup */}
                  <div className="p-2.5 rounded-lg text-xs font-semibold flex items-center justify-between bg-emerald-50 text-emerald-900 border border-emerald-200">
                    <div className="flex items-center gap-2">
                      <Store className="w-4 h-4 text-emerald-600" />
                      <span>{isArabic ? 'استلام شخصي من الكاونتر فقط' : 'Self-Pickup at Counter'}</span>
                    </div>
                    <span className="font-metric text-[11px] font-bold">
                      {order.pickupStart} - {order.pickupEnd}
                    </span>
                  </div>

                  {/* Payment Method & Exact Per-Order Settlement Breakdown */}
                  {(() => {
                    const ledger = computeOrderLedger(order);
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-[#FAF7F2] border border-[#EAE4DC]">
                          <span className="text-[#78716C] flex items-center gap-1 font-medium">
                            <CreditCard className="w-3.5 h-3.5" />
                            {isArabic ? 'طريقة الدفع:' : 'Payment:'}
                          </span>
                          <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                            ledger.isCash
                              ? 'text-amber-900 bg-amber-100 border border-amber-300'
                              : 'text-emerald-900 bg-emerald-100 border border-emerald-300'
                          }`}>
                            {ledger.isCash
                              ? (isArabic ? 'نقداً عند الاستلام بالفرع' : 'Cash on Pickup')
                              : (isArabic ? 'مدفوع إلكترونياً للمنصة' : 'Paid Online')}
                          </span>
                        </div>

                        <div
                          className={`p-2.5 rounded-lg border text-[11px] font-metric space-y-1 ${
                            ledger.isCash
                              ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                              : 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                          }`}
                        >
                          <div className="flex justify-between">
                            <span className="font-sans">{isArabic ? 'صافي ربح متجرك:' : 'Your Net Profit:'}</span>
                            <strong className="text-[#059669] tabular-nums">
                              +{filsToAed(ledger.merchantNetEarningsFils).toFixed(2)} {t.currency}
                            </strong>
                          </div>
                          {ledger.isCash ? (
                            <div className="flex justify-between">
                              <span className="font-sans font-bold text-[#DC2626]">
                                {isArabic ? 'عليك تدفعه لنا (نقدي):' : 'You Owe Flaster (Cash):'}
                              </span>
                              <strong className="text-[#DC2626] tabular-nums">
                                {filsToAed(ledger.merchantOwesPlatformFils).toFixed(2)} {t.currency}
                              </strong>
                            </div>
                          ) : (
                            <div className="flex justify-between">
                              <span className="font-sans font-bold text-[#059669]">
                                {isArabic ? 'علينا ندفعه لك (إلكتروني):' : 'Flaster Owes You (Online):'}
                              </span>
                              <strong className="text-[#059669] tabular-nums">
                                +{filsToAed(ledger.platformOwesMerchantFils).toFixed(2)} {t.currency}
                              </strong>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Customer Info */}
                  <div className="p-3 bg-[#FAF7F2] rounded-lg text-[11px] text-[#44403C] space-y-1 border border-[#EAE4DC]">
                    <div className="flex justify-between">
                      <span className="text-[#78716C]">{isArabic ? 'الزبون:' : 'Customer:'}</span>
                      <strong className="text-[#1C1917]">{order.customerName || 'زبون معتمد'}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#78716C]">{isArabic ? 'الهاتف:' : 'Phone:'}</span>
                      <span className="font-metric font-semibold text-[#1C1917]">{order.customerPhone || '+971 50 123 4567'}</span>
                    </div>
                  </div>

                  {/* Status Stepper Progression */}
                  <div className="space-y-2 pt-1 border-t border-[#EAE4DC]">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-[#78716C] uppercase tracking-wider block">
                        {isArabic ? 'مرحلة تجهيز وتسليم الطلب:' : 'Order Processing Stage:'}
                      </span>
                      <span className="font-metric text-[10px] font-bold text-[#DC2626]">
                        {currentStatus.toUpperCase()}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1 text-center">
                      <button
                        onClick={() => onUpdateOrderStatus && onUpdateOrderStatus(order.id, 'accepted')}
                        className={`py-1.5 px-0.5 rounded text-[10px] font-bold transition-all border cursor-pointer ${
                          currentStatus === 'accepted' || currentStatus === 'preparing'
                            ? 'bg-amber-400 text-stone-950 border-amber-500 shadow-xs'
                            : 'bg-white text-stone-700 border-[#EAE4DC] hover:bg-amber-50'
                        }`}
                      >
                        {isArabic ? 'قبول وتجهيز ✓' : 'Accept ✓'}
                      </button>

                      <button
                        onClick={() => onUpdateOrderStatus && onUpdateOrderStatus(order.id, 'ready')}
                        className={`py-1.5 px-0.5 rounded text-[10px] font-bold transition-all border cursor-pointer ${
                          currentStatus === 'ready'
                            ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                            : 'bg-white text-stone-700 border-[#EAE4DC] hover:bg-amber-50'
                        }`}
                      >
                        {isArabic ? 'جاهز 📦' : 'Ready 📦'}
                      </button>

                      <button
                        onClick={() => onUpdateOrderStatus && onUpdateOrderStatus(order.id, 'picked_up')}
                        className={`py-1.5 px-0.5 rounded text-[10px] font-bold transition-all border cursor-pointer ${
                          currentStatus === 'picked_up' || currentStatus === 'delivered'
                            ? 'bg-[#DC2626] text-white border-red-700 shadow-xs'
                            : 'bg-white text-stone-700 border-[#EAE4DC] hover:bg-amber-50'
                        }`}
                      >
                        {isArabic ? 'تم الاستلام 🛍️' : 'Picked Up 🛍️'}
                      </button>

                      <button
                        onClick={() => onMarkOrderCollected(order.id)}
                        className={`py-1.5 px-0.5 rounded text-[10px] font-bold transition-all border cursor-pointer ${
                          isCollected || currentStatus === 'completed' || currentStatus === 'collected'
                            ? 'bg-[#059669] text-white border-emerald-600 shadow-xs'
                            : 'bg-white text-stone-700 border-[#EAE4DC] hover:bg-amber-50'
                        }`}
                      >
                        {isArabic ? 'مكتمل ✓' : 'Completed ✓'}
                      </button>
                    </div>
                  </div>

                  {/* 1-Click WhatsApp update to Customer */}
                  <div className="pt-1">
                    <a
                      href={`https://wa.me/${(order.customerPhone || '971501234567').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        isArabic
                          ? `مرحباً ${order.customerName || 'عزيزنا الزبون'}! طلبك #${order.code} من متجرنا (${activeStoreNameAr || 'فلاستر'}) أصبح جاهزاً للاستلام الآن خلال الموعد (${order.pickupStart} - ${order.pickupEnd}). نتطلع لاستقبالك!`
                          : `Hello ${order.customerName || 'customer'}! Your order #${order.code} from our store is ready for pickup during ${order.pickupStart}-${order.pickupEnd}. See you soon!`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#059669] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'إرسال إشعار للزبون بالواتساب' : 'WhatsApp Customer'}</span>
                    </a>
                  </div>

                </div>
              );
            })}
          </div>

        </div>
      )}

      {/* TAB 2.5: PARTNER-ONLY SUBSCRIPTION PLANS & PRICING (Hidden from Consumers) */}
      {workspaceTab === 'subscriptions' && (
        <div className="space-y-6 animate-in fade-in">
          <div className="bg-gradient-to-r from-[#7F141F] via-[#9E1B28] to-[#B45309] rounded-2xl p-6 sm:p-8 text-white shadow-md space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4C430] text-[#1C1917] text-xs font-extrabold">
              <Crown className="w-4 h-4 text-[#9E1B28]" />
              <span>{isArabic ? 'اشتراكات شهرية عبر زينا (Ziina) — خاصة بالمتاجر' : 'Monthly Partner Plans via Ziina UAE'}</span>
            </div>
            <h3 className="font-headline font-extrabold text-xl sm:text-2xl text-white">
              {isArabic ? 'باقات الاشتراك الشهري للمتاجر (Normal / Pro / Max)' : 'Monthly Store Subscription Plans (Normal / Pro / Max)'}
            </h3>
            <p className="text-xs sm:text-sm text-amber-100 max-w-3xl leading-relaxed">
              {isArabic
                ? 'اضغط للدفع الفوري عبر بوابة زينا (Ziina) المربوطة بالمنصة (Apple Pay أو البطاقة). وعند انتهاء الفترة الشهرية (30 يوم) يصلك إشعار مباشر في البوابة وعلى الواتساب لتجديد اشتراكك أو التبديل بحرية بين Normal و Pro و Max.'
                : 'Pay instantly via our connected Ziina UAE gateway (Apple Pay or Card). When your 30-day monthly period ends, you receive an automatic reminder to renew or freely switch between Normal, Pro, and Max.'}
            </p>
          </div>

          {/* Active Plan Summary & Monthly Expiry Status */}
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#EAE4DC] p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#78716C]">
                    {isArabic ? 'باقة متجرك الحالية:' : 'Current Store Plan:'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#9E1B28] text-[#F4C430] text-xs font-extrabold">
                    {activeTier && activeTier !== 'custom'
                      ? activeTier.toUpperCase()
                      : isArabic
                        ? 'الباقة الأساسية (بدون اشتراك)'
                        : 'Standard (No Plan)'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold font-metric">
                    {isArabic ? `العمولة: ${effectiveCommissionPercent}%` : `Commission: ${effectiveCommissionPercent}%`}
                  </span>
                  {activeTier && activeTier !== 'custom' && (
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border ${
                        isSubscriptionExpired
                          ? 'bg-red-50 text-[#9E1B28] border-red-300'
                          : isSubscriptionExpiringSoon
                            ? 'bg-amber-50 text-amber-900 border-amber-300'
                            : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                      }`}
                    >
                      {isSubscriptionExpired
                        ? isArabic
                          ? 'انتهت الفترة الشهرية — بحاجة للتجديد'
                          : 'Expired — Renew Now'
                        : subDaysRemaining !== null
                          ? isArabic
                            ? `فعّال • متبقي ${subDaysRemaining} يوم`
                            : `Active • ${subDaysRemaining} days left`
                          : isArabic
                            ? 'اشتراك فعّال ✓'
                            : 'Active ✓'}
                    </span>
                  )}
                </div>
                {activePartnerRecord?.subscriptionRenewsAt && (
                  <p className="text-[11px] text-[#57534E]">
                    {isSubscriptionExpired
                      ? isArabic
                        ? 'انتهت الفترة الشهرية في:'
                        : 'Monthly period ended on:'
                      : isArabic
                        ? 'تاريخ انتهاء الفترة الشهرية (تنبيه التجديد):'
                        : 'Monthly period ends on:'}{' '}
                    <span className="font-bold font-metric">
                      {new Date(activePartnerRecord.subscriptionRenewsAt).toLocaleDateString(
                        isArabic ? 'ar-AE' : 'en-AE',
                        { year: 'numeric', month: 'short', day: 'numeric' }
                      )}
                    </span>
                    <span className="mx-1.5 text-[#78716C]">• Ziina UAE</span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Expiry Reminder Notification Toggle */}
                <button
                  type="button"
                  onClick={handleToggleAutoRenew}
                  disabled={isSavingAutoRenew}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-xl border transition-all cursor-pointer ${
                    subAutoRenew
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : 'bg-[#FAF7F2] border-[#EAE4DC] text-[#57534E]'
                  }`}
                >
                  <div
                    className={`w-10 h-5 rounded-full relative transition-colors ${
                      subAutoRenew ? 'bg-[#059669]' : 'bg-stone-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-all ${
                        subAutoRenew ? 'right-0.5' : 'left-0.5'
                      }`}
                    />
                  </div>
                  <div className="text-start">
                    <div className="text-xs font-extrabold">
                      {isArabic ? 'إشعار انتهاء الاشتراك الشهري' : 'Monthly Expiry Reminder'}
                    </div>
                    <div className="text-[10px] text-[#78716C]">
                      {subAutoRenew
                        ? isArabic
                          ? 'مفعّل — إشعار تلقائي عند انتهاء الـ 30 يوم'
                          : 'Active — automatic alert when 30 days end'
                        : isArabic
                          ? 'متوقف مؤقتاً'
                          : 'Paused'}
                    </div>
                  </div>
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC] text-[11px] text-[#57534E] leading-relaxed flex items-start gap-2.5">
              <CreditCard className="w-4 h-4 text-[#9E1B28] shrink-0 mt-0.5" />
              <span>
                {isArabic
                  ? 'الدفع المباشر عبر زينا (Ziina): اختر الباقة التي تناسبك هذا الشهر (Normal أو Pro أو Max) وادفع فوراً عبر زينا. وبعد انتهاء 30 يوماً سيصلك إشعار بأن اشتراكك انتهى لتجدد أو تغيّر باقتك لأي باقة أخرى بضغطة زر.'
                  : 'Direct Ziina UAE Payment: Pick your preferred tier for the month (Normal, Pro, or Max) and pay directly via Ziina. After 30 days you will get an expiry alert so you can renew or switch to any plan in one click.'}
              </span>
            </div>

            {subStatusFeedback && (
              <div
                className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border animate-in fade-in ${
                  subStatusFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-red-50 border-red-300 text-red-900'
                }`}
              >
                {subStatusFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-[#9E1B28] shrink-0" />
                )}
                <span>{subStatusFeedback.text}</span>
              </div>
            )}

            {/* Sandbox Confirmation Panel (only displayed when preview has no live Ziina key) */}
            {pendingSandboxSub && (
              <div className="p-4 rounded-xl bg-amber-50 border-2 border-[#F4C430] space-y-3 animate-in fade-in">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold text-[#1C1917]">
                      {isArabic
                        ? `تأكيد الاشتراك الشهري في باقة ${pendingSandboxSub.tier.toUpperCase()} (${pendingSandboxSub.amountAed} د.إ / شهرياً)`
                        : `Confirm Monthly ${pendingSandboxSub.tier.toUpperCase()} Plan (${pendingSandboxSub.amountAed} AED / month)`}
                    </div>
                    <p className="text-[11px] text-[#57534E]">
                      {isArabic
                        ? 'وضع المعاينة الفوري: اضغط تأكيد لتجربة الاشتراك وتفعيله لمدة 30 يوماً الآن. على الموقع الرسمي المربوط بـ Ziina سيفتح هذا الزر صفحة الدفع في زينا مباشرة.'
                        : 'Preview mode: click confirm to activate this 30-day plan now. On your live site connected to Ziina, this opens Ziina checkout directly.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingSandboxSub(null)}
                      disabled={isConfirmingSandboxSub}
                      className="px-3.5 py-2 rounded-lg bg-white border border-[#EAE4DC] text-xs font-bold text-[#57534E] hover:bg-stone-50 cursor-pointer"
                    >
                      {isArabic ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmSandboxSubscription}
                      disabled={isConfirmingSandboxSub}
                      className="px-4 py-2 rounded-lg bg-[#9E1B28] hover:bg-[#7F141F] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#F4C430]" />
                      <span>
                        {isConfirmingSandboxSub
                          ? isArabic
                            ? 'جاري التفعيل...'
                            : 'Activating...'
                          : isArabic
                            ? 'تأكيد وتفعيل الباقة (30 يوم)'
                            : 'Confirm & Activate (30 Days)'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {(['normal', 'pro', 'max'] as SubscriptionTierId[]).map((tierId) => {
              const tierRanks: Record<SubscriptionTierId, number> = { normal: 1, pro: 2, max: 3 };
              const currentRank =
                activeTier === 'normal' || activeTier === 'pro' || activeTier === 'max'
                  ? tierRanks[activeTier]
                  : 0;
              const targetRank = tierRanks[tierId];
              const isDowngrade = currentRank > 0 && targetRank < currentRank;
              const isUpgrade = currentRank > 0 && targetRank > currentRank;
              const livePlan = platformSettings?.subscriptionPlans?.[tierId];
              const details = getPlanDisplayDetails(tierId, livePlan);
              const isCurrentPlan = activeTier === tierId;
              const isMax = tierId === 'max';
              const isPro = tierId === 'pro';
              const isLoadingThis = subCheckoutLoadingTier === tierId;
              const storeLabel = activeStoreNameAr || activeStoreNameEn || (isArabic ? 'متجري' : 'My Store');
              const subscribeWhatsappUrl = `https://wa.me/${supportWhatsappDigits}?text=${encodeURIComponent(
                isArabic
                  ? `مرحباً إدارة فلاستر، لدي استفسار بخصوص باقة ${details.name} لمتجر "${storeLabel}".`
                  : `Hello Flaster Admin, I have a question about the ${details.name} plan for "${storeLabel}".`
              )}`;

              return (
                <div
                  key={tierId}
                  className={`rounded-2xl p-6 flex flex-col justify-between space-y-5 border-2 transition-all shadow-xs ${
                    isMax
                      ? 'bg-gradient-to-b from-[#FFFDF5] to-white border-[#9E1B28] shadow-md'
                      : isPro
                        ? 'bg-[#FFFDF9] border-[#F4C430]'
                        : 'bg-[#FFFDF9] border-[#EAE4DC]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-headline font-black text-xl text-[#1C1917]">
                            {details.name}
                          </h4>
                          {isMax && (
                            <span className="px-2 py-0.5 rounded-md bg-[#9E1B28] text-[#F4C430] text-[10px] font-extrabold flex items-center gap-1">
                              <Megaphone className="w-3 h-3" />
                              <span>{isArabic ? 'واجهة إعلانية' : 'Ad Showcase'}</span>
                            </span>
                          )}
                          {isPro && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-extrabold">
                              {isArabic ? 'تجهيز وصور من فريقنا' : 'Managed Setup'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-[#9E1B28] mt-1">
                          {isArabic ? details.taglineAr : details.taglineEn}
                        </p>
                      </div>

                      {isCurrentPlan && (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold shrink-0">
                          {isArabic ? 'باقتك الحالية ✓' : 'Active ✓'}
                        </span>
                      )}
                    </div>

                    {/* Live Price & Commission Box pulled directly from Firestore */}
                    <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC] space-y-2">
                      {typeof details.priceAed === 'number' ? (
                        <div className="flex items-baseline justify-between">
                          <span className="text-xs font-bold text-[#78716C]">
                            {isArabic ? 'اشتراك شهري متجدد:' : 'Monthly Auto-Renew:'}
                          </span>
                          <div className="font-metric">
                            <span className="text-2xl font-black text-[#1C1917] tabular-nums">
                              {details.priceAed}
                            </span>{' '}
                            <span className="text-xs font-bold text-[#57534E]">
                              {isArabic ? 'د.إ / كل شهر' : 'AED / mo'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs font-bold text-[#57534E]">
                          {isArabic
                            ? 'سعر الباقة يُحدَّد مباشرة من إدارة المنصة — تواصل معنا للتفعيل.'
                            : 'Pricing is configured live by Admin — contact us to activate.'}
                        </p>
                      )}

                      {typeof details.commissionPercent === 'number' && (
                        <div className="flex items-center justify-between pt-2 border-t border-[#EAE4DC] text-xs">
                          <span className="font-semibold text-[#78716C]">
                            {isArabic ? 'نسبة العمولة على الطلبات الجديدة:' : 'Commission on new orders:'}
                          </span>
                          <span className="font-metric font-extrabold text-[#059669] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                            {details.commissionPercent}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Value-Added Perks List */}
                    <ul className="space-y-2.5 text-xs text-[#292524]">
                      {(isArabic ? details.featuresAr : details.featuresEn).map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-[#059669] flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-3 h-3" />
                          </span>
                          <span className="font-semibold leading-relaxed">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={isLoadingThis || typeof details.priceAed !== 'number'}
                      onClick={() => handleStartPlanSwitch(tierId)}
                      className={`w-full py-3 px-4 rounded-xl font-headline font-extrabold text-xs flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isCurrentPlan
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : isMax
                            ? 'bg-[#9E1B28] hover:bg-[#7F141F] text-white'
                            : isPro
                              ? 'bg-[#F4C430] hover:bg-amber-400 text-[#1C1917]'
                              : 'bg-stone-900 hover:bg-stone-800 text-white'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {isLoadingThis
                          ? isArabic
                            ? 'جاري تجهيز الاشتراك الشهري...'
                            : 'Preparing monthly plan...'
                          : isCurrentPlan
                            ? isArabic
                              ? `باقتك الحالية — تجديد مبكر (${details.name})`
                              : `Current Plan — Renew Early (${details.name})`
                            : isDowngrade
                              ? isArabic
                                ? `التبديل إلى باقة ${details.name} (شهرياً)`
                                : `Switch to ${details.name} (Monthly)`
                              : isUpgrade
                                ? isArabic
                                  ? `ترقية إلى باقة ${details.name} (شهرياً)`
                                  : `Upgrade to ${details.name} (Monthly)`
                                : isArabic
                                  ? `اشترك في ${details.name} (يتجدد شهرياً)`
                                  : `Subscribe to ${details.name} (Monthly)`}
                      </span>
                    </button>

                    <a
                      href={subscribeWhatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 rounded-lg bg-[#FAF7F2] hover:bg-stone-100 border border-[#EAE4DC] text-[#57534E] font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#059669]" />
                      <span>
                        {isArabic ? 'استفسار عبر واتساب الإدارة' : 'Ask Admin on WhatsApp'}
                      </span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Honest Bank Account Details & Financial Settlement Records */}
      {workspaceTab === 'settlements' && (
        <div className="space-y-6 animate-in fade-in">
          
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-[#991B1B] via-[#DC2626] to-amber-600 rounded-2xl p-6 sm:p-8 text-white space-y-4 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-300 text-stone-950 text-xs font-extrabold">
                  <Banknote className="w-4 h-4 text-red-700" />
                  <span>{isArabic ? 'سجل التسويات المالية وحساب المتجر البنكي' : 'Store Financial Settlement Records'}</span>
                </div>
                <h3 className="font-headline font-bold text-xl sm:text-2xl text-white">
                  {isArabic ? 'كشف حساب المبيعات وصافي مستحقات المتجر' : 'Store Sales & Net Payout Statement'}
                </h3>
                <p className="text-xs text-amber-100 max-w-2xl">
                  {isArabic
                    ? `يحسب هذا الجدول تلقائياً إجمالي المبيعات، والمدفوعات الإلكترونية عبر بوابة زينا (Ziina)، والمقبوضات النقدية، ويخصم نسبة العمولة (${effectiveCommissionPercent}%) ليظهر لك الصافي بدقة.`
                    : `Automatically calculates gross sales, online Ziina payments, cash collected, and nets the ${effectiveCommissionPercent}% platform fee.`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportSettlementCSV}
                  className="px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-headline font-bold text-xs flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{isArabic ? 'تنزيل كشف الحساب (Excel/CSV)' : 'Export Statement (CSV)'}</span>
                </button>
              </div>
            </div>

            {statementSuccessMsg && (
              <div className="p-3 bg-white/20 border border-white/40 text-white rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-amber-300" />
                <span>{statementSuccessMsg}</span>
              </div>
            )}
          </div>

          {/* Honest, Editable Bank Account Record Card */}
          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EAE4DC] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-amber-100 text-[#DC2626] flex items-center justify-center font-bold text-lg border border-amber-300">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-headline font-bold text-sm text-[#1C1917]">
                    {isArabic ? 'بيانات الحساب البنكي للمتجر (لحفظ رقم الـ IBAN للتحويل)' : 'Saved Store Bank Details (IBAN Record)'}
                  </h4>
                  <p className="text-xs text-[#78716C]">
                    {isArabic ? 'سجّل هنا اسم البنك ورقم الآيبان (IBAN) الخاص بالمتجر للرجوع إليه عند تحويل المستحقات الأسبوعية' : 'Record your store bank name and UAE IBAN here for weekly payout transfers'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsIbanEditing(!isIbanEditing)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 cursor-pointer transition-colors"
              >
                {isIbanEditing ? (isArabic ? 'إغلاق التعديل' : 'Cancel Edit') : (isArabic ? 'تعديل بيانات البنك ✎' : 'Edit Bank Info ✎')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1">
                <span className="text-[#78716C] block font-semibold">{isArabic ? 'اسم البنك:' : 'Bank Name:'}</span>
                {isIbanEditing ? (
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#EAE4DC] rounded-lg text-xs text-[#1C1917]"
                  />
                ) : (
                  <strong className="text-[#1C1917] block text-sm">{bankName}</strong>
                )}
              </div>

              <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1">
                <span className="text-[#78716C] block font-semibold">{isArabic ? 'رقم الآيبان المسجل (IBAN):' : 'Saved IBAN:'}</span>
                {isIbanEditing ? (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={wioIban}
                      onChange={(e) => setWioIban(e.target.value)}
                      className="px-2.5 py-1.5 bg-white border border-[#EAE4DC] rounded-lg font-metric text-xs flex-1 text-[#1C1917]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsIbanEditing(false);
                        setStatementSuccessMsg(isArabic ? '✓ تم حفظ بيانات الحساب البنكي والآيبان بنجاح!' : '✓ Bank details saved!');
                        setTimeout(() => setStatementSuccessMsg(null), 3500);
                      }}
                      className="px-3 py-1.5 bg-[#059669] text-white rounded-lg font-bold text-xs cursor-pointer"
                    >
                      {isArabic ? 'حفظ ✓' : 'Save ✓'}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <strong className="font-metric text-sm text-[#1C1917] tracking-wider">{wioIban}</strong>
                  </div>
                )}
              </div>

              <div className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#EAE4DC] space-y-1">
                <span className="text-[#78716C] block font-semibold">{isArabic ? 'بوابة الدفع الإلكتروني المرتبطة:' : 'Online Payment Gateway:'}</span>
                <strong className="text-[#059669] block text-sm">
                  {isArabic ? 'بوابة الدفع الإلكتروني المعتمدة (Ziina API v2 / Apple Pay & Cards)' : 'Certified Payment Gateway (Ziina API v2 / Apple Pay & Cards)'}
                </strong>
              </div>
            </div>
          </div>

          {/* Financial Breakdown KPI Cards: Cash vs Online Settlement */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 font-metric">
            
            <div className="bg-[#FFFDF9] rounded-xl p-4 border border-[#EAE4DC] shadow-xs space-y-1">
              <span className="text-xs text-[#78716C] block">{isArabic ? 'صافي أرباح متجرك' : 'Your Net Earnings'}</span>
              <div className="text-xl font-bold text-[#059669]">
                {merchantNetEarningsTotal.toFixed(2)} <span className="text-xs font-semibold text-[#059669]">{t.currency}</span>
              </div>
              <span className="text-[10px] text-[#78716C] block">
                {isArabic ? `من إجمالي مبيعات ${totalGrossSales.toFixed(2)} د.إ` : `From ${totalGrossSales.toFixed(2)} AED sales`}
              </span>
            </div>

            <div className="bg-emerald-50/70 rounded-xl p-4 border border-emerald-200 shadow-xs space-y-1">
              <span className="text-xs text-emerald-900 font-bold block">{isArabic ? 'علينا ندفعه لك (إلكتروني)' : 'Platform Owes You (Online)'}</span>
              <div className="text-xl font-bold text-[#059669]">
                {platformOwesMerchantTotal.toFixed(2)} <span className="text-xs font-semibold text-[#059669]">{t.currency}</span>
              </div>
              <span className="text-[10px] text-emerald-800 block">
                {electronicOrders.length} {isArabic ? `طلب إلكتروني (${electronicSales.toFixed(2)} د.إ)` : `online (${electronicSales.toFixed(2)} AED)`}
              </span>
            </div>

            <div className="bg-red-50/70 rounded-xl p-4 border border-red-200 shadow-xs space-y-1">
              <span className="text-xs text-red-900 font-bold block">{isArabic ? 'عليك تدفعه لنا (نقدي)' : 'You Owe Platform (Cash)'}</span>
              <div className="text-xl font-bold text-[#DC2626]">
                {merchantOwesPlatformTotal.toFixed(2)} <span className="text-xs font-semibold text-[#DC2626]">{t.currency}</span>
              </div>
              <span className="text-[10px] text-red-800 block">
                {cashOrders.length} {isArabic ? `طلب نقدي (${cashSales.toFixed(2)} د.إ)` : `cash (${cashSales.toFixed(2)} AED)`}
              </span>
            </div>

            <div className="bg-[#FFFDF9] rounded-xl p-4 border border-[#EAE4DC] shadow-xs space-y-1">
              <span className="text-xs text-[#78716C] block">{isArabic ? `عمولة المنصة (${effectiveCommissionPercent}%)` : `Platform Fee (${effectiveCommissionPercent}%)`}</span>
              <div className="text-xl font-bold text-[#1C1917]">
                {platformCommissionTotal.toFixed(2)} <span className="text-xs font-semibold text-[#78716C]">{t.currency}</span>
              </div>
              <span className="text-[10px] text-[#78716C] block">{validOrders.length} {isArabic ? 'طلب معتمد' : 'valid orders'}</span>
            </div>

            <div className={`rounded-xl p-4 border shadow-xs space-y-1 ${
              netBalanceFils >= 0
                ? 'bg-emerald-50 border-emerald-300'
                : 'bg-amber-50 border-amber-300'
            }`}>
              <span className={`text-xs font-bold block ${
                netBalanceFils >= 0 ? 'text-emerald-900' : 'text-amber-950'
              }`}>
                {netBalanceFils >= 0
                  ? (isArabic ? 'صافي التسوية: علينا لك' : 'Net: Platform Pays You')
                  : (isArabic ? 'صافي التسوية: عليك لنا' : 'Net: You Pay Platform')}
              </span>
              <div className={`text-2xl font-black ${
                netBalanceFils >= 0 ? 'text-[#059669]' : 'text-amber-800'
              }`}>
                {netBalanceAed.toFixed(2)} <span className="text-xs font-semibold">{t.currency}</span>
              </div>
              <span className="text-[10px] text-[#57534E] font-semibold block">
                {netBalanceFils >= 0
                  ? (isArabic ? 'يُحوَّل لحساب متجرك' : 'Transfer to your bank')
                  : (isArabic ? 'مستحق التحويل للمنصة' : 'Due to Flaster')}
              </span>
            </div>

          </div>

          {/* Orders Financial Audit Table */}
          <div className="bg-[#FFFDF9] rounded-xl border border-[#EAE4DC] overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-[#EAE4DC] flex items-center justify-between">
              <h4 className="font-headline font-bold text-sm text-[#1C1917] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#DC2626]" />
                <span>{isArabic ? 'كشف حساب الطلبات (نقدي vs إلكتروني)' : 'Order Settlement Ledger (Cash vs Online)'}</span>
              </h4>
              <span className="font-metric text-xs text-[#78716C]">{validOrders.length} {isArabic ? 'طلب' : 'orders'}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-[#FAF7F2] border-b border-[#EAE4DC] text-[#78716C] font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">{isArabic ? 'رقم الطلب' : 'Code'}</th>
                    <th className="px-4 py-3">{isArabic ? 'المنتج / العرض' : 'Product / Item'}</th>
                    <th className="px-4 py-3">{isArabic ? 'طريقة الدفع' : 'Payment'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'سعر المنتج' : 'Item Base'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'صافي ربحك' : 'Your Profit'}</th>
                    <th className="px-4 py-3 text-end">{isArabic ? 'التسوية (لنا / لك)' : 'Settlement'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4DC] font-metric">
                  {validOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[#78716C] font-sans">
                        {isArabic
                          ? 'لا توجد طلبات مسجلة لهذا المتجر حتى الآن.'
                          : 'No orders recorded for this store yet.'}
                      </td>
                    </tr>
                  ) : (
                    validOrders.map((order) => {
                      const l = computeOrderLedger(order);

                      return (
                        <tr key={order.id} className="hover:bg-[#FAF7F2] transition-colors">
                          <td className="px-4 py-3 font-bold text-[#1C1917]">{order.code}</td>
                          <td className="px-4 py-3 text-[#57534E]">
                            {isArabic ? order.item.title.ar : order.item.title.en} × {order.quantity}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              l.isCash ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {l.isCash ? (isArabic ? 'نقدي بالفرع' : 'Cash') : (isArabic ? 'دفع إلكتروني' : 'Online')}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-end font-semibold text-[#1C1917]">
                            {filsToAed(l.merchantSubtotalFils).toFixed(2)} AED
                          </td>
                          <td className="px-4 py-3 text-end font-bold text-[#059669]">
                            {filsToAed(l.merchantNetEarningsFils).toFixed(2)} AED
                          </td>
                          <td className="px-4 py-3 text-end font-bold">
                            {l.isCash ? (
                              <span className="text-[#DC2626]">
                                {isArabic
                                  ? `عليك لنا: ${filsToAed(l.merchantOwesPlatformFils).toFixed(2)} د.إ`
                                  : `You owe: ${filsToAed(l.merchantOwesPlatformFils).toFixed(2)} AED`}
                              </span>
                            ) : (
                              <span className="text-[#059669]">
                                {isArabic
                                  ? `علينا لك: ${filsToAed(l.platformOwesMerchantFils).toFixed(2)} د.إ`
                                  : `We owe you: ${filsToAed(l.platformOwesMerchantFils).toFixed(2)} AED`}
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

        </div>
      )}

      {/* Broadcast Surplus Batch Modal */}
      {showBroadcastModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-900/70 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
          onClick={() => setShowBroadcastModal(false)}
        >
          <div 
            className="relative w-full max-w-2xl bg-[#FFFDF9] rounded-2xl sm:rounded-3xl shadow-2xl border border-[#EAE4DC] flex flex-col max-h-[92vh] overflow-hidden my-auto animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header with Prominent Exit Button */}
            <div className="sticky top-0 z-20 bg-[#FAF7F2] border-b border-[#EAE4DC] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#DC2626] to-amber-500 text-white flex items-center justify-center shadow-xs">
                  <Sparkles className="w-5 h-5 text-amber-100" />
                </div>
                <div>
                  <h3 className="font-headline font-extrabold text-base sm:text-lg text-[#1C1917]">
                    {editingListingId
                      ? (isArabic ? 'تحديث وتعديل المنتج وأوقات العرض ✏️' : 'Edit Product & Offer Pickup Times ✏️')
                      : (isArabic ? 'إضافة منتج أو عرض جديد للمتجر' : t.quickBroadcastTitle)}
                  </h3>
                  <p className="text-xs text-[#78716C]">
                    {editingListingId
                      ? (isArabic ? 'عدّل أوقات الاستلام، الأسعار، الكميات أو الصورة واحفظ التغييرات فوراً' : 'Update pickup window, prices, stock, or photo immediately')
                      : (isArabic ? 'أدخل تفاصيل المنتج أو العرض، ارفع صورته الحقيقية، واعرضه للزبائن فوراً' : 'Enter your product or offer details, upload a real photo, and go live immediately')}
                  </p>
                </div>
              </div>

              {/* High-visibility Close Button */}
              <button
                type="button"
                onClick={() => {
                  setEditingListingId(null);
                  setShowBroadcastModal(false);
                }}
                className="w-9 h-9 rounded-full bg-white border border-[#EAE4DC] text-stone-600 hover:text-stone-900 hover:bg-stone-100 flex items-center justify-center cursor-pointer shadow-xs transition-colors shrink-0"
                title={isArabic ? 'إغلاق وخروج' : 'Close & Exit'}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form onSubmit={handleSubmitBroadcast} noValidate className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs overscroll-contain">
                
                {/* 1. Store Name & Service Zone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'اسم المتجر / المنشأة *' : 'Store / Business Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isArabic ? 'مثال: أسواق الحمراء، مخبز الشريشة...' : 'e.g. Al Hamra Market / Bakery'}
                      value={formData.restaurantName}
                      onChange={(e) => setFormData({ ...formData, restaurantName: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'المنطقة التابعة برأس الخيمة *' : 'Service Zone *'}
                    </label>
                    <select
                      value={formData.neighborhood}
                      onChange={(e) => setFormData({ ...formData, neighborhood: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626] cursor-pointer"
                    >
                      {regions.length > 0 ? (
                        regions.filter(r => r.id !== 'region-all').map((r) => (
                          <option key={r.id} value={r.name}>
                            {isArabic ? `${r.nameAr} (${r.cityAr})` : `${r.name} (${r.city})`}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="Sharisha Core">الشريشة (Sharisha)</option>
                          <option value="Al Hamra Village">قرية الحمراء (Al Hamra)</option>
                          <option value="Mina Al Arab">ميناء العرب (Mina Al Arab)</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>

                {/* 1.5 Offer Section Selector: Surplus vs Discounted Meals */}
                <div className="space-y-2">
                  <label className="block font-semibold text-[#1C1917]">
                    {isArabic ? 'القسم الذي سيظهر فيه الصنف *' : 'Listing Section *'}
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, offerType: 'surplus' })}
                      className={`p-3 rounded-xl border-2 text-start transition-all cursor-pointer flex items-center gap-2.5 ${
                        formData.offerType === 'surplus'
                          ? 'bg-[#EFF4EC] border-[#6E8462] text-[#2F3E28] shadow-xs'
                          : 'bg-white border-[#EAE4DC] text-[#57534E] hover:border-[#6E8462]/50'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${formData.offerType === 'surplus' ? 'bg-[#6E8462] text-white' : 'bg-[#FAF7F2] text-[#6E8462]'}`}>
                        <Leaf className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="block text-xs font-extrabold">
                          {isArabic ? 'قسم الفائض' : 'Surplus Food'}
                        </span>
                        <span className="block text-[10px] opacity-80">
                          {isArabic ? 'فائض طعام طازج يومي' : 'Daily fresh surplus'}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, offerType: 'discounted' })}
                      className={`p-3 rounded-xl border-2 text-start transition-all cursor-pointer flex items-center gap-2.5 ${
                        formData.offerType === 'discounted'
                          ? 'bg-[#FEF9E1] border-[#F4C430] text-[#3B2800] shadow-xs'
                          : 'bg-white border-[#EAE4DC] text-[#57534E] hover:border-[#F4C430]'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${formData.offerType === 'discounted' ? 'bg-[#9E1B28] text-[#F4C430]' : 'bg-[#FAF7F2] text-[#9E1B28]'}`}>
                        <Tag className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="block text-xs font-extrabold">
                          {isArabic ? 'قسم العروض والتخفيضات' : 'Deals & Discounts'}
                        </span>
                        <span className="block text-[10px] opacity-80">
                          {isArabic ? 'عروض وتخفيضات على أي منتج أو وجبة' : 'Discounts on any item or product'}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* 2. Product / Offer Names */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'اسم المنتج أو العرض (عربي) *' : 'Product / Offer Name (Arabic) *'}
                    </label>
                    <input
                      type="text"
                      placeholder={isArabic ? 'مثال: عرض منتجات بقالة، كرواسون طازج، وجبة عائلية...' : 'e.g. Discounted Grocery Pack, Fresh Croissants'}
                      value={formData.titleAr}
                      onChange={(e) => setFormData({ ...formData, titleAr: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'اسم المنتج أو العرض (إنجليزي)' : 'Product / Offer Name (English)'}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Discounted Grocery Pack / Fresh Meal"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>
                </div>

                {/* 3. MANDATORY REAL PRODUCT PHOTO UPLOAD (Photo Bank Removed) */}
                <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#EAE4DC] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Camera className="w-4 h-4 text-[#DC2626]" />
                      <span className="font-bold text-xs text-[#1C1917]">
                        {isArabic ? 'صورة حقيقية للمنتج أو العرض * (إلزامي من جهازك أو الكاميرا)' : 'Real Product Photo * (Required from device or camera)'}
                      </span>
                    </div>
                    {formData.imageUrl && (
                      <span className="text-[11px] font-bold text-emerald-700">
                        ✓ {isArabic ? 'تم رفع الصورة' : 'Photo Ready'}
                      </span>
                    )}
                  </div>

                  {/* Hidden native file input */}
                  <input
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    onChange={handleImageFileChange}
                    className="hidden"
                  />

                  {formData.imageUrl ? (
                    <div className="relative rounded-xl overflow-hidden border border-[#EAE4DC] bg-black/5 aspect-[16/9] max-h-48 group">
                      <img
                        src={formData.imageUrl}
                        alt="Product Preview"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 flex items-end justify-between p-3">
                        <span className="text-[11px] text-white font-semibold bg-black/50 px-2.5 py-1 rounded-lg">
                          {isArabic ? 'صورة المنتج المرفوعة' : 'Uploaded Product Photo'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-stone-50 text-stone-900 font-bold text-xs shadow-sm cursor-pointer flex items-center gap-1"
                          >
                            <Upload className="w-3.5 h-3.5 text-[#DC2626]" />
                            <span>{isArabic ? 'تغيير الصورة' : 'Change'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormData((prev) => ({ ...prev, imageUrl: '' }))}
                            className="px-2.5 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs shadow-sm cursor-pointer"
                            title={isArabic ? 'حذف الصورة' : 'Remove Photo'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all space-y-2 group ${
                        imageValidationError
                          ? 'border-red-500 bg-red-50/40'
                          : 'border-amber-400 hover:border-[#DC2626] bg-white hover:bg-amber-50/40'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-full bg-amber-100 text-[#DC2626] mx-auto flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="font-bold text-xs text-[#1C1917]">
                        {isArabic ? 'اضغط هنا لرفع صورة حقيقية للمنتج أو العرض من جهازك أو الكاميرا' : 'Click to upload a real photo of your product'}
                      </p>
                      <p className="text-[11px] text-[#78716C]">
                        {isArabic ? 'يجب رفع صورة حقيقية لمنتجك (JPG, PNG, WebP) — لا توجد صور جاهزة' : 'Real product photo required (JPG, PNG, WebP)'}
                      </p>
                    </div>
                  )}

                  {imageValidationError && (
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-800 text-xs font-bold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{imageValidationError}</span>
                    </div>
                  )}
                </div>

                {/* 4. Category & Stock */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {t.selectCategory}
                    </label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value as Category })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626] cursor-pointer"
                    >
                      <option value="restaurants_cafeterias">
                        {isArabic ? 'مطاعم وكفتيريات' : 'Restaurants & Cafeterias'}
                      </option>
                      <option value="bakeries_coffeeshops">
                        {isArabic ? 'مخابز وكوفي شوب' : 'Bakeries & Coffee Shops'}
                      </option>
                      <option value="supermarkets_groceries">
                        {isArabic ? 'أسواق ومواد غذائية' : 'Supermarkets & Groceries'}
                      </option>
                      <option value="home_businesses">
                        {isArabic ? 'مشاريع منزلية' : 'Home-Based Businesses'}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {t.quantityAvailable} *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      required
                      value={formData.stock}
                      onChange={(e) => setFormData({ ...formData, stock: parseInt(e.target.value) || 1 })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-sm font-metric text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>
                </div>

                {/* 5. Pricing: Regular vs Discounted Price (Any Positive Price + Automatic 1.50 AED Customer Service Fee) */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block font-semibold text-[#1C1917] mb-1.5">
                        {t.regularPriceAed} ({isArabic ? 'السعر قبل الخصم' : 'Before Discount'}) *
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          required
                          value={formData.originalPrice}
                          onChange={(e) => setFormData({ ...formData, originalPrice: parseFloat(e.target.value) || 0 })}
                          className="w-full h-11 px-3 pe-12 bg-white border border-[#EAE4DC] rounded-xl text-sm font-metric text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                        />
                        <span className="absolute end-3 top-3 text-xs text-[#78716C] font-metric font-semibold">AED</span>
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-[#1C1917] mb-1.5">
                        {t.rescuePriceAed} *
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          required
                          value={formData.discountedPrice}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setFormData({ ...formData, discountedPrice: val });
                            if (val >= MIN_MERCHANT_ITEM_PRICE_AED) {
                              setPriceValidationError(null);
                            }
                          }}
                          className={`w-full h-11 px-3 pe-12 bg-white border rounded-xl text-sm font-metric font-extrabold focus:outline-none ${
                            formData.discountedPrice < MIN_MERCHANT_ITEM_PRICE_AED
                              ? 'border-red-500 text-red-600 focus:border-red-600'
                              : 'border-[#EAE4DC] text-[#DC2626] focus:border-[#DC2626]'
                          }`}
                        />
                        <span className="absolute end-3 top-3 text-xs text-[#DC2626] font-metric font-bold">AED</span>
                      </div>
                      {formData.discountedPrice < MIN_MERCHANT_ITEM_PRICE_AED ? (
                        <p className="text-[11px] text-red-600 font-bold mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isArabic
                              ? 'يرجى إدخال سعر أكبر من 0 درهم'
                              : 'Please enter a price greater than 0 AED'}
                          </span>
                        </p>
                      ) : formData.originalPrice > formData.discountedPrice ? (
                        <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                          ✓ {isArabic ? 'نسبة الخصم للزبون: ' : 'Discount rate: '}
                          {Math.round(((formData.originalPrice - formData.discountedPrice) / formData.originalPrice) * 100)}%
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {priceValidationError && (
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-800 text-xs font-bold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{priceValidationError}</span>
                    </div>
                  )}

                  {/* Automatic Customer Price Preview */}
                  {CUSTOMER_SERVICE_FEE_AED > 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-300 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-amber-950 font-bold">
                        <span className="flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-amber-700" />
                          <span>
                            {isArabic
                              ? 'احتساب السعر التلقائي للزبون (مقفل وغير قابل للتعديل):'
                              : 'Automatic Customer Price Breakdown (Locked):'}
                          </span>
                        </span>
                        <span className="text-[10px] font-extrabold text-amber-900">
                          {isArabic ? 'تلقائي ومقفل' : 'Locked'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-amber-200/80 font-metric text-[11px] tabular-nums">
                        <div className="bg-white/80 rounded-lg p-2 border border-amber-200/70">
                          <span className="text-[#78716C] block text-[10px] font-sans">
                            {isArabic ? 'سعر الصنف (لك)' : 'Your Price'}
                          </span>
                          <strong className="text-[#1C1917] text-xs">
                            {Math.max(0, formData.discountedPrice || 0).toFixed(2)} {t.currency}
                          </strong>
                        </div>
                        <div className="bg-white/80 rounded-lg p-2 border border-amber-200/70">
                          <span className="text-amber-800 block text-[10px] font-sans">
                            {isArabic ? 'إضافة المنصة (ثابتة)' : 'Platform Markup'}
                          </span>
                          <strong className="text-amber-700 text-xs">
                            +{CUSTOMER_SERVICE_FEE_AED.toFixed(2)} {t.currency}
                          </strong>
                        </div>
                        <div className="bg-emerald-50 rounded-lg p-2 border border-emerald-200">
                          <span className="text-emerald-800 block text-[10px] font-sans">
                            {isArabic ? 'السعر الظاهر للزبون' : 'Customer Display Price'}
                          </span>
                          <strong className="text-emerald-900 text-xs font-extrabold">
                            {(Math.max(0, formData.discountedPrice || 0) + CUSTOMER_SERVICE_FEE_AED).toFixed(2)} {t.currency}
                          </strong>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-emerald-950 font-bold">
                        <span>
                          {isArabic ? 'السعر الظاهر للزبون في التطبيق:' : 'Final Customer Display Price:'}
                        </span>
                        <span className="font-metric font-extrabold text-sm text-emerald-800 tabular-nums">
                          {Math.max(0, formData.discountedPrice || 0).toFixed(2)} {t.currency}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        {isArabic
                          ? 'يظهر للزبون نفس السعر الذي تحدده بدون أي رسوم خدمة إضافية (0.00 درهم)، ويدفع الزبون مباشرة في مطعمك وتُسجَّل عمولة المنصة المتفق عليها تلقائياً.'
                          : 'Customers see your exact price with zero added service fee (0.00 AED). Customers pay directly at your store and the agreed commission is tracked automatically.'}
                      </p>
                    </div>
                  )}
                </div>

                {/* 6. Pickup Window & Offer Duration (Hours, 1 Week, 2 Weeks, 3 Weeks, 1 Month) */}
                <div className="space-y-3.5">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'ساعات الاستلام من الفرع *' : 'Pickup Window *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.pickupHoursPlaceholder}
                      value={formData.pickupWindow}
                      onChange={(e) => setFormData({ ...formData, pickupWindow: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs font-metric text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#DC2626]" />
                      <span>
                        {lang === 'ar'
                          ? 'مدة بقاء العرض في المتجر (بدون الحاجة للتحديث اليومي) *'
                          : 'Offer Duration (No Daily Reposting Needed) *'}
                      </span>
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[
                        { hours: 4, ar: 'اليوم (4 ساعات)', en: 'Today (4 hrs)' },
                        { hours: 24, ar: 'يوم واحد (24 ساعة)', en: '1 Day (24 hrs)' },
                        { hours: 168, ar: 'أسبوع واحد (7 أيام)', en: '1 Week (7 days)' },
                        { hours: 336, ar: 'أسبوعان (14 يوماً)', en: '2 Weeks (14 days)' },
                        { hours: 504, ar: '3 أسابيع (21 يوماً)', en: '3 Weeks (21 days)' },
                        { hours: 720, ar: 'شهر كامل (30 يوماً)', en: '1 Month (30 days)' },
                      ].map((opt) => {
                        const isSelected = formData.expiryHours === opt.hours;
                        return (
                          <button
                            key={opt.hours}
                            type="button"
                            onClick={() => setFormData({ ...formData, expiryHours: opt.hours })}
                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#9E1B28] text-white border-[#9E1B28] shadow-xs'
                                : 'bg-white text-[#1C1917] border-[#EAE4DC] hover:border-amber-400'
                            }`}
                          >
                            {isArabic ? opt.ar : opt.en}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 7. Allergens & Key Ingredients */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'مسببات الحساسية (اختياري)' : 'Allergens (optional)'}
                    </label>
                    <input
                      type="text"
                      placeholder="Gluten, Dairy, Nuts, Eggs"
                      value={formData.allergens}
                      onChange={(e) => setFormData({ ...formData, allergens: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      {lang === 'ar' ? 'المكونات الأساسية' : 'Key Ingredients'}
                    </label>
                    <input
                      type="text"
                      placeholder="Wheat flour, butter, milk..."
                      value={formData.ingredients}
                      onChange={(e) => setFormData({ ...formData, ingredients: e.target.value })}
                      className="w-full h-11 px-3 bg-white border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-[#DC2626]"
                    />
                  </div>
                </div>

              </div>

              {/* Sticky Form Footer with Inline Validation Error, Close, and Submit Actions */}
              <div className="sticky bottom-0 z-20 bg-[#FAF7F2] border-t border-[#EAE4DC] px-5 py-3.5 space-y-2.5">
                {formSubmitError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs font-bold flex items-center gap-2 animate-in fade-in">
                    <span>⚠️</span>
                    <span>{formSubmitError}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingListingId(null);
                      setFormSubmitError(null);
                      setShowBroadcastModal(false);
                    }}
                    className="px-5 py-2.5 rounded-xl border border-[#EAE4DC] bg-white hover:bg-stone-50 text-stone-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                  >
                    <X className="w-4 h-4" />
                    <span>{isArabic ? 'إلغاء وخروج' : 'Cancel & Exit'}</span>
                  </button>

                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-headline font-bold text-xs shadow-lg shadow-red-600/25 active:scale-95 transition-all cursor-pointer flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    <span>
                      {editingListingId
                        ? (isArabic ? 'حفظ التعديلات وتحديث العرض فوراً ✓' : 'Save Changes & Update Offer ✓')
                        : (isArabic ? 'نشر العرض في المتجر الآن 🚀' : t.launchBroadcast)}
                    </span>
                  </button>
                </div>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* Customer Pass Verification & Scanner Modal — Fixed Scrollable Structure */}
      {showVerifyModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-stone-900/75 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
          onClick={() => {
            setShowVerifyModal(false);
            setVerifiedSuccess(null);
            setVerifyError(null);
          }}
        >
          <div 
            className="relative w-full max-w-lg bg-[#FFFDF9] rounded-2xl sm:rounded-3xl shadow-2xl border border-[#EAE4DC] flex flex-col max-h-[90vh] overflow-hidden my-auto animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header with Prominent Close Button */}
            <div className="sticky top-0 z-20 bg-[#FAF7F2] border-b border-[#EAE4DC] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-[#059669] flex items-center justify-center shadow-xs">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-headline font-extrabold text-base text-[#1C1917]">
                    {isArabic ? 'التحقق من تذكرة الزبون وتسليم الطلب' : 'Verify Customer Pass & Handover'}
                  </h3>
                  <p className="text-xs text-[#78716C]">
                    {isArabic ? 'اكتب رقم التذكرة أو اضغط على زر التسليم بجانب الطلب مباشرة' : 'Enter ticket code or tap Hand Over next to the order'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowVerifyModal(false);
                  setVerifiedSuccess(null);
                  setVerifyError(null);
                }}
                className="w-9 h-9 rounded-full bg-white border border-[#EAE4DC] flex items-center justify-center text-stone-600 hover:text-stone-950 hover:bg-stone-100 cursor-pointer shadow-xs shrink-0"
                title={isArabic ? 'إغلاق وخروج' : 'Close & Exit'}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0 overscroll-contain">
              {/* Compact Camera Scanner View */}
              <div className="relative h-36 rounded-xl bg-stone-900 border-2 border-dashed border-emerald-500/60 overflow-hidden flex flex-col items-center justify-center text-white p-3">
                <div className="absolute inset-x-8 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_#34d399] animate-pulse" />
                <div className="w-20 h-20 border-2 border-emerald-400/70 rounded-lg relative flex items-center justify-center mb-1.5">
                  <div className="w-full h-full bg-emerald-500/10" />
                  <span className="absolute text-[10px] text-emerald-300 font-bold bg-black/60 px-2 py-0.5 rounded whitespace-nowrap">
                    {isArabic ? 'وجه الكاميرا لكود الزبون' : 'Align QR inside box'}
                  </span>
                </div>
                <p className="text-[11px] text-stone-300 text-center">
                  {isArabic ? 'أو استخدم الإدخال السريع أو زر التسليم المباشر بالأسفل ↓' : 'Or use manual code entry / direct handover below ↓'}
                </p>
              </div>

              {/* Quick Code Search Input */}
              <div className="space-y-1.5 text-xs">
                <label className="block font-bold text-[#1C1917]">
                  {isArabic ? 'أدخل رقم التذكرة أو اسم الزبون للتحقق والتسليم:' : 'Enter ticket number or customer name:'}
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder={isArabic ? 'مثال: 8921 أو اسم الزبون...' : 'e.g. 8921 or customer...'}
                      value={verifyCodeInput}
                      onChange={(e) => {
                        setVerifyCodeInput(e.target.value);
                        if (verifyError) setVerifyError(null);
                      }}
                      className="w-full h-11 ps-9 pe-4 bg-white border border-[#EAE4DC] rounded-xl text-sm font-metric text-[#1C1917] focus:outline-none focus:border-[#059669]"
                    />
                    <Search className="w-4 h-4 text-stone-400 absolute start-3 top-3.5" />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleVerifyCodeDirectly()}
                    disabled={isVerifying || !verifyCodeInput.trim()}
                    className="px-4 h-11 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    {isVerifying ? (
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    <span>{isArabic ? 'تحقق وتسليم ✓' : 'Verify & Hand Over'}</span>
                  </button>
                </div>
              </div>

              {verifiedSuccess && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xl flex items-center gap-2 text-xs font-bold animate-in fade-in">
                  <CheckCircle className="w-4 h-4 text-[#059669] shrink-0" />
                  <span>{verifiedSuccess}</span>
                </div>
              )}

              {verifyError && (
                <div className="p-3.5 bg-red-50 border border-red-300 text-red-900 rounded-xl flex items-center gap-2 text-xs font-bold animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                  <span>{verifyError}</span>
                </div>
              )}

              {/* Orders Matching Feed */}
              <div className="space-y-2.5 pt-1">
                <span className="text-[11px] font-extrabold text-[#1C1917] uppercase tracking-wider block">
                  {isArabic ? 'اضغط على "تسليم الطلب ✓" بجانب طلب الزبون:' : 'Tap "Hand Over ✓" next to customer order:'}
                </span>

                <div className="space-y-2">
                  {orders
                    .filter((o) => 
                      !verifyCodeInput.trim() || 
                      o.code.toLowerCase().includes(verifyCodeInput.toLowerCase()) ||
                      (o.pickupCode && o.pickupCode.includes(verifyCodeInput)) ||
                      (o.customerName && o.customerName.toLowerCase().includes(verifyCodeInput.toLowerCase())) ||
                      o.item.title.ar.includes(verifyCodeInput) ||
                      o.item.title.en.toLowerCase().includes(verifyCodeInput.toLowerCase())
                    )
                    .map((order) => {
                      const isCollected = order.status === 'collected';
                      const title = isArabic ? order.item.title.ar : order.item.title.en;

                      return (
                        <div
                          key={order.id}
                          className="p-3.5 rounded-xl border border-[#EAE4DC] bg-[#FAF7F2] flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-metric font-extrabold text-[#059669] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 shrink-0">
                                {order.code}
                              </span>
                              <span className="font-bold text-[#1C1917] truncate">
                                {title}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78716C]">
                              {order.customerName || (isArabic ? 'زبون' : 'Customer')} • {order.quantity}x • {order.totalAed} {t.currency}
                            </p>
                          </div>

                          {isCollected ? (
                            <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-[11px] shrink-0">
                              ✓ {isArabic ? 'تم التسليم' : 'Handed Over'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleVerifyCodeDirectly(order, order.pickupCode || order.code)}
                              disabled={isVerifying}
                              className="px-3.5 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs shadow-sm active:scale-95 transition-all disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              {isArabic ? 'تسليم الطلب ✓' : 'Hand Over ✓'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            {/* Sticky Bottom Dismiss Footer */}
            <div className="sticky bottom-0 z-20 bg-[#FAF7F2] border-t border-[#EAE4DC] px-5 py-3.5">
              <button
                type="button"
                onClick={() => {
                  setShowVerifyModal(false);
                  setVerifiedSuccess(null);
                  setVerifyError(null);
                }}
                className="w-full h-11 rounded-xl bg-white hover:bg-stone-100 border border-[#EAE4DC] text-[#1C1917] text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
              >
                <X className="w-4 h-4 text-[#DC2626]" />
                <span>{isArabic ? 'إغلاق وخروج من نافذة التحقق' : 'Close & Exit Verification'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
