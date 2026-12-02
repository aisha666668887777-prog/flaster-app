import React from 'react';
import { Coins, Share2, ExternalLink } from 'lucide-react';
import { Language } from '../types';
import { SOCIAL_LINKTREE_URL } from '../config/platformConfig';

interface SocialLinksRewardsBannerProps {
  lang: Language;
  onOpenLoyalty?: () => void;
}

export const SocialLinksRewardsBanner: React.FC<SocialLinksRewardsBannerProps> = ({
  lang,
  onOpenLoyalty,
}) => {
  const isArabic = lang === 'ar';

  return (
    <section className="bg-white rounded-2xl border border-[#E8E3D8] p-3 sm:p-4 shadow-2xs">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onOpenLoyalty}
          className="h-11 px-4 rounded-xl bg-amber-50 hover:bg-amber-100/70 border border-amber-200 text-amber-950 font-extrabold text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-2xs"
        >
          <Coins className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{isArabic ? 'النقاط والمكافئات' : 'Points & Rewards'}</span>
        </button>

        <a
          href={SOCIAL_LINKTREE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="h-11 px-4 rounded-xl bg-red-50 hover:bg-red-100/70 border border-red-200 text-[#9E1B28] font-extrabold text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-2xs"
        >
          <Share2 className="w-4 h-4 text-[#9E1B28] shrink-0" />
          <span>{isArabic ? 'حسابات فلاستر' : 'Flaster Social Accounts'}</span>
          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
        </a>
      </div>
    </section>
  );
};
