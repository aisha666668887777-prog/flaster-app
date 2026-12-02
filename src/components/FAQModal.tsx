import React, { useState } from 'react';
import { 
  HelpCircle, 
  ChevronDown, 
  X, 
  Store, 
  Clock, 
  CreditCard, 
  Gift, 
  ShieldCheck, 
  RotateCcw, 
  MessageSquare,
  Sparkles
} from 'lucide-react';
import { Language } from '../types';

interface FAQModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onOpenSupport?: () => void;
}

export const FAQModal: React.FC<FAQModalProps> = ({
  isOpen,
  onClose,
  lang,
  onOpenSupport
}) => {
  const isArabic = lang === 'ar';
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  if (!isOpen) return null;

  const faqs = [
    {
      qAr: 'كيف أستلم طلبي من المطعم أو المخبز؟',
      qEn: 'How do I collect my surplus order?',
      aAr: 'الأمر بسيط جداً! بعد إتمام حجز الوجبة في التطبيق، ستحصل فوراً على فاتورة إلكترونية رقمية تحتوي على رقم استلام مكون من أربع أرقام ووقت الطلب، بالإضافة إلى رمز QR. احرص على الاحتفاظ بصورة الفاتورة لأنها مهمة جداً لاستلام طلبك مباشرة من المطعم عند الكاونتر.',
      aEn: 'Very easy! After confirming your order, you get an instant digital invoice with a 4-digit pickup number, timestamp, and QR code. Keep the receipt image safe as it is essential for picking up your order at the counter.',
      icon: Store
    },
    {
      qAr: 'ماذا أفعل إذا تأخر موعد تحضير أو تسليم الطلب؟',
      qEn: 'What should I do if the order is delayed?',
      aAr: 'جميع المطاعم تتلقى إشعاراً صوتياً ولحظياً فور دفعك للطلب. إذا تأخر المطبخ عن موعد الاستلام أو حدث أي طارئ، يمكنك النقر على "طلب استرداد أو إلغاء" في الإيصال الرقمي أو التواصل مباشرة مع خدمة العملاء بالواتساب وسيتم حل المشكلة أو استرجاع نقودك ونقاطك فوراً.',
      aEn: 'Kitchens receive instant sound alerts upon payment. If there is an unexpected delay, you can tap "Request Refund / Cancel" in your receipt or text customer support to resolve it immediately.',
      icon: Clock
    },
    {
      qAr: 'ما هي طرق الدفع المتاحة في تطبيق فلاستر Flaster؟',
      qEn: 'What payment methods are available in Flaster?',
      aAr: 'تختار عروضك وتؤكد الطلب من تطبيق فلاستر لتصدر لك فاتورة الشراء فوراً برقم الاستلام، ثم تتوجه إلى المطعم وتبرز الفاتورة وتدفع المبلغ مباشرة عند المطعم (نقداً أو بالبطاقة عبر جهاز المطعم). وفي حال كان المطعم يوفر خدمة التوصيل المباشر، يمكنك اختيار التوصيل والدفع لمندوب المطعم عند الاستلام.',
      aEn: 'Place your order in Flaster to immediately receive your purchase invoice with your pickup number, then show the invoice at the restaurant and pay directly (cash or card POS). If a restaurant offers its own direct delivery, you can pay the restaurant driver on delivery.',
      icon: CreditCard
    },
    {
      qAr: 'كيف أكسب نقاط فلاستر وأستبدلها بخصم؟',
      qEn: 'How do I earn and redeem Flaster points?',
      aAr: 'تُحفظ نقاطك تلقائياً في حسابك! يمكنك جمع النقاط عبر تسجيل الدخول اليومي (+1 نقطة يومياً)، ومتابعة حساباتنا الرسمية الستة من داخل نافذة «نقاطي» (+5 نقاط لكل منصة بعد مراجعة الإدارة والتأكد من متابعتك الفعلية)، وإتمام الطلبات (+15 نقطة لكل طلب)، ومشاركة تقييمك (+10 نقاط). كل 100 نقطة = 1 درهم، والحد الأدنى للاستبدال هو 500 نقطة (5 دراهم).',
      aEn: 'Your points are saved automatically to your account! Earn points via daily check-in (+1 pt), following our 6 official social accounts inside "My Points" (+5 pts per platform once Admin verifies your follow), completed orders (+15 pts), and reviews (+10 pts). Every 100 points = 1 AED, with a minimum redemption of 500 points (5 AED).',
      icon: Gift
    },
    {
      qAr: 'هل وجبات وأطعمة الفائض صالحة وطازجة ومضمونة؟',
      qEn: 'Is the surplus food safe, fresh, and guaranteed?',
      aAr: 'نعم بنسبة 100% الأطعمة الفائضة ليست طعاماً بائتاً أو تالفاً على الإطلاق ، بل هي وجبات طازجه ولذيذه ، في المطاعم والكفتيريات أو المخابز والكافيهات، تم إعدادها في نفس اليوم وزادت عن حاجة البيع اليومي. جميع شركائنا مرخصون وملتزمون بأعلى معايير سلامة الغذاء في دولة الإمارات.',
      aEn: '100% yes! Surplus food is freshly prepared the same day by licensed hotels, bakeries, and kitchens. It is perfectly edible and strictly compliant with UAE food safety regulations.',
      icon: ShieldCheck
    },
    {
      qAr: 'كيف يتم استرداد أموالي إذا ألغيت طلبي؟',
      qEn: 'How are refunds handled if I cancel?',
      aAr: 'إذا قمت بإلغاء الطلب قبل تجهيزه، يتم إرجاع أي نقاط ولاء مستخدمة إلى محفظتك فوراً، ويتم تحويل المبلغ المدفوع إلكترونياً إلى بطاقتك أو محفظتك حسب نظام الدفع المتبع دون أي تعقيد.',
      aEn: 'If cancelled before preparation, used loyalty points return to your wallet immediately, and electronic payments are refunded promptly.',
      icon: RotateCcw
    }
  ];

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="relative w-full max-w-xl bg-white rounded-2xl shadow-elevation-4 border border-[#EAE4DC] overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#FAF8F5] p-5 border-b border-[#EAE4DC] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shadow-sm">
              <HelpCircle className="w-6 h-6 text-amber-700" />
            </div>
            <div>
              <h3 className="font-headline font-bold text-base text-[#0F172A]">
                {isArabic ? 'الأسئلة الشائعة والمساعدة السريعة' : 'Frequently Asked Questions (FAQ)'}
              </h3>
              <p className="text-xs text-[#64748B]">
                {isArabic ? 'إجابات واضحة وموثوقة لكل ما يهمك حول المنصة والطلبات' : 'Clear answers about pickup, payments, and points'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* FAQs Accordion */}
        <div className="p-5 overflow-y-auto space-y-3 flex-1 text-xs">
          {faqs.map((faq, idx) => {
            const isOpen = openIndex === idx;
            const Icon = faq.icon;
            return (
              <div
                key={idx}
                className={`rounded-xl border transition-all overflow-hidden ${
                  isOpen 
                    ? 'border-amber-400/80 bg-[#FFFDF8] shadow-sm' 
                    : 'border-[#EAE4DC] bg-white hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full p-4 text-start font-bold text-sm text-[#0F172A] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isOpen ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                    }`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="leading-snug">{isArabic ? faq.qAr : faq.qEn}</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180 text-amber-600' : ''}`} />
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-1 text-xs text-[#475569] leading-relaxed border-t border-amber-100">
                    <p>{isArabic ? faq.aAr : faq.aEn}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer Support Banner */}
        <div className="p-4 bg-[#FAF8F5] border-t border-[#EAE4DC] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#475569]">
            <Sparkles className="w-4 h-4 text-amber-600" />
            <span>{isArabic ? 'هل تحتاج لمساعدة إضافية خاصة؟' : 'Need more help?'}</span>
          </div>

          <button
            onClick={() => {
              onClose();
              if (onOpenSupport) onOpenSupport();
            }}
            className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{isArabic ? 'تواصل مع خدمة العملاء' : 'Customer Support'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
