import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Language } from '../types';

const NOTICE_STORAGE_KEY = 'flaster_analytics_notice_accepted_v1';

interface AnalyticsConsentBannerProps {
  lang: Language;
  onOpenPrivacy: () => void;
}

export const AnalyticsConsentBanner: React.FC<AnalyticsConsentBannerProps> = ({
  lang,
  onOpenPrivacy,
}) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const accepted = localStorage.getItem(NOTICE_STORAGE_KEY);
      if (!accepted) {
        setVisible(true);
      }
    } catch {
      setVisible(false);
    }
  }, []);

  if (!visible) return null;

  const isAr = lang === 'ar';

  const handleAccept = () => {
    try {
      localStorage.setItem(NOTICE_STORAGE_KEY, new Date().toISOString());
    } catch {
      // ignore
    }
    setVisible(false);
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed bottom-0 inset-x-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="max-w-3xl mx-auto pointer-events-auto bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0 mt-0.5">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <p className="text-xs text-slate-700 leading-relaxed font-medium">
            {isAr
              ? 'نستخدم إحصائيات استخدام مجهولة وملفات تعريف ارتباط أساسية لتحسين التطبيق وتجربة الطلب. لا نبيع بياناتك ولا نحفظ بريدك أو رقم هاتفك في الإحصائيات.'
              : 'We use anonymous usage statistics and essential cookies to improve the app and ordering experience. We never sell your data or store your email or phone in analytics.'}{' '}
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="underline font-bold text-[#7A0C2E] hover:text-[#5B0822] inline-flex items-center min-h-[28px]"
            >
              {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
            </button>
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 justify-end">
          <button
            type="button"
            onClick={handleAccept}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#7A0C2E] hover:bg-[#5B0822] text-white text-xs font-extrabold shadow-sm transition-all cursor-pointer"
          >
            {isAr ? 'موافق' : 'Accept'}
          </button>
          <button
            type="button"
            onClick={handleAccept}
            aria-label={isAr ? 'إغلاق' : 'Dismiss'}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
