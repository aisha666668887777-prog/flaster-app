import React, { useState } from 'react';
import { 
  X, 
  Store, 
  TrendingUp, 
  ShieldCheck, 
  Sparkles, 
  Coins, 
  Clock, 
  Smartphone, 
  CheckCircle2, 
  MessageCircle, 
  ArrowRight,
  Layers,
  ChefHat
} from 'lucide-react';
import { Language } from '../types';

interface RestaurantPartnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onOpenKitchenDemo?: () => void;
}

export const RestaurantPartnerModal: React.FC<RestaurantPartnerModalProps> = ({
  isOpen,
  onClose,
  lang,
  onOpenKitchenDemo,
}) => {
  const [dailySurplusMeals, setDailySurplusMeals] = useState<number>(10);
  const [averagePrice, setAveragePrice] = useState<number>(30);

  if (!isOpen) return null;

  const isArabic = lang === 'ar';

  // Calculator Logic
  const monthlyRevenue = dailySurplusMeals * averagePrice * 30;
  const platformCommission = monthlyRevenue * 0.15;
  const netMonthlyProfit = monthlyRevenue - platformCommission;
  const yearlyNetProfit = netMonthlyProfit * 12;

  const whatsappHref = `https://wa.me/971504116994?text=${encodeURIComponent(
    isArabic
      ? 'مرحباً إدارة فلاستر، أود الاستفسار عن تسجيل متجرنا كشريك معتمد في منصة فلاستر برأس الخيمة.'
      : 'Hello Flaster Team, I would like to inquire about registering our store as an approved partner in Ras Al Khaimah.'
  )}`;

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in overflow-y-auto"
      onClick={onClose}
    >
      <div 
        className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col animate-in zoom-in-95 max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Banner */}
        <div className="relative bg-gradient-to-r from-slate-950 via-slate-900 to-red-950 text-white p-6 sm:p-7 shrink-0">
          <button 
            onClick={onClose}
            className="absolute top-4 end-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider mb-2">
            <Store className="w-4 h-4" />
            <span>{isArabic ? 'شراكة المتاجر، الأسواق، المخابز، المقاهي والمطاعم' : 'Partner Stores, Markets, Bakeries, Cafes & Restaurants'}</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black font-headline leading-tight">
            {isArabic 
              ? 'حوّل الفائض والعروض المخفضة في متجرك إلى أرباح حقيقية وعملاء جدد!'
              : 'Turn Daily Surplus & Discounted Products into Guaranteed Revenue!'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed max-w-lg">
            {isArabic
              ? 'انضم لمنصة فلاستر سواء كنت متجراً، سوبرماركت، مخبزاً، مقهى أو مطعماً، وبِع المنتجات المخفضة أو قريبة الصلاحية أو الفائض اليومي بكل سهولة.'
              : 'Join Flaster whether you run a market, supermarket, bakery, cafe, or restaurant — sell discounted, near-expiry, or surplus products effortlessly.'}
          </p>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6">

          {/* Interactive ROI Calculator Card */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/10 via-red-500/5 to-slate-50 border border-amber-200/80 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0F172A]">
                    {isArabic ? 'حاسبة أرباح متجرك التقديرية من الفائض والعروض' : 'Store Surplus & Deals Revenue Calculator'}
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    {isArabic ? 'احسب العائد الإضافي الذي سيحققه متجرك شهرياً وسنوياً' : 'Estimate extra monthly & annual revenue for your store'}
                  </p>
                </div>
              </div>
            </div>

            {/* Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold text-[#0F172A]">
                  <span>{isArabic ? 'المنتجات / العروض المباعة يومياً:' : 'Daily Items / Deals Sold:'}</span>
                  <span className="font-metric text-[#DC2626] font-extrabold text-sm">{dailySurplusMeals} {isArabic ? 'قطعة' : 'items'}</span>
                </div>
                <input 
                  type="range" 
                  min="3" 
                  max="40" 
                  value={dailySurplusMeals}
                  onChange={(e) => setDailySurplusMeals(Number(e.target.value))}
                  className="w-full accent-[#DC2626] cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold text-[#0F172A]">
                  <span>{isArabic ? 'متوسط سعر المنتج:' : 'Average Item Price:'}</span>
                  <span className="font-metric text-[#DC2626] font-extrabold text-sm">{averagePrice} {isArabic ? 'درهم' : 'AED'}</span>
                </div>
                <input 
                  type="range" 
                  min="15" 
                  max="80" 
                  step="5"
                  value={averagePrice}
                  onChange={(e) => setAveragePrice(Number(e.target.value))}
                  className="w-full accent-[#DC2626] cursor-pointer"
                />
              </div>
            </div>

            {/* Profit Result Display (Commission hidden from public view as requested) */}
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-amber-200/60">
              <div className="p-3 bg-white rounded-xl border border-slate-200 text-center shadow-xs">
                <p className="text-[10px] font-bold text-[#64748B] uppercase">
                  {isArabic ? 'صافي ربحك الإضافي شهرياً' : 'Net Monthly Extra Profit'}
                </p>
                <p className="text-xl sm:text-2xl font-black text-emerald-600 font-headline mt-0.5">
                  +{netMonthlyProfit.toLocaleString()} <span className="text-xs font-bold">{isArabic ? 'درهم' : 'AED'}</span>
                </p>
                <p className="text-[9px] text-[#059669] font-bold mt-0.5">
                  {isArabic ? 'عوائد مباشرة لخزينة المتجر' : 'Direct revenue to your store'}
                </p>
              </div>

              <div className="p-3 bg-white rounded-xl border border-slate-200 text-center shadow-xs">
                <p className="text-[10px] font-bold text-[#64748B] uppercase">
                  {isArabic ? 'صافي أرباحك السنوية التقديرية' : 'Estimated Annual Profit'}
                </p>
                <p className="text-xl sm:text-2xl font-black text-[#0F172A] font-headline mt-0.5">
                  +{yearlyNetProfit.toLocaleString()} <span className="text-xs font-bold">{isArabic ? 'درهم' : 'AED'}</span>
                </p>
                <p className="text-[9px] text-[#059669] font-bold mt-0.5">
                  {isArabic ? 'مبيعات إضافية مسترجعة بدلاً من الهدر!' : 'Extra sales recovered instead of waste'}
                </p>
              </div>
            </div>
          </div>

          {/* 3 Simple Operational Steps */}
          <div className="space-y-3">
            <h4 className="font-extrabold text-sm text-[#0F172A] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#DC2626]" />
              <span>{isArabic ? 'كيف يعمل النظام لمتجرك؟ (3 خطوات بسيطة)' : 'How it works for your store:'}</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <div className="w-6 h-6 rounded-lg bg-red-100 text-[#DC2626] font-bold text-xs flex items-center justify-center">
                  1
                </div>
                <p className="font-extrabold text-xs text-[#0F172A]">
                  {isArabic ? 'إضافة الفائض أو التخفيضات' : 'List Surplus or Discounted Deals'}
                </p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {isArabic 
                    ? 'أضف منتجاتك المخفضة أو قريبة الانتهاء أو الفائض اليومي لمدة يوم أو أسبوع أو حتى شهر كامل.'
                    : 'List discounted, near-expiry, or daily surplus items for a day, a week, or even a full month.'}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <div className="w-6 h-6 rounded-lg bg-red-100 text-[#DC2626] font-bold text-xs flex items-center justify-center">
                  2
                </div>
                <p className="font-extrabold text-xs text-[#0F172A]">
                  {isArabic ? 'تحديد السعر والكمية' : 'Set Price & Count'}
                </p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {isArabic 
                    ? 'من الجوال بضغطة واحدة: تضع السعر المخفض وساعات الاستلام المتاحة للزبائن، وتصلك الطلبات فوراً على واتساب.'
                    : '1-tap on mobile to set discount price and pickup hours, with instant WhatsApp order alerts.'}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <div className="w-6 h-6 rounded-lg bg-emerald-100 text-[#059669] font-bold text-xs flex items-center justify-center">
                  3
                </div>
                <p className="font-extrabold text-xs text-[#0F172A]">
                  {isArabic ? 'تسليم واستلام الأرباح' : 'Pickup & Get Paid'}
                </p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {isArabic 
                    ? 'الزبون يحجز عبر التطبيق، ويتوجه لمتجرك لاستلام طلبه مباشرة من الكاونتر برمز الاستلام.'
                    : 'Customer reserves in-app and picks up the order directly at your counter with a pickup code.'}
                </p>
              </div>
            </div>
          </div>

          {/* Key Merchant Guarantees */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-start gap-2 p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[#0F172A]">{isArabic ? 'انضمام مرن وباقات اختيارية للشركاء' : 'Flexible Onboarding & Partner Plans'}</p>
                <p className="text-[10px] text-slate-600">{isArabic ? 'ابدأ مجاناً أو اختر باقة تشمل إضافة متجرك وصورك أو الظهور الإعلاني' : 'Start free or upgrade for managed setup or homepage showcase'}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[#0F172A]">{isArabic ? 'عرض واضح للمنتجات والعروض' : 'Authentic Product Showcase'}</p>
                <p className="text-[10px] text-slate-600">{isArabic ? 'عرض المنتج بصورته الحقيقية وسعره الأصلي والمخفض' : 'Display real products with original and discounted prices'}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 p-2.5 bg-purple-50/70 border border-purple-200 rounded-xl">
              <Coins className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[#0F172A]">{isArabic ? 'مدفوعات فورية معتمدة' : 'Official Central Bank Payments'}</p>
                <p className="text-[10px] text-slate-600">{isArabic ? 'تحويل الأرباح لحساب متجرك البنكي بانتظام' : 'Secure payouts to your store bank account'}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[#0F172A]">{isArabic ? 'وصول لآلاف العملاء في الإمارات' : 'Reach Thousands of Local Buyers'}</p>
                <p className="text-[10px] text-slate-600">{isArabic ? 'عملاء جدد يكتشفون متجرك ومنتجاتك يومياً' : 'Attract new loyal customers to your store daily'}</p>
              </div>
            </div>
          </div>

        </div>

        {/* Modal Sticky Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex items-center justify-center">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-headline font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 active:scale-98 transition-all cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{isArabic ? 'تواصل معنا لتسجيل متجرك (واتساب)' : 'Chat with Us to Register Your Store (WhatsApp)'}</span>
          </a>
        </div>

      </div>
    </div>
  );
};
