import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  X,
  QrCode,
  Download,
  Copy,
  Check,
  Share2,
  Printer,
  ExternalLink,
} from 'lucide-react';
import { Language } from '../types';
import flasterLogoImg from '../assets/images/flaster_new_icon_1795639863426.jpg';

const OFFICIAL_SITE_URL = 'https://flaster.ae';

interface WebsiteQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
}

export const WebsiteQRModal: React.FC<WebsiteQRModalProps> = ({
  isOpen,
  onClose,
  lang,
}) => {
  const isRtl = lang === 'ar' || lang === 'ur';
  const isArabic = lang === 'ar';

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    QRCode.toDataURL(OFFICIAL_SITE_URL, {
      width: 1024,
      margin: 3,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#1C1917',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        console.warn('[WebsiteQRModal] Failed to generate QR code:', err);
      });

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      active = false;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleDownloadPureQR = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'flaster-ae-qr.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadPoster = async () => {
    if (!qrDataUrl || downloadingPoster) return;
    setDownloadingPoster(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1440;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Warm cream background
      ctx.fillStyle = '#FAF8F2';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Crimson top header bar
      ctx.fillStyle = '#9E1B28';
      ctx.fillRect(0, 0, canvas.width, 320);

      // Golden yellow accent stripe
      ctx.fillStyle = '#F4C430';
      ctx.fillRect(0, 320, canvas.width, 16);

      // Load logo and QR image in parallel
      const loadImg = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });

      const [qrImg, logoImg] = await Promise.all([
        loadImg(qrDataUrl),
        loadImg(flasterLogoImg).catch(() => null),
      ]);

      // Brand header logo + title
      if (logoImg) {
        const logoSize = 112;
        const logoX = canvas.width / 2 - logoSize / 2;
        const logoY = 48;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(logoX, logoY, logoSize, logoSize, 24);
        ctx.clip();
        ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
        ctx.restore();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 56px "Plus Jakarta Sans", "Cairo", sans-serif';
      ctx.fillText('Flaster • فلاستر', canvas.width / 2, 232);

      ctx.fillStyle = '#FEF3C7';
      ctx.font = '700 30px "Cairo", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('استمتع بالأفضل ووفر الأكثر', canvas.width / 2, 284);

      // Prompt text above QR card
      ctx.fillStyle = '#1C1917';
      ctx.font = '800 42px "Cairo", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('امسح الكود بكاميرا هاتفك', canvas.width / 2, 420);

      ctx.fillStyle = '#6E8462';
      ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Scan with your camera to open our website', canvas.width / 2, 468);

      // Crisp white QR frame with subtle border
      const boxSize = 680;
      const boxX = (canvas.width - boxSize) / 2;
      const boxY = 510;

      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#9E1B28';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxSize, boxSize, 40);
      ctx.fill();
      ctx.stroke();

      // Draw scannable QR inside white quiet zone
      const qrPad = 36;
      ctx.drawImage(qrImg, boxX + qrPad, boxY + qrPad, boxSize - qrPad * 2, boxSize - qrPad * 2);

      // URL pill at bottom
      const pillW = 540;
      const pillH = 84;
      const pillX = (canvas.width - pillW) / 2;
      const pillY = 1236;
      ctx.fillStyle = '#F4C430';
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 24);
      ctx.fill();

      ctx.fillStyle = '#2D2200';
      ctx.font = '800 38px "Space Grotesk", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('https://flaster.ae', canvas.width / 2, pillY + 55);

      // Footer note
      ctx.fillStyle = '#57534E';
      ctx.font = '700 24px "Cairo", "Plus Jakarta Sans", sans-serif';
      ctx.fillText('رأس الخيمة • الإمارات العربية المتحدة', canvas.width / 2, 1384);

      const posterUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = posterUrl;
      link.download = 'flaster-ae-qr-poster.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.warn('[WebsiteQRModal] Poster export failed:', err);
      handleDownloadPureQR();
    } finally {
      setDownloadingPoster(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(OFFICIAL_SITE_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShare = async () => {
    const shareText = isArabic
      ? `تصفح أفضل عروض المطاعم والمخابز في رأس الخيمة مع فلاستر: ${OFFICIAL_SITE_URL}`
      : `Discover fresh surplus meals in Ras Al Khaimah with Flaster: ${OFFICIAL_SITE_URL}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Flaster • فلاستر',
          text: shareText,
          url: OFFICIAL_SITE_URL,
        });
        return;
      } catch {
        // user cancelled or unsupported
      }
    }
    await handleCopyUrl();
  };

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-stone-950/75 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-[#FFFDF9] rounded-3xl shadow-2xl border border-[#EAE4DC] overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#9E1B28] text-white px-5 py-4 border-b-4 border-[#F4C430] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4C430] text-[#2D2200] flex items-center justify-center shrink-0 shadow-sm">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-headline font-extrabold text-base leading-tight">
                {isArabic ? 'رمز QR لموقع فلاستر الرسمي' : 'Official Flaster QR Code'}
              </h2>
              <p className="text-[11px] text-[#FEF3C7] font-semibold mt-0.5">
                {isArabic
                  ? 'امسح الكود بكاميرا الهاتف لفتح الموقع فوراً'
                  : 'Scan with any phone camera to open immediately'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isArabic ? 'إغلاق' : 'Close'}
            className="w-8 h-8 rounded-full bg-black/20 hover:bg-black/35 border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Scannable QR Card */}
          <div className="bg-white rounded-2xl border-2 border-[#9E1B28]/25 p-5 flex flex-col items-center text-center shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <img
                src={flasterLogoImg}
                alt="Flaster"
                className="w-7 h-7 rounded-lg object-cover border border-[#EAE4DC]"
              />
              <span className="font-headline font-black text-base text-[#6E8462]">
                Flaster
              </span>
              <span className="text-xs font-extrabold text-[#9E1B28]">فلاستر</span>
            </div>

            <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-2xl bg-white p-2 border border-[#EAE4DC] flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Code for https://flaster.ae"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full rounded-xl bg-stone-100 animate-pulse" />
              )}
            </div>

            <a
              href={OFFICIAL_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#FEF9E1] border border-[#F4C430] text-[#3B2800] font-metric font-extrabold text-sm hover:bg-[#F4C430] transition-colors"
              dir="ltr"
            >
              <span>{OFFICIAL_SITE_URL}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Download Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPureQR}
              disabled={!qrDataUrl}
              className="w-full py-3 px-4 rounded-xl bg-[#9E1B28] hover:bg-[#78121D] disabled:opacity-50 text-white font-headline font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{isArabic ? 'تحميل كود QR (صورة)' : 'Download QR Image'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPoster}
              disabled={!qrDataUrl || downloadingPoster}
              className="w-full py-3 px-4 rounded-xl bg-[#F4C430] hover:bg-[#E5B520] disabled:opacity-50 text-[#2D2200] font-headline font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>
                {downloadingPoster
                  ? isArabic
                    ? 'جارٍ التجهيز...'
                    : 'Preparing...'
                  : isArabic
                  ? 'تحميل بوستر للطباعة'
                  : 'Download Print Poster'}
              </span>
            </button>
          </div>

          {/* Copy & Share Row */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCopyUrl}
              className="py-2.5 px-3 rounded-xl bg-[#FAF7F2] hover:bg-stone-200/70 border border-[#EAE4DC] text-[#1C1917] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-[#4F6345]" />
                  <span className="text-[#4F6345]">
                    {isArabic ? 'تم نسخ الرابط!' : 'Link Copied!'}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#78716C]" />
                  <span>{isArabic ? 'نسخ الرابط' : 'Copy Link'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="py-2.5 px-3 rounded-xl bg-[#EFF4EC] hover:bg-[#dfe9d9] border border-[#6E8462]/30 text-[#4F6345] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>{isArabic ? 'مشاركة الموقع' : 'Share Website'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
