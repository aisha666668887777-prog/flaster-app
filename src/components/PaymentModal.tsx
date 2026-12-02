import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Store,
  Receipt,
  Sparkles,
  Phone,
  User,
  ArrowRight,
  Coins,
  AlertCircle,
  Truck,
  MapPin,
} from 'lucide-react';
import {
  SurplusItem,
  Language,
  FulfillmentType,
  UserAddress,
  CustomerProfile,
  Order,
} from '../types';
import { translations } from '../translations';
import {
  MIN_REDEMPTION_POINTS,
  getCustomerItemPriceFils,
  aedToFils,
  filsToAed,
  PlatformSettings,
} from '../config/platformConfig';

export interface MerchantDeliveryCheckoutConfig {
  offersDelivery: boolean;
  deliveryFeeFils: number;
  minDeliveryOrderFils: number;
  acceptsCardAtRestaurant: boolean;
}

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemsToBuy: { item: SurplusItem; quantity: number }[];
  lang: Language;
  customerPointsBalance?: number;
  savedAddresses?: UserAddress[];
  customerProfile?: CustomerProfile | null;
  storeOffersDelivery?: boolean;
  merchantDeliveryConfig?: MerchantDeliveryCheckoutConfig;
  platformSettings?: PlatformSettings;
  onPaymentSuccess: (details: {
    fulfillmentType: FulfillmentType;
    customerName: string;
    customerPhone: string;
    deliveryAddress?: string;
    paymentMethod: 'pickup_cash';
    pointsRedeemed?: number;
    pointsDiscountAed?: number;
    paymentTransactionId?: string;
    paymentStatus?: Order['paymentStatus'];
    paymentGateway?: string;
  }) => Promise<{ success: boolean; error?: string } | void> | void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  itemsToBuy,
  lang,
  customerPointsBalance = 0,
  savedAddresses = [],
  customerProfile,
  storeOffersDelivery = false,
  merchantDeliveryConfig,
  platformSettings,
  onPaymentSuccess,
}) => {
  const t = translations[lang];
  const isArabic = lang === 'ar';

  const [customerName, setCustomerName] = useState(
    customerProfile?.name || (isArabic ? 'عميل فلاستر' : 'Flaster Customer')
  );
  const [customerPhone, setCustomerPhone] = useState(customerProfile?.phone || '+971 50 000 0000');
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [applyPoints, setApplyPoints] = useState<boolean>(false);
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0);

  const firstMerchant = itemsToBuy[0]?.item?.merchant;
  const effectiveOffersDelivery = Boolean(
    merchantDeliveryConfig?.offersDelivery ??
      firstMerchant?.offersDelivery ??
      storeOffersDelivery
  );
  const effectiveDeliveryFeeFils = Math.max(
    0,
    Math.round(
      merchantDeliveryConfig?.deliveryFeeFils ??
        firstMerchant?.deliveryFeeFils ??
        0
    )
  );
  const effectiveMinDeliveryOrderFils = Math.max(
    0,
    Math.round(
      merchantDeliveryConfig?.minDeliveryOrderFils ??
        firstMerchant?.minDeliveryOrderFils ??
        0
    )
  );
  const acceptsCardAtRestaurant =
    merchantDeliveryConfig?.acceptsCardAtRestaurant ??
    firstMerchant?.acceptsCardAtRestaurant ??
    true;

  const allItemsSupportDelivery =
    itemsToBuy.length > 0 && itemsToBuy.every(({ item }) => item.deliveryAvailable !== false);
  const canChooseDelivery = effectiveOffersDelivery && allItemsSupportDelivery;

  useEffect(() => {
    if (!isOpen) return;
    setPaymentError(null);
    setFulfillmentType('pickup');
    if (customerProfile?.name) setCustomerName(customerProfile.name);
    if (customerProfile?.phone) setCustomerPhone(customerProfile.phone);
    if (savedAddresses.length > 0 && !deliveryAddress) {
      const def = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];
      const formatted = [def?.buildingOrVilla, def?.street, def?.city, def?.details]
        .filter(Boolean)
        .join(', ');
      if (formatted) setDeliveryAddress(formatted);
    }
  }, [isOpen, customerProfile?.name, customerProfile?.phone, savedAddresses]);

  useEffect(() => {
    if (!canChooseDelivery && fulfillmentType === 'delivery') {
      setFulfillmentType('pickup');
    }
  }, [canChooseDelivery, fulfillmentType]);

  // Financial Calculations in integer fils (1 AED = 100 fils)
  const subtotalFils = itemsToBuy.reduce(
    (sum, ci) => sum + getCustomerItemPriceFils(aedToFils(ci.item.discountedPrice)) * ci.quantity,
    0
  );
  const subtotal = filsToAed(subtotalFils);

  const maxPossiblePoints = Math.min(customerPointsBalance, 5000, subtotalFils);
  const canRedeemPoints =
    customerPointsBalance >= MIN_REDEMPTION_POINTS && maxPossiblePoints >= MIN_REDEMPTION_POINTS;

  useEffect(() => {
    if (canRedeemPoints && pointsToRedeem < MIN_REDEMPTION_POINTS) {
      setPointsToRedeem(MIN_REDEMPTION_POINTS);
    } else if (!canRedeemPoints) {
      setPointsToRedeem(0);
      setApplyPoints(false);
    }
  }, [canRedeemPoints, pointsToRedeem]);

  if (!isOpen || itemsToBuy.length === 0) return null;

  const pointsDiscountFils =
    applyPoints && canRedeemPoints && pointsToRedeem >= MIN_REDEMPTION_POINTS
      ? Math.round(pointsToRedeem)
      : 0;
  const pointsDiscountAed = filsToAed(pointsDiscountFils);
  const deliveryFeeFils =
    canChooseDelivery && fulfillmentType === 'delivery' ? effectiveDeliveryFeeFils : 0;
  const deliveryFeeAed = filsToAed(deliveryFeeFils);
  const meetsMinDeliveryOrder =
    fulfillmentType !== 'delivery' || subtotalFils >= effectiveMinDeliveryOrderFils;
  const grandTotalFils = Math.max(0, subtotalFils + deliveryFeeFils - pointsDiscountFils);
  const grandTotal = filsToAed(grandTotalFils);

  const playSuccessChime = () => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.12);

        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.5);
      }
    } catch {
      // Ignore AudioContext restriction
    }
  };

  const handleConfirmOrder = async () => {
    setPaymentError(null);

    if (!customerName.trim()) {
      setPaymentError(isArabic ? 'يرجى إدخال اسم المستلم' : 'Please enter customer name');
      return;
    }

    if (customerPhone.replace(/\D/g, '').length < 7) {
      setPaymentError(
        isArabic ? 'يرجى إدخال رقم هاتف إماراتي صحيح' : 'Please enter a valid phone number'
      );
      return;
    }

    if (fulfillmentType === 'delivery') {
      if (!canChooseDelivery) {
        setPaymentError(
          isArabic
            ? 'التوصيل غير متاح لجميع أصناف السلة حالياً. يرجى اختيار الاستلام من المطعم.'
            : 'Delivery is not available for all items in your cart. Please select Pickup.'
        );
        return;
      }
      if (!meetsMinDeliveryOrder) {
        setPaymentError(
          isArabic
            ? `الحد الأدنى لطلب التوصيل من هذا المطعم هو ${filsToAed(effectiveMinDeliveryOrderFils).toFixed(2)} د.إ`
            : `Minimum order for restaurant delivery is ${filsToAed(effectiveMinDeliveryOrderFils).toFixed(2)} AED`
        );
        return;
      }
      if (deliveryAddress.trim().length < 5) {
        setPaymentError(
          isArabic
            ? 'يرجى إدخال عنوان التوصيل بالكامل (المنطقة، الشارع، رقم الفيلا أو البناية).'
            : 'Please enter your full delivery address (area, street, building/villa).'
        );
        return;
      }
    }

    setIsProcessing(true);
    try {
      const result = await onPaymentSuccess({
        fulfillmentType: canChooseDelivery ? fulfillmentType : 'pickup',
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryAddress:
          canChooseDelivery && fulfillmentType === 'delivery'
            ? deliveryAddress.trim()
            : undefined,
        paymentMethod: 'pickup_cash',
        pointsRedeemed: applyPoints ? pointsToRedeem : 0,
        pointsDiscountAed: applyPoints ? pointsDiscountAed : 0,
        paymentStatus: 'pending_cash',
        paymentGateway:
          canChooseDelivery && fulfillmentType === 'delivery'
            ? 'Pay on Delivery (Restaurant)'
            : 'Pay at Restaurant',
      });
      if (result && result.success === false) {
        setPaymentError(
          result.error ||
            (isArabic
              ? 'تعذر إتمام الطلب، يرجى التحقق من الكمية المتوفرة والمحاولة مجدداً.'
              : 'Could not complete order. Please check available stock and try again.')
        );
        return;
      }
      playSuccessChime();
    } catch (err: unknown) {
      setPaymentError(
        err instanceof Error
          ? err.message
          : isArabic
            ? 'حدث خطأ أثناء تأكيد الطلب، يرجى المحاولة مجدداً.'
            : 'An error occurred while confirming your order.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl bg-[#FFFDF9] rounded-2xl shadow-2xl border border-[#EAE4DC] overflow-hidden max-h-[92vh] flex flex-col animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Modal Header with >=44x44px Close Button */}
        <div className="sticky top-0 z-10 p-4 sm:p-5 border-b border-[#EAE4DC] bg-[#FAF7F2] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#9E1B28] to-[#DC2626] text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-headline font-bold text-base text-[#1C1917] truncate">
                {isArabic ? 'تأكيد الطلب وإصدار الفاتورة' : 'Confirm Order & Issue Invoice'}
              </h3>
              <p className="text-xs text-[#78716C] truncate">
                {itemsToBuy.length}{' '}
                {fulfillmentType === 'delivery'
                  ? isArabic
                    ? 'أصناف مختارة • التوصيل والدفع عند الاستلام'
                    : 'selected items • pay on delivery'
                  : isArabic
                    ? 'أصناف مختارة • الدفع المباشر عند المطعم'
                    : 'selected items • pay directly at restaurant'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full border border-[#EAE4DC] flex items-center justify-center text-[#78716C] hover:text-[#1C1917] bg-[#FFFDF9] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body Scroll Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Inline Error Alert */}
          {paymentError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-300 text-red-900 font-bold flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span>{paymentError}</span>
            </div>
          )}

          {/* Order Summary */}
          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#EAE4DC] space-y-2">
            <span className="text-[11px] font-bold text-[#78716C] uppercase tracking-wider block">
              {isArabic ? 'ملخص الأصناف المطلوبة:' : 'Order Summary:'}
            </span>
            <div className="space-y-1.5">
              {itemsToBuy.map(({ item, quantity }) => (
                <div key={item.id} className="flex items-center justify-between font-medium">
                  <div className="flex items-center gap-2 truncate">
                    <span className="w-5 h-5 rounded bg-white border border-amber-200 text-center font-metric font-bold text-[11px] leading-5 text-orange-600">
                      {quantity}x
                    </span>
                    <span className="text-[#1C1917] truncate">
                      {isArabic ? item.title.ar : item.title.en}
                    </span>
                  </div>
                  <span className="font-metric font-bold text-[#0F172A] shrink-0">
                    {(item.discountedPrice * quantity).toFixed(2)} {t.currency}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Collection / Optional Restaurant-Own Delivery Selector */}
          <div className="space-y-2.5">
            <label className="block font-bold text-[#0F172A] text-xs">
              {canChooseDelivery
                ? isArabic
                  ? 'طريقة الاستلام:'
                  : 'Fulfillment Method:'
                : isArabic
                  ? 'طريقة الاستلام (استلام مباشر من المطعم):'
                  : 'Collection Method (Direct Restaurant Pickup):'}
            </label>

            {canChooseDelivery ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFulfillmentType('pickup')}
                  className={`min-h-[64px] p-3 rounded-xl border text-start transition-all cursor-pointer flex items-start gap-2.5 ${
                    fulfillmentType === 'pickup'
                      ? 'border-[#059669] bg-emerald-50/80 ring-2 ring-emerald-500/15'
                      : 'border-[#EAE4DC] bg-white hover:bg-[#FAF7F2]'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-[#059669] flex items-center justify-center shrink-0">
                    <Store className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-[#0F172A]">
                      {isArabic ? 'استلام من المطعم' : 'Pickup'}
                    </p>
                    <p className="text-[10px] text-[#059669] font-semibold">
                      {isArabic ? 'مجاني' : 'Free'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFulfillmentType('delivery')}
                  className={`min-h-[64px] p-3 rounded-xl border text-start transition-all cursor-pointer flex items-start gap-2.5 ${
                    fulfillmentType === 'delivery'
                      ? 'border-[#9E1B28] bg-red-50/70 ring-2 ring-[#9E1B28]/15'
                      : 'border-[#EAE4DC] bg-white hover:bg-[#FAF7F2]'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-red-100 text-[#9E1B28] flex items-center justify-center shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-[#0F172A]">
                      {isArabic ? 'توصيل المطعم' : 'Delivery'}
                    </p>
                    <p className="text-[10px] text-[#78716C] font-metric font-semibold">
                      {effectiveDeliveryFeeFils > 0
                        ? `${filsToAed(effectiveDeliveryFeeFils).toFixed(2)} ${t.currency}`
                        : isArabic
                          ? 'توصيل مجاني'
                          : 'Free delivery'}
                    </p>
                  </div>
                </button>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl border border-[#059669] bg-emerald-50/70 text-emerald-950 ring-2 ring-emerald-500/15 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-[#059669] flex items-center justify-center shrink-0 mt-0.5">
                  <Store className="w-5 h-5" />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-xs text-[#0F172A]">
                      {isArabic ? 'استلام شخصي مباشر من المطعم' : 'Direct Pickup at Restaurant'}
                    </p>
                    <span className="font-metric font-bold text-[10px] text-[#059669] bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                      {isArabic ? 'بدون رسوم إضافية' : 'Zero Extra Fees'}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900 leading-relaxed">
                    {isArabic
                      ? 'أكّد طلبك الآن لتصدر لك فاتورة الشراء برمز الاستلام (6 أرقام)، ثم توجّه للمطعم وأبرز الفاتورة وادفع المبلغ مباشرة عند الاستلام.'
                      : 'Confirm your order to get your invoice & 6-digit pickup code immediately, then show the invoice at the restaurant and pay directly when you collect.'}
                  </p>
                </div>
              </div>
            )}

            {/* Delivery Address Input + Notice (ONLY when restaurant offers delivery AND customer picks Delivery) */}
            {canChooseDelivery && fulfillmentType === 'delivery' && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-300 space-y-2.5 animate-in fade-in">
                <div className="flex items-start gap-2 text-[11px] text-amber-950 font-bold">
                  <Truck className="w-4 h-4 text-[#9E1B28] shrink-0 mt-0.5" />
                  <span>
                    {isArabic
                      ? 'التوصيل يتم بواسطة المطعم مباشرة.'
                      : 'Delivery is provided by the restaurant.'}
                  </span>
                </div>

                {effectiveMinDeliveryOrderFils > 0 && !meetsMinDeliveryOrder && (
                  <p className="text-[11px] text-red-700 font-bold bg-red-50 border border-red-200 rounded-lg p-2">
                    {isArabic
                      ? `الحد الأدنى للتوصيل هو ${filsToAed(effectiveMinDeliveryOrderFils).toFixed(2)} د.إ (قيمة السلة الحالية ${subtotal.toFixed(2)} د.إ).`
                      : `Minimum order for delivery is ${filsToAed(effectiveMinDeliveryOrderFils).toFixed(2)} AED (current items ${subtotal.toFixed(2)} AED).`}
                  </p>
                )}

                {savedAddresses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedAddresses.map((addr) => {
                      const formatted = [addr.buildingOrVilla, addr.street, addr.city, addr.details]
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => setDeliveryAddress(formatted)}
                          className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            deliveryAddress === formatted
                              ? 'bg-[#9E1B28] text-white border-[#9E1B28]'
                              : 'bg-white text-stone-700 border-amber-200 hover:bg-amber-100/60'
                          }`}
                        >
                          {addr.label}: {addr.city || formatted.slice(0, 22)}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-[#0F172A] mb-1">
                    {isArabic ? 'عنوان التوصيل بالتفصيل *' : 'Delivery Address *'}
                  </label>
                  <div className="relative">
                    <textarea
                      rows={2}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={
                        isArabic
                          ? 'المنطقة، الشارع، رقم الفيلا أو البناية ورقم الشقة...'
                          : 'Area, street, villa or building number & flat...'
                      }
                      className="w-full ps-8 pe-3 py-2 bg-white border border-amber-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#9E1B28]"
                    />
                    <MapPin className="w-3.5 h-3.5 text-[#9E1B28] absolute start-2.5 top-2.5" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Flaster Loyalty Points Redemption (100% Platform Funded) */}
          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-300/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-200 text-amber-900 flex items-center justify-center font-bold">
                  <Coins className="w-4 h-4 text-amber-700" />
                </div>
                <div>
                  <h4 className="font-bold text-xs text-[#1C1917]">
                    {isArabic ? 'استبدال نقاط مكافآت فلاستر' : 'Redeem Flaster Reward Points'}
                  </h4>
                  <p className="text-[10px] text-amber-900">
                    {isArabic
                      ? `رصيدك: ${customerPointsBalance} نقطة (≈ ${(customerPointsBalance / 100).toFixed(2)} درهم)`
                      : `Your balance: ${customerPointsBalance} pts (≈ ${(customerPointsBalance / 100).toFixed(2)} AED)`}
                  </p>
                </div>
              </div>

              {canRedeemPoints ? (
                <button
                  type="button"
                  onClick={() => setApplyPoints(!applyPoints)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    applyPoints
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-[#FFFDF9] border border-amber-300 text-amber-950 hover:bg-amber-100'
                  }`}
                >
                  {applyPoints
                    ? isArabic
                      ? 'مُفعّل ✓'
                      : 'Applied ✓'
                    : isArabic
                      ? 'تطبيق الخصم'
                      : 'Apply'}
                </button>
              ) : (
                <span className="text-[10px] font-semibold text-stone-500 bg-stone-200 px-2 py-0.5 rounded-full">
                  {isArabic
                    ? `الحد الأدنى ${MIN_REDEMPTION_POINTS} نقطة`
                    : `Min ${MIN_REDEMPTION_POINTS} pts`}
                </span>
              )}
            </div>

            {applyPoints && canRedeemPoints && (
              <div className="pt-2 border-t border-amber-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-700 font-medium">
                    {isArabic ? 'النقاط المراد استبدالها:' : 'Points to redeem:'}
                  </span>
                  <span className="font-metric font-extrabold text-orange-600">
                    {pointsToRedeem} {isArabic ? 'نقطة' : 'pts'} = -{pointsDiscountAed} {t.currency}
                  </span>
                </div>

                <input
                  type="range"
                  min={MIN_REDEMPTION_POINTS}
                  max={Math.max(MIN_REDEMPTION_POINTS, maxPossiblePoints)}
                  step={50}
                  value={pointsToRedeem}
                  onChange={(e) => setPointsToRedeem(Number(e.target.value))}
                  className="w-full accent-amber-600 cursor-pointer"
                />

                <div className="flex items-center justify-between text-[10px] text-slate-500 font-metric">
                  <span>
                    {MIN_REDEMPTION_POINTS}{' '}
                    {isArabic
                      ? `نقطة (${(MIN_REDEMPTION_POINTS / 100).toFixed(0)} دراهم)`
                      : `pts (${(MIN_REDEMPTION_POINTS / 100).toFixed(0)} AED)`}
                  </span>
                  <span>
                    {maxPossiblePoints} {isArabic ? 'نقطة (الحد الأقصى)' : 'pts (Max)'}
                  </span>
                </div>

                <div className="text-[10px] text-emerald-800 bg-emerald-100/80 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>
                    {isArabic
                      ? 'خصم ممول بالكامل 100% من فلاستر Flaster دون أي استقطاع من أرباح المتجر.'
                      : '100% Platform funded by Flaster. Zero deduction from store earnings.'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Customer Contact Form */}
          <div className="space-y-3 bg-white p-3.5 rounded-xl border border-slate-200">
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider block">
              {isArabic ? 'بيانات المستلم:' : 'Customer Contact Details:'}
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                  {isArabic ? 'اسم المستلم' : 'Full Name'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full h-10 ps-8 pe-3 bg-white border border-[#CBD5E1] rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#DC2626]"
                  />
                  <User className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-3.5" />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                  {t.customerPhoneLabel}
                </label>
                <div className="relative">
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full h-10 ps-8 pe-3 bg-white border border-[#CBD5E1] rounded-lg text-xs font-metric text-[#0F172A] focus:outline-none focus:border-[#DC2626]"
                  />
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-3.5" />
                </div>
              </div>
            </div>
          </div>

          {/* Payment Method: Strictly Pay at Restaurant / On Delivery */}
          <div className="space-y-2">
            <label className="block font-bold text-[#0F172A] text-xs">
              {isArabic ? 'طريقة الدفع:' : 'Payment Method:'}
            </label>

            <div className="p-3.5 rounded-xl border border-emerald-600 bg-emerald-50/60 text-[#0F172A] ring-2 ring-emerald-500/10 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-[#059669] flex items-center justify-center font-bold text-base shrink-0">
                  💵
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-xs">
                    {fulfillmentType === 'delivery'
                      ? isArabic
                        ? acceptsCardAtRestaurant
                          ? 'الدفع عند التوصيل (كاش أو جهاز البطاقة مع السائق)'
                          : 'الدفع نقداً عند التوصيل (كاش)'
                        : acceptsCardAtRestaurant
                          ? 'Pay on Delivery (Cash or Restaurant Card Machine)'
                          : 'Cash on Delivery'
                      : isArabic
                        ? acceptsCardAtRestaurant
                          ? 'الدفع المباشر عند المطعم (كاش أو جهاز البطاقة في المطعم)'
                          : 'الدفع نقداً عند المطعم (كاش)'
                        : acceptsCardAtRestaurant
                          ? 'Pay Directly at Restaurant (Cash or Restaurant Card POS)'
                          : 'Pay Cash at Restaurant'}
                  </p>
                  <p className="text-[11px] text-[#475569] leading-snug">
                    {fulfillmentType === 'delivery'
                      ? isArabic
                        ? 'لا يوجد دفع داخل التطبيق — ادفع مباشرة لمندوب المطعم عند استلام الطلب.'
                        : 'No in-app payment — pay directly to the restaurant driver when your order arrives.'
                      : isArabic
                        ? 'لا يوجد دفع داخل التطبيق — ستصدر لك فاتورة الشراء الآن، وأبرزها للمطعم وادفع عند الاستلام.'
                        : 'No in-app payment — your order invoice is issued now; show it at the restaurant and pay when collecting.'}
                  </p>
                </div>
              </div>

              <div className="w-4 h-4 rounded-full border border-emerald-600 bg-emerald-600 flex items-center justify-center shrink-0">
                <div className="w-2 h-2 rounded-full bg-white" />
              </div>
            </div>
          </div>

          {/* 6-Digit Pickup Code Callout */}
          <div className="p-3.5 bg-amber-50/80 rounded-xl border border-amber-200 text-amber-900 text-[11px] space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span>
                {isArabic
                  ? 'مهم جداً: فاتورة الطلب برمز الاستلام (6 أرقام)'
                  : 'Important: Your Order Invoice & 6-Digit Pickup Code'}
              </span>
            </div>
            <p className="text-[#78350F] leading-relaxed">
              {isArabic
                ? 'فور الضغط على تأكيد الطلب، ستظهر لك فاتورة الشراء كاملة برمز الاستلام المكوّن من 6 أرقام ووقت الطلب ورقم المطعم — احتفظ بها وأبرزها لصاحب المطعم لاستلام طلبك.'
                : 'Right after confirming, your complete invoice with your 6-digit pickup code, order time, and restaurant phone will appear — show it at the restaurant to collect your order.'}
            </p>
          </div>
        </div>

        {/* Modal Sticky Footer with Breakdown & Confirm Action + Safe Area Padding */}
        <div className="p-4 sm:p-5 pwa-safe-bottom border-t border-[#EAE4DC] bg-[#FAF7F2] space-y-3">
          <div className="space-y-1 font-metric text-xs">
            <div className="flex items-center justify-between text-[#78716C]">
              <span>{isArabic ? 'قيمة الأصناف' : 'Items Subtotal'}</span>
              <span className="tabular-nums">
                {subtotal.toFixed(2)} {t.currency}
              </span>
            </div>
            {canChooseDelivery && fulfillmentType === 'delivery' && (
              <div className="flex items-center justify-between text-[#78716C]">
                <span>{isArabic ? 'رسوم توصيل المطعم' : 'Restaurant Delivery Fee'}</span>
                <span className="tabular-nums">
                  {deliveryFeeFils > 0
                    ? `${deliveryFeeAed.toFixed(2)} ${t.currency}`
                    : isArabic
                      ? 'مجاني'
                      : 'Free'}
                </span>
              </div>
            )}
            {applyPoints && pointsDiscountAed > 0 && (
              <div className="flex items-center justify-between text-emerald-600 font-bold">
                <span className="flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5 text-amber-500" />
                  <span>
                    {isArabic
                      ? 'خصم نقاط مكافآت فلاستر (مدعوم 100%)'
                      : 'Flaster Rewards Discount (100% Funded)'}
                  </span>
                </span>
                <span className="font-metric">
                  -{pointsDiscountAed.toFixed(2)} {t.currency}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-base font-extrabold text-[#1C1917] pt-1.5 border-t border-[#EAE4DC]">
              <span>
                {fulfillmentType === 'delivery'
                  ? isArabic
                    ? 'الإجمالي المطلوب عند التوصيل'
                    : 'Total Payable on Delivery'
                  : isArabic
                    ? 'الإجمالي المطلوب عند المطعم'
                    : 'Total Payable at Restaurant'}
              </span>
              <span className="text-xl text-[#9E1B28] font-headline">
                {grandTotal.toFixed(2)} {t.currency}
              </span>
            </div>
          </div>

          {paymentError && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs font-bold flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span>{paymentError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleConfirmOrder}
            disabled={isProcessing}
            className="w-full min-h-[48px] h-12 rounded-xl bg-[#9E1B28] hover:bg-[#7F141F] text-white font-headline font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#9E1B28]/25 active:scale-98 transition-all disabled:opacity-50 cursor-pointer"
          >
            {isProcessing ? (
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>
                  {isArabic ? 'جاري إصدار فاتورة الطلب...' : 'Issuing Order Invoice...'}
                </span>
              </div>
            ) : (
              <>
                <Receipt className="w-4 h-4" />
                <span>
                  {isArabic
                    ? `تأكيد الطلب وإصدار الفاتورة (${grandTotal.toFixed(2)} ${t.currency})`
                    : `Confirm Order & Issue Invoice (${grandTotal.toFixed(2)} ${t.currency})`}
                </span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
