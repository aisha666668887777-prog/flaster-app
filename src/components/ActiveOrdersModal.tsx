import React, { useState } from 'react';
import {
  X,
  QrCode,
  Clock,
  CheckCircle2,
  Leaf,
  MapPin,
  Share2,
  Receipt,
  RotateCcw,
  Package,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import { Order, Language } from '../types';
import { translations } from '../translations';
import { REFUND_POLICY_TEXT } from '../config/platformConfig';

interface ActiveOrdersModalProps {
  isOpen: boolean;
  orders: Order[];
  lang: Language;
  onClose: () => void;
  onViewReceipt?: (order: Order) => void;
  onRequestRefund?: (order: Order) => void;
}

export const ActiveOrdersModal: React.FC<ActiveOrdersModalProps> = ({
  isOpen,
  orders,
  lang,
  onClose,
  onViewReceipt,
  onRequestRefund,
}) => {
  const [filterTab, setFilterTab] = useState<'active' | 'completed' | 'all'>('active');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [sharedToast, setSharedToast] = useState(false);

  if (!isOpen) return null;

  const t = translations[lang];
  const isArabic = lang === 'ar';

  const isOrderCompleted = (order: Order): boolean =>
    order.status === 'collected' ||
    order.workflowStatus === 'completed' ||
    order.workflowStatus === 'collected';

  const isOrderCancelled = (order: Order): boolean =>
    order.status === 'cancelled' ||
    order.workflowStatus === 'cancelled' ||
    order.refundStatus === 'refunded';

  const filteredOrders = orders.filter((order) => {
    if (filterTab === 'active') {
      return !isOrderCompleted(order) && !isOrderCancelled(order);
    }
    if (filterTab === 'completed') {
      return isOrderCompleted(order);
    }
    return true;
  });

  const activeOrder =
    filteredOrders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || orders[0];

  const handleShare = () => {
    setSharedToast(true);
    setTimeout(() => setSharedToast(false), 2500);
  };

  // 5 live stages: Placed (0) -> Accepted (1) -> Preparing (2) -> Ready / Out for delivery (3) -> Completed (4)
  const getOrderStageIndex = (order: Order): number => {
    if (isOrderCompleted(order)) return 4;
    const wf = (order.workflowStatus || 'placed').toLowerCase();
    if (wf === 'out_for_delivery' || wf === 'ready' || wf === 'picked_up' || wf === 'delivered') return 3;
    if (wf === 'preparing') return 2;
    if (wf === 'accepted') return 1;
    return 0;
  };

  const getStatusLabel = (order: Order): string => {
    if (isOrderCancelled(order)) return isArabic ? 'ملغي' : 'Cancelled';
    if (isOrderCompleted(order)) return isArabic ? 'مكتمل ✓' : 'Completed ✓';
    const wf = (order.workflowStatus || 'placed').toLowerCase();
    if (wf === 'out_for_delivery') return isArabic ? 'في الطريق للتوصيل 🚗' : 'Out for delivery 🚗';
    if (wf === 'ready' || wf === 'picked_up') {
      return order.fulfillmentType === 'delivery'
        ? isArabic
          ? 'جاهز للتوصيل 📦'
          : 'Ready for delivery 📦'
        : isArabic
          ? 'جاهز للاستلام 📦'
          : 'Ready for pickup 📦';
    }
    if (wf === 'preparing') return isArabic ? 'قيد التحضير 👨‍🍳' : 'Preparing 👨‍🍳';
    if (wf === 'accepted') return isArabic ? 'تم القبول ✓' : 'Accepted ✓';
    return isArabic ? 'تم إرسال الطلب' : 'Placed';
  };

  const isOrderCancelAllowed = (order: Order): boolean => {
    if (isOrderCancelled(order) || isOrderCompleted(order)) return false;
    const wf = order.workflowStatus || 'placed';
    return wf === 'placed' || wf === 'new';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl bg-white rounded-t-3xl sm:rounded-2xl shadow-elevation-4 overflow-hidden border border-[#EAE4DC] animate-in zoom-in-95 duration-200 flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 p-4 sm:p-5 border-b border-[#EAE4DC] flex items-center justify-between gap-2 bg-[#FAF8F5]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-[#D97706] shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-headline font-bold text-base sm:text-lg text-[#0F172A] truncate">
                {isArabic ? 'طلباتي وتتبع الحالة' : 'My Orders & Live Tracking'}
              </h3>
              <p className="text-xs text-[#64748B] truncate">
                {orders.length}{' '}
                {isArabic ? 'طلبات مسجلة في حسابك' : 'orders registered in your account'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isArabic ? 'إغلاق' : 'Close'}
            className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 border border-[#CBD5E1] text-[#0F172A] flex items-center justify-center transition-all cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sticky Filter Tabs (>=44px tap targets) */}
        <div className="shrink-0 flex items-center gap-1.5 px-3 sm:px-6 border-b border-[#EAE4DC] bg-[#FAF8F5]/70 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setFilterTab('active');
              setSelectedOrderId(null);
            }}
            className={`min-h-[44px] px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              filterTab === 'active'
                ? 'border-[#DC2626] text-[#DC2626]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{isArabic ? 'النشطة' : 'Active'}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-[#DC2626] text-[10px] font-bold leading-none">
              {orders.filter((o) => !isOrderCompleted(o) && !isOrderCancelled(o)).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilterTab('completed');
              setSelectedOrderId(null);
            }}
            className={`min-h-[44px] px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              filterTab === 'completed'
                ? 'border-[#059669] text-[#059669]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isArabic ? 'المكتملة' : 'Completed'}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-[#059669] text-[10px] font-bold leading-none">
              {orders.filter((o) => isOrderCompleted(o)).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilterTab('all');
              setSelectedOrderId(null);
            }}
            className={`min-h-[44px] px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              filterTab === 'all'
                ? 'border-slate-800 text-slate-900'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>
              {isArabic ? 'الكل' : 'All'} ({orders.length})
            </span>
          </button>
        </div>

        {/* Content Area */}
        {orders.length === 0 ? (
          <div className="p-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-slate-100 mx-auto flex items-center justify-center text-slate-400">
              <QrCode className="w-8 h-8" />
            </div>
            <div>
              <h4 className="font-headline font-bold text-base text-[#0F172A]">
                {t.noActiveOrders}
              </h4>
              <p className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto">
                {isArabic
                  ? 'لم تقم بطلب أي وجبات بعد. تصفح عروض اليوم وابدأ التوفير!'
                  : 'You have not placed any orders yet. Browse today\'s fresh offers!'}
              </p>
            </div>
            <button
              onClick={onClose}
              className="px-6 py-2.5 rounded-full bg-[#DC2626] text-white text-xs font-bold shadow-md hover:bg-[#B91C1C] transition-all cursor-pointer"
            >
              {isArabic ? 'تصفح وجبات وعروض اليوم' : 'Browse Today\'s Offers'}
            </button>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-[#64748B]">
              {isArabic ? 'لا توجد طلبات في هذا القسم حالياً' : 'No orders in this category'}
            </p>
            <button
              onClick={() => setFilterTab('all')}
              className="px-4 py-2 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              {isArabic ? 'عرض كافة الطلبات' : 'Show all orders'}
            </button>
          </div>
        ) : (
          /* Single Continuous Vertical Scroll Container (Zero nested inner scrollbars!) */
          <div className="flex-1 overflow-y-auto pwa-safe-bottom grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x rtl:md:divide-x-reverse divide-[#EAE4DC]">
            {/* Orders Selector List */}
            <div className="md:col-span-5 p-4 space-y-2 bg-[#FAF8F5]/40">
              <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider px-1 block">
                {isArabic ? 'اختر الطلب لعرض التفاصيل' : 'Select Order Details'}
              </span>
              {filteredOrders.map((order) => {
                const isSelected = order.id === activeOrder?.id;
                const completed = isOrderCompleted(order);
                const cancelled = isOrderCancelled(order);
                const pickupDigits = order.pickupCode || order.code;

                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full min-h-[56px] text-start p-3 rounded-xl border transition-all text-xs flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-white border-[#DC2626] shadow-elevation-1 ring-1 ring-red-400/20'
                        : 'bg-white/80 border-[#EAE4DC] hover:bg-white'
                    }`}
                  >
                    <div className="space-y-1 truncate pe-2">
                      <div className="flex items-center gap-1.5 font-bold text-[#0F172A] truncate">
                        <span>{isArabic ? order.item.title.ar : order.item.title.en}</span>
                      </div>
                      <div className="text-[11px] text-[#64748B] flex items-center gap-2">
                        <span className="font-metric font-semibold text-[#DC2626]">
                          #{pickupDigits}
                        </span>
                        <span>•</span>
                        <span>
                          {order.totalAed.toFixed(2)} {t.currency}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        cancelled
                          ? 'bg-rose-100 text-rose-800'
                          : completed
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {getStatusLabel(order)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Selected Order Pass Detail */}
            {activeOrder && (
              <div className="md:col-span-7 p-4 sm:p-6 space-y-5">
                {/* Status Alert Banner */}
                {isOrderCancelled(activeOrder) ? (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-3 text-xs">
                    <RotateCcw className="w-5 h-5 text-rose-600 shrink-0" />
                    <div>
                      <p className="font-bold">
                        {isArabic ? 'تم إلغاء هذا الطلب' : 'This order was cancelled'}
                      </p>
                      <p className="text-[11px] text-rose-700">
                        {isArabic
                          ? `السبب: ${activeOrder.refundReason || 'بناءً على طلب العميل'}`
                          : `Reason: ${activeOrder.refundReason || 'Customer requested cancellation'}`}
                      </p>
                    </div>
                  </div>
                ) : isOrderCompleted(activeOrder) ? (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-3 text-xs">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div>
                      <p className="font-bold">{t.orderCollected}</p>
                      <p className="text-[11px] text-emerald-700">
                        {t.co2Celebration.replace('{co2}', activeOrder.co2SavedKg.toString())}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between text-xs font-medium">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-600 animate-pulse" />
                      <span>
                        {t.pickupWindow}:{' '}
                        <strong>
                          {activeOrder.pickupStart} - {activeOrder.pickupEnd}
                        </strong>
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-bold uppercase">
                      {isArabic ? 'الدفع عند المطعم' : 'Pay at Restaurant'}
                    </span>
                  </div>
                )}

                {/* 5-Step Live Order Tracking Stepper: Placed -> Accepted -> Preparing -> Ready/Out for Delivery -> Completed */}
                <div className="bg-[#FAF8F5] border border-[#EAE4DC] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-[#0F172A]">
                      {isArabic ? 'تتبع حالة الطلب المباشر:' : 'Live Order Tracking:'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                      {getStatusLabel(activeOrder)}
                    </span>
                  </div>

                  {!isOrderCancelled(activeOrder) && (() => {
                    const stageIdx = getOrderStageIndex(activeOrder);
                    const isDelivery = activeOrder.fulfillmentType === 'delivery';
                    const steps = [
                      { label: isArabic ? 'تم الطلب' : 'Placed' },
                      { label: isArabic ? 'مقبول' : 'Accepted' },
                      { label: isArabic ? 'تحضير' : 'Preparing' },
                      {
                        label: isDelivery
                          ? isArabic
                            ? 'في الطريق'
                            : 'Out for delivery'
                          : isArabic
                            ? 'جاهز'
                            : 'Ready',
                      },
                      { label: isArabic ? 'مكتمل' : 'Completed' },
                    ];
                    return (
                      <div className="grid grid-cols-5 gap-1 text-center pt-1">
                        {steps.map((st, idx) => (
                          <div key={idx} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                idx <= stageIdx ? 'bg-emerald-500' : 'bg-slate-200'
                              }`}
                            />
                            <span
                              className={`text-[9px] sm:text-[10px] font-semibold block leading-tight ${
                                idx === stageIdx ? 'text-emerald-800 font-extrabold' : 'text-slate-500'
                              }`}
                            >
                              {st.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Delivery Notice & Address when fulfillmentType === 'delivery' */}
                {activeOrder.fulfillmentType === 'delivery' && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <Truck className="w-4 h-4 text-[#9E1B28]" />
                      <span>
                        {isArabic
                          ? 'التوصيل يتم بواسطة المطعم مباشرة.'
                          : 'Delivery is provided by the restaurant.'}
                      </span>
                    </div>
                    {activeOrder.deliveryAddress && (
                      <p className="text-[11px] text-amber-900">
                        {isArabic ? 'العنوان: ' : 'Address: '}
                        {activeOrder.deliveryAddress}
                      </p>
                    )}
                  </div>
                )}

                {/* Unified 6-Digit Pickup Code Box */}
                <div className="border-2 border-dashed border-[#CBD5E1] rounded-2xl p-5 bg-[#FAF8F5]/80 text-center space-y-4 relative overflow-hidden">
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-widest block">
                      {isArabic ? 'رمز الاستلام (6 أرقام)' : '6-Digit Pickup Code'}
                    </span>
                    <div className="font-metric font-black text-3xl tracking-widest text-[#DC2626] bg-red-50 py-2 px-5 rounded-xl inline-block border border-red-200">
                      #{activeOrder.pickupCode || activeOrder.code}
                    </div>
                    <p className="text-[11px] text-[#64748B] max-w-xs mx-auto leading-snug">
                      {isArabic
                        ? 'أبرز هذا الرمز للمطعم عند الحضور للاستلام والدفع المباشر، وسيقوم المطعم بتأكيد إكمال الطلب.'
                        : 'Show this 6-digit code at the restaurant counter when paying and collecting. The restaurant will mark your order as completed.'}
                    </p>
                  </div>

                  {/* QR Code Visual */}
                  <div className="w-36 h-36 mx-auto p-3 bg-white rounded-xl border border-[#E2E8F0] shadow-sm flex flex-col items-center justify-center">
                    <svg viewBox="0 0 100 100" className="w-full h-full text-[#0F172A]" fill="currentColor">
                      <rect x="5" y="5" width="28" height="28" rx="4" />
                      <rect x="9" y="9" width="20" height="20" fill="white" rx="2" />
                      <rect x="13" y="13" width="12" height="12" rx="2" />
                      <rect x="67" y="5" width="28" height="28" rx="4" />
                      <rect x="71" y="9" width="20" height="20" fill="white" rx="2" />
                      <rect x="75" y="13" width="12" height="12" rx="2" />
                      <rect x="5" y="67" width="28" height="28" rx="4" />
                      <rect x="9" y="71" width="20" height="20" fill="white" rx="2" />
                      <rect x="13" y="75" width="12" height="12" rx="2" />
                      <rect x="38" y="10" width="6" height="6" />
                      <rect x="48" y="10" width="6" height="6" />
                      <rect x="56" y="16" width="6" height="6" />
                      <rect x="38" y="24" width="6" height="6" />
                      <rect x="48" y="24" width="6" height="6" />
                      <rect x="10" y="38" width="6" height="6" />
                      <rect x="18" y="46" width="6" height="6" />
                      <rect x="28" y="38" width="6" height="6" />
                      <rect x="38" y="42" width="10" height="10" fill="#DC2626" rx="2" />
                      <rect x="54" y="38" width="6" height="6" />
                      <rect x="68" y="44" width="8" height="6" />
                      <rect x="82" y="38" width="8" height="8" />
                      <rect x="38" y="60" width="6" height="6" />
                      <rect x="48" y="66" width="6" height="6" />
                      <rect x="58" y="60" width="6" height="6" />
                      <rect x="70" y="70" width="8" height="8" />
                      <rect x="84" y="66" width="8" height="8" />
                      <rect x="80" y="82" width="10" height="10" />
                      <rect x="68" y="84" width="6" height="6" />
                      <rect x="44" y="80" width="8" height="8" />
                    </svg>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold">
                      <Leaf className="w-3.5 h-3.5" />
                      {activeOrder.co2SavedKg} kg CO2e
                    </span>
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-200 text-slate-800 text-xs font-metric font-semibold">
                      {activeOrder.quantity}x • {activeOrder.totalAed.toFixed(2)} {t.currency}
                    </span>
                  </div>
                </div>

                {/* Restaurant Pickup Details */}
                <div className="bg-[#FAF8F5] rounded-xl p-4 border border-[#EAE4DC] space-y-2 text-xs">
                  <div className="flex items-start justify-between">
                    <div>
                      <h5 className="font-bold text-[#0F172A] flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5 text-[#059669]" />
                        <span>
                          {isArabic
                            ? activeOrder.item.merchant.nameAr
                            : activeOrder.item.merchant.name}
                        </span>
                      </h5>
                      <p className="text-[#64748B] text-[11px] mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#DC2626]" />
                        <span>
                          {isArabic
                            ? activeOrder.item.merchant.addressAr
                            : activeOrder.item.merchant.address}
                        </span>
                      </p>
                    </div>
                    <span className="font-metric text-xs font-bold text-[#64748B]">
                      {activeOrder.item.merchant.distanceKm} km
                    </span>
                  </div>
                </div>

                {/* Cancellation Policy Callout */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <p>{isArabic ? REFUND_POLICY_TEXT.ar : REFUND_POLICY_TEXT.en}</p>
                </div>

                {/* Action Buttons Row (Customers can view receipt or cancel while 'placed'; only the restaurant completes the order) */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onViewReceipt && onViewReceipt(activeOrder)}
                      className="min-h-[44px] py-2.5 px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5 text-amber-700" />
                      <span>{isArabic ? 'الإيصال الرقمي' : 'Digital Receipt'}</span>
                    </button>

                    {isOrderCancelAllowed(activeOrder) ? (
                      <button
                        type="button"
                        onClick={() => onRequestRefund && onRequestRefund(activeOrder)}
                        className="min-h-[44px] py-2.5 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                        <span>{isArabic ? 'إلغاء الطلب' : 'Cancel Order'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleShare}
                        className="min-h-[44px] py-2.5 px-3 rounded-xl border border-[#CBD5E1] hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#DC2626]" />
                        <span>{t.shareImpact}</span>
                      </button>
                    )}
                  </div>

                  {sharedToast && (
                    <div className="p-2 text-center text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg animate-in fade-in">
                      {isArabic
                        ? '✓ تم تجهيز بطاقة وإيصال الطلب بنجاح!'
                        : '✓ Order pass & receipt ready!'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
