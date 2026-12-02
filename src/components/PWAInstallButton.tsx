import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types';
export { OfflineIndicator } from './OfflineIndicator';

interface PWAInstallButtonProps {
  lang?: Language;
  compact?: boolean;
  variant?: 'header' | 'sidebar' | 'compact';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  lang = 'ar',
  compact = false,
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isArabic = lang === 'ar';
  const isCompact = compact || variant === 'compact';
  const isSidebar = variant === 'sidebar';

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#9E1B28] hover:bg-[#7F1D1D] text-white font-bold shadow-xs transition-colors cursor-pointer ${
          isSidebar ? 'w-full px-3.5 py-2.5 text-xs' : isCompact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{isArabic ? 'تثبيت التطبيق (PWA)' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold transition-colors cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-[#9E1B28]" />
          <span>{isArabic ? 'تثبيت على iPhone' : 'Install on iOS'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-headline text-base font-extrabold text-slate-900">
                {isArabic ? 'تثبيت فلاستر على iPhone / iPad' : 'Install Flaster on iPhone / iPad'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isArabic ? (
                  <>
                    1. اضغط على زر <strong>المشاركة (Share)</strong> أسفل متصفح Safari.
                    <br />
                    2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                    <br />
                    3. افتح التطبيق من الشاشة الرئيسية لتفعيل إشعارات الطلبات الفورية على iOS.
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                    <br />
                    2. Scroll down and tap <strong>Add to Home Screen</strong>.
                    <br />
                    3. Open the installed app to enable instant order push notifications on iOS.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 py-2 text-xs font-bold text-white cursor-pointer"
              >
                {isArabic ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
