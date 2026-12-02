import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { Language } from '../types';

export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'ar' }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 start-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 animate-pulse" />
      <span>
        {lang === 'ar'
          ? 'لا يوجد اتصال بالإنترنت — يتم عرض البيانات المخزنة مؤقتاً'
          : 'Offline Mode — Showing cached data'}
      </span>
    </div>
  );
};
