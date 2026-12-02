import React, { useState, useEffect } from 'react';
import {
  Headphones,
  MessageSquare,
  Phone,
  Clock,
  X,
  Send,
  CheckCircle2,
  Globe,
  Instagram,
} from 'lucide-react';
import { Language } from '../types';
import { DEFAULT_PLATFORM_SETTINGS, PlatformSettings } from '../config/platformConfig';

interface CustomerSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  supportPhoneE164?: string;
  platformSettings?: PlatformSettings;
}

export const CustomerSupportModal: React.FC<CustomerSupportModalProps> = ({
  isOpen,
  onClose,
  lang,
  supportPhoneE164,
  platformSettings,
}) => {
  const isArabic = lang === 'ar';

  const [message, setMessage] = useState('');
  const [ticketSubject, setTicketSubject] = useState('استفسار حول طلب');
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const phoneNoSpaces = (
    supportPhoneE164 || DEFAULT_PLATFORM_SETTINGS.supportPhoneE164
  ).replace(/\s+/g, '');
  const whatsappDigits = phoneNoSpaces.replace(/[^0-9]/g, '');

  const handleSendInApp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmittedSuccess(true);
    setTimeout(() => {
      setSubmittedSuccess(false);
      setMessage('');
      onClose();
    }, 2500);
  };

  const whatsappUrl = `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
    isArabic
      ? 'مرحباً خدمة عملاء فلاستر Flaster، أود الاستفسار بخصوص طلبي في التطبيق.'
      : 'Hello Flaster Customer Support, I would like assistance regarding my order.'
  )}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-white rounded-2xl shadow-elevation-4 border border-[#EAE4DC] overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#FAF8F5] p-5 border-b border-[#EAE4DC] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shadow-sm">
              <Headphones className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <h3 className="font-headline font-bold text-base text-[#0F172A]">
                {isArabic ? 'خدمة العملاء والدعم الفني المباشر' : 'Customer Support & Care'}
              </h3>
              <p className="text-xs text-[#64748B]">
                {isArabic
                  ? 'فريق خدمة عملاء فلاستر Flaster في خدمتك يومياً'
                  : 'Flaster support team is here to assist you daily'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800"
            title={isArabic ? 'إغلاق' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs flex-1">
          {/* Quick Contact Buttons: WhatsApp and Phone Only */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* WhatsApp Direct */}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100/90 text-emerald-950 flex items-center gap-3 shadow-sm transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="text-start">
                <strong className="block text-xs font-bold text-emerald-950 group-hover:underline">
                  {isArabic ? 'محادثة واتساب فورية' : 'Live WhatsApp Chat'}
                </strong>
                <span className="text-[11px] text-emerald-800 block">
                  {isArabic ? 'رد سريع خلال دقائق' : 'Replies in minutes'}
                </span>
              </div>
            </a>

            {/* Direct Phone Call */}
            <a
              href={`tel:${phoneNoSpaces}`}
              className="p-4 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100/90 text-amber-950 flex items-center gap-3 shadow-sm transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 shadow">
                <Phone className="w-5 h-5" />
              </div>
              <div className="text-start">
                <strong className="block text-xs font-bold text-amber-950 group-hover:underline">
                  {isArabic ? 'اتصال هاتفي مباشر' : 'Direct Call'}
                </strong>
                <span className="text-[11px] text-amber-800 font-metric block" dir="ltr">
                  {phoneNoSpaces}
                </span>
              </div>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
