import React, { useState } from 'react';
import {
  ReceiptText,
  X,
  Printer,
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  Coins,
  Lock,
  QrCode,
} from 'lucide-react';
import { Order, Language } from '../types';
import { translations } from '../translations';
import {
  CUSTOMER_SERVICE_FEE_FILS,
  aedToFils,
  formatFilsToAedString,
  PlatformSettings,
} from '../config/platformConfig';

interface DigitalReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
  lang: Language;
  businessName?: string;
  platformSettings?: PlatformSettings;
  onRequestRefund?: (orderId: string, reason: string) => Promise<{ success: boolean; message?: string } | void>;
}

export const DigitalReceiptModal: React.FC<DigitalReceiptModalProps> = ({
  isOpen,
  onClose,
  order,
  lang,
  businessName = 'Flaster',
  onRequestRefund,
}) => {
  const isArabic = lang === 'ar';
  const t = translations[lang];

  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReason, setRefundReason] = useState('إلغاء قبل بدء التحضير');
  const [refundStatusMsg, setRefundStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState(false);

  if (!isOpen || !order) return null;

  const isDeliveryOrder = order.fulfillmentType === 'delivery';
  const documentTitle = isArabic ? 'إيصال إلكتروني (Receipt)' : 'Receipt';

  const invoiceNumber =
    order.invoiceNumber ||
    order.receiptNumber ||
    `INV-${new Date(order.createdAt).getUTCFullYear()}-${order.id.slice(-5).toUpperCase()}`;

  // All monetary amounts computed in integer UAE Fils (1 AED = 100 Fils)
  const rawMerchantUnitFils =
    order.item.discountedPriceFils ?? aedToFils(order.item.discountedPrice);
  const rawSubtotalFils =
    order.subtotalFils ?? rawMerchantUnitFils * order.quantity;
  const serviceFeeFils =
    order.serviceFeeFils ?? CUSTOMER_SERVICE_FEE_FILS * Math.max(1, order.quantity);
  // Blended customer-facing subtotal & unit price (zero separate service fee line shown to customer)
  const customerSubtotalFils = rawSubtotalFils + serviceFeeFils;
  const unitPriceFils =
    order.quantity > 0 ? Math.round(customerSubtotalFils / order.quantity) : customerSubtotalFils;
  const deliveryFeeFils = isDeliveryOrder ? Math.max(0, order.deliveryFeeFils ?? 0) : 0;
  const pointsDiscountFils =
    order.pointsDiscountFils ?? aedToFils(order.pointsDiscountAed ?? 0);
  const totalFils =
    order.totalFils ??
    Math.max(0, customerSubtotalFils + deliveryFeeFils - pointsDiscountFils);

  const isCancelled = order.refundStatus === 'refunded' || order.status === 'cancelled';
  const currentWorkflow = (order.workflowStatus || 'placed').toLowerCase();

  // Cancellation allowed ONLY before merchant accepts the order ('placed' / 'new')
  const isCancelAllowed =
    !isCancelled &&
    order.status === 'active' &&
    (currentWorkflow === 'placed' || currentWorkflow === 'new');

  const handlePrint = () => {
    window.print();
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRequestRefund) return;

    setIsSubmittingRefund(true);
    setRefundStatusMsg(null);

    try {
      const result = await onRequestRefund(order.id, refundReason);
      if (result && result.success === false) {
        setRefundStatusMsg({
          type: 'error',
          text:
            result.message ||
            (isArabic
              ? 'لا يمكن إلغاء الطلب بعد قبول المتجر له.'
              : 'Cancellation blocked: Order has already been accepted by the restaurant.'),
        });
      } else {
        setRefundStatusMsg({
          type: 'success',
          text:
            (result && result.message) ||
            (isArabic
              ? '✓ تم إلغاء الطلب بنجاح وإرجاع أي نقاط مستخدمة إلى محفظتك.'
              : '✓ Order cancelled successfully. Any redeemed points have been returned to your wallet.'),
        });
        setTimeout(() => {
          setShowRefundForm(false);
        }, 2500);
      }
    } catch {
      setRefundStatusMsg({
        type: 'error',
        text: isArabic
          ? 'حدث خطأ أثناء معالجة طلب الإلغاء.'
          : 'Failed to process cancellation request.',
      });
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-white rounded-2xl shadow-elevation-4 border border-[#EAE4DC] overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200 print:m-0 print:p-0 print:border-none print:shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Receipt Top Header with >=44x44px buttons */}
        <div className="sticky top-0 z-10 bg-[#FAF8F5] p-4 sm:p-5 border-b border-[#EAE4DC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shadow-sm shrink-0">
              <ReceiptText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-headline font-bold text-sm text-[#0F172A] truncate">
                {documentTitle}
              </h3>
              <p className="text-[10px] text-[#64748B] font-metric truncate">
                {invoiceNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 print:hidden shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-slate-200 text-slate-600 hover:bg-white hover:text-[#0F172A] flex items-center justify-center cursor-pointer"
              title={isArabic ? 'طباعة' : 'Print'}
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isArabic ? 'إغلاق' : 'Close'}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
              title={isArabic ? 'إغلاق' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Receipt Content Scrollable Area */}
        <div className="p-5 sm:p-6 pwa-safe-bottom overflow-y-auto space-y-5 text-xs">
          {/* Brand, Sequential Receipt Number & Date */}
          <div className="text-center space-y-1 pb-4 border-b border-dashed border-slate-200">
            <span className="font-headline font-black text-xl text-[#0F172A] tracking-tight block">
              {businessName} • فلاستر
            </span>
            <span className="text-[10px] text-[#D97706] font-bold block uppercase tracking-wider">
              SMART SAVING. LESS WASTE. • توفير ذكي • هدر أقل
            </span>
            <span className="text-[11px] font-bold text-[#0F172A] block font-metric">
              {documentTitle} #{invoiceNumber}
            </span>
            <span className="text-[11px] text-slate-500 block">
              {new Date(order.createdAt).toLocaleString(isArabic ? 'ar-AE' : 'en-US', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
          </div>

          {/* 6-Digit Pickup Code, Exact Timestamp & Important Warning */}
          <div className="p-4 bg-amber-50/70 border border-amber-300 rounded-2xl text-center space-y-2">
            <span className="text-[10px] uppercase font-bold text-amber-900 tracking-wider block">
              {isArabic ? 'رمز الاستلام (6 أرقام):' : '6-Digit Pickup Code:'}
            </span>
            <span className="font-metric font-black text-3xl text-[#9E1B28] tracking-widest block">
              #{order.pickupCode || order.code}
            </span>
            <div className="text-[11px] text-slate-700 font-bold flex items-center justify-center gap-2 font-metric">
              <span>🕒 {isArabic ? 'وقت الطلب:' : 'Ordered at:'}</span>
              <span>
                {new Date(order.createdAt).toLocaleTimeString(isArabic ? 'ar-AE' : 'en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
            <p className="text-[10px] text-red-700 font-extrabold bg-red-50 p-2 rounded-lg border border-red-200 leading-snug">
              {isArabic
                ? '⚠️ أبرِز رمز الاستلام المكوّن من 6 أرقام وفاتورة الطلب للمطعم عند الاستلام والدفع المباشر.'
                : '⚠️ Show this 6-digit pickup code and receipt at the restaurant counter to pay and collect your order.'}
            </p>
          </div>

          {/* Cancelled Banner */}
          {isCancelled && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 font-bold flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-rose-600" />
              <span>
                {isArabic
                  ? 'تم إلغاء هذا الطلب وإرجاع أي نقاط مستخدمة إلى محفظتك'
                  : 'This order was cancelled (any redeemed points returned to your wallet)'}
              </span>
            </div>
          )}

          {/* Store / Merchant & Customer Details */}
          <div className="grid grid-cols-2 gap-3 p-3 bg-[#FAF8F5] rounded-xl border border-[#EAE4DC] text-[11px]">
            <div>
              <span className="text-slate-500 block mb-0.5">
                {isArabic ? 'المتجر / المطبخ:' : 'Merchant:'}
              </span>
              <strong className="text-[#0F172A] block text-xs truncate">
                {isArabic ? order.item.merchant.nameAr : order.item.merchant.name}
              </strong>
              <span className="text-slate-500 block text-[10px] truncate">
                {isArabic
                  ? order.item.merchant.neighborhoodAr
                  : order.item.merchant.neighborhood}
              </span>
            </div>

            <div>
              <span className="text-slate-500 block mb-0.5">
                {isArabic ? 'العميل المستلم:' : 'Customer:'}
              </span>
              <strong className="text-[#0F172A] block text-xs truncate">
                {order.customerName || (isArabic ? 'عميل معتمد' : 'Verified Customer')}
              </strong>
              <span className="text-slate-500 font-metric block text-[10px]">
                {order.customerPhone || '—'}
              </span>
            </div>
          </div>

          {/* Itemized Line Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b pb-1">
              <span>{isArabic ? 'الصنف' : 'Item Description'}</span>
              <span>{isArabic ? 'المجموع' : 'Total'}</span>
            </div>

            <div className="space-y-1.5 py-1">
              <div className="flex items-start justify-between font-medium">
                <div>
                  <span className="text-[#0F172A] font-bold text-xs block">
                    {order.quantity}x{' '}
                    {isArabic ? order.item.title.ar : order.item.title.en}
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    {formatFilsToAedString(unitPriceFils)} {t.currency} /{' '}
                    {isArabic ? 'صنف' : 'item'}
                  </span>
                </div>
                <strong className="font-metric text-[#0F172A] text-xs tabular-nums">
                  {formatFilsToAedString(customerSubtotalFils)} {t.currency}
                </strong>
              </div>
            </div>
          </div>

          {/* Pricing Totals Breakdown (Integer Fils -> Formatted Display) */}
          <div className="pt-2 border-t border-dashed border-slate-200 space-y-1.5 font-metric text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{isArabic ? 'قيمة الأصناف:' : 'Items Subtotal:'}</span>
              <span className="tabular-nums">
                {formatFilsToAedString(customerSubtotalFils)} {t.currency}
              </span>
            </div>

            {isDeliveryOrder && (
              <div className="flex justify-between text-slate-600">
                <span>{isArabic ? 'رسوم توصيل المطعم:' : 'Restaurant Delivery Fee:'}</span>
                <span className="tabular-nums">
                  {deliveryFeeFils > 0
                    ? `${formatFilsToAedString(deliveryFeeFils)} ${t.currency}`
                    : isArabic
                      ? 'مجاني'
                      : 'Free'}
                </span>
              </div>
            )}

            {pointsDiscountFils > 0 && (
              <div className="flex justify-between text-[#059669] font-bold">
                <span className="flex items-center gap-1">
                  <Coins className="w-3 h-3" />
                  <span>
                    {isArabic ? 'خصم نقاط مكافآت فلاستر:' : 'Loyalty Points Discount:'}
                  </span>
                </span>
                <span>
                  -{formatFilsToAedString(pointsDiscountFils)} {t.currency}
                </span>
              </div>
            )}

            <div className="flex justify-between text-sm font-extrabold text-[#0F172A] pt-2 border-t border-slate-200">
              <span>
                {isDeliveryOrder
                  ? isArabic
                    ? 'الإجمالي المطلوب عند التوصيل:'
                    : 'Total Payable on Delivery:'
                  : isArabic
                    ? 'الإجمالي المطلوب عند المطعم:'
                    : 'Total Payable at Restaurant:'}
              </span>
              <span className="text-[#DC2626] font-black">
                {formatFilsToAedString(totalFils)} {t.currency}
              </span>
            </div>

            <div className="flex justify-between text-[11px] text-slate-500 pt-1">
              <span>{isArabic ? 'طريقة الاستلام:' : 'Collection:'}</span>
              <span className="font-bold text-[#0F172A]">
                {isDeliveryOrder
                  ? isArabic
                    ? '🚗 توصيل بواسطة المطعم'
                    : '🚗 Restaurant Delivery'
                  : isArabic
                    ? '🏪 استلام مباشر من المطعم'
                    : '🏪 Direct Pickup at Restaurant'}
              </span>
            </div>

            {isDeliveryOrder && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1">
                <p className="font-bold">
                  {isArabic
                    ? 'التوصيل يتم بواسطة المطعم مباشرة.'
                    : 'Delivery is provided by the restaurant.'}
                </p>
                {order.deliveryAddress && (
                  <p className="text-amber-900">
                    {isArabic ? 'عنوان التوصيل: ' : 'Delivery Address: '}
                    {order.deliveryAddress}
                  </p>
                )}
              </div>
            )}

            <div className="flex justify-between text-[11px] text-slate-500 pt-1">
              <span>{isArabic ? 'طريقة الدفع:' : 'Payment Method:'}</span>
              <span className="font-bold text-[#0F172A]">
                {isDeliveryOrder
                  ? isArabic
                    ? '💵 الدفع عند التوصيل للمطعم'
                    : '💵 Pay on Delivery (Restaurant)'
                  : isArabic
                    ? '💵 / 💳 الدفع عند المطعم (كاش أو بطاقة)'
                    : '💵 / 💳 Pay at Restaurant (Cash or Card)'}
              </span>
            </div>
          </div>

          {/* Restaurant Phone Number & Small QR Code Card */}
          <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl flex items-center justify-between gap-3 text-[11px]">
            <div>
              <span className="text-slate-500 block mb-0.5">{isArabic ? 'رقم هاتف المطعم (للاستفسار):' : 'Restaurant Phone:'}</span>
              <span className="font-metric font-bold text-[#0F172A] text-xs" dir="ltr">
                {order.item.merchant.phone || '+971 50 411 6994'}
              </span>
            </div>
            <div className="w-12 h-12 bg-white p-1 rounded-lg border border-stone-300 flex items-center justify-center shrink-0">
              <QrCode className="w-full h-full text-stone-900" />
            </div>
          </div>

          {/* Cancellation Policy & Trigger Section */}
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 text-[11px]">
            <p className="font-bold text-[#0F172A] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isArabic ? 'سياسة الإلغاء:' : 'Cancellation Policy:'}</span>
            </p>
            <p className="text-slate-600 leading-relaxed">
              {isArabic
                ? 'يُسمح بإلغاء الطلب فقط قبل قبول المتجر للطلب (وتعود أي نقاط مستبدلة إلى محفظتك فوراً). لا يوجد دفع داخل التطبيق؛ الدفع يتم مباشرة عند الاستلام في المطعم.'
                : 'Orders may be cancelled strictly before the restaurant accepts the order (any redeemed loyalty points return to your wallet immediately). Payment is made directly at the restaurant upon collection.'}
            </p>
          </div>

          {!isCancelled && (
            <div className="pt-1 print:hidden">
              {isCancelAllowed ? (
                !showRefundForm ? (
                  <button
                    onClick={() => setShowRefundForm(true)}
                    className="w-full py-2 px-3 rounded-lg border border-slate-200 hover:border-red-300 text-slate-600 hover:text-red-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {isArabic
                        ? 'إلغاء الطلب (متاح قبل قبول المطعم)'
                        : 'Cancel Order (Available before restaurant accepts)'}
                    </span>
                  </button>
                ) : (
                  <form
                    onSubmit={handleCancelSubmit}
                    className="p-3.5 bg-rose-50 rounded-xl border border-rose-200 space-y-2.5 animate-in fade-in"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-rose-900 text-xs">
                        {isArabic ? 'تأكيد إلغاء الطلب:' : 'Cancel Order:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowRefundForm(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>

                    <select
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="w-full h-9 px-2 bg-white border border-rose-300 rounded-lg text-xs text-rose-950 focus:outline-none"
                    >
                      <option value="إلغاء قبل قبول المطعم">
                        {isArabic
                          ? 'إلغاء قبل قبول المطعم للطلب'
                          : 'Cancel prior to restaurant acceptance'}
                      </option>
                      <option value="تم الطلب بالخطأ">
                        {isArabic ? 'تم الطلب بالخطأ' : 'Ordered by mistake'}
                      </option>
                      <option value="تغيير موعد الاستلام">
                        {isArabic
                          ? 'عدم التمكن من الحضور في نافذة الاستلام'
                          : 'Unable to make pickup window'}
                      </option>
                    </select>

                    {refundStatusMsg && (
                      <div
                        className={`p-2 rounded font-bold text-center text-[11px] ${
                          refundStatusMsg.type === 'success'
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-red-100 text-red-900'
                        }`}
                      >
                        {refundStatusMsg.text}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmittingRefund}
                      className="w-full py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
                    >
                      {isSubmittingRefund
                        ? isArabic
                          ? 'جاري التحقق من الخادم...'
                          : 'Validating on server...'
                        : isArabic
                          ? 'تأكيد إلغاء الطلب'
                          : 'Confirm Order Cancellation'}
                    </button>
                  </form>
                )
              ) : (
                <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] flex items-center justify-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {isArabic
                      ? `الإلغاء مغلق (الحالة الحالية: ${currentWorkflow}) — تم قبول الطلب أو إكماله`
                      : `Cancellation locked (Status: ${currentWorkflow}) — Order already accepted or completed`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Security & Verification Stamp */}
          <div className="text-center pt-2 text-[10px] text-slate-400 space-y-1">
            <div className="flex items-center justify-center gap-1.5 text-emerald-700 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {isArabic
                  ? 'إيصال إلكتروني معتمد عبر منصة فلاستر'
                  : 'Verified Electronic Receipt'}
              </span>
            </div>
            <p>Flaster UAE • support@flaster.ae</p>
          </div>
        </div>
      </div>
    </div>
  );
};
