import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  Users,
  Eye,
  ShoppingBag,
  UserPlus,
  RefreshCw,
  Search,
  AlertTriangle,
  Clock,
  TrendingDown,
  Store,
  UtensilsCrossed,
  Activity,
} from 'lucide-react';
import { Language } from '../types';
import { getAuthHeaders } from '../firebase/authHeaders';

interface InsightsResponse {
  days: number;
  dateRange: { from: string; to: string };
  kpis: {
    visits: number;
    uniqueVisitors: number;
    signUps: number;
    emailVerified: number;
    activeCustomers: number;
    orders: number;
    cancelledOrders: number;
  };
  funnel: Array<{
    key: string;
    count: number;
    conversionFromPrev: number;
    dropOffPercent: number;
  }>;
  newVsReturning: {
    newCustomers: number;
    returningCustomers: number;
  };
  topRestaurants: Array<{
    id: string;
    name: string;
    views: number;
    orders: number;
  }>;
  topItems: Array<{
    id: string;
    name: string;
    views: number;
    orders: number;
  }>;
  popularSearches: Array<{ term: string; count: number }>;
  noResultSearches: Array<{ term: string; count: number }>;
  peakHours: Array<{ hour: string; count: number }>;
  peakDays: Array<{ day: string; count: number }>;
  slowestRestaurants: Array<{
    merchantId: string;
    name: string;
    avgAcceptMinutes: number;
    acceptedOrdersCount: number;
  }>;
}

interface AdminCustomerInsightsPanelProps {
  lang: Language;
}

const DAY_LABELS_AR: Record<string, string> = {
  Sun: 'الأحد',
  Mon: 'الاثنين',
  Tue: 'الثلاثاء',
  Wed: 'الأربعاء',
  Thu: 'الخميس',
  Fri: 'الجمعة',
  Sat: 'السبت',
};

export const AdminCustomerInsightsPanel: React.FC<AdminCustomerInsightsPanelProps> = ({ lang }) => {
  const isArabic = lang === 'ar';
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = useCallback(async (selectedDays: 1 | 7 | 30) => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/analytics/insights?days=${selectedDays}`, { headers });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.success || !payload.insights) {
        setError(
          payload.error ||
            (isArabic
              ? 'تعذر تحميل تحليلات العملاء. تأكدي من تسجيل الدخول بحساب الإدارة.'
              : 'Could not load customer insights. Make sure you are signed in as admin.')
        );
        return;
      }
      setData(payload.insights as InsightsResponse);
    } catch {
      setError(isArabic ? 'خطأ في الاتصال بالخادم.' : 'Network error loading insights.');
    } finally {
      setLoading(false);
    }
  }, [isArabic]);

  useEffect(() => {
    void loadInsights(days);
  }, [days, loadInsights]);

  const funnelLabel = (key: string) => {
    switch (key) {
      case 'visit':
        return isArabic ? 'زيارة التطبيق' : 'App Visit';
      case 'restaurant_viewed':
        return isArabic ? 'عرض مطعم' : 'Viewed Restaurant';
      case 'add_to_cart':
        return isArabic ? 'إضافة للسلة' : 'Added to Cart';
      case 'checkout_started':
        return isArabic ? 'بدء تأكيد الطلب' : 'Started Checkout';
      case 'order_placed':
        return isArabic ? 'إتمام الطلب' : 'Order Placed';
      default:
        return key;
    }
  };

  const maxFunnel = Math.max(1, ...(data?.funnel.map((f) => f.count) || [1]));
  const maxHour = Math.max(1, ...(data?.peakHours.map((h) => h.count) || [1]));
  const maxDay = Math.max(1, ...(data?.peakDays.map((d) => d.count) || [1]));
  const totalNewRet =
    (data?.newVsReturning.newCustomers || 0) + (data?.newVsReturning.returningCustomers || 0);
  const newPct =
    totalNewRet > 0
      ? Math.round(((data?.newVsReturning.newCustomers || 0) / totalNewRet) * 100)
      : 0;
  const returningPct = totalNewRet > 0 ? 100 - newPct : 0;

  return (
    <div className="space-y-6" dir={isArabic ? 'rtl' : 'ltr'}>
      {/* Header + Date Range Switcher */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-[#1E1E1E] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#910F22]" />
            {isArabic ? 'تحليلات العملاء المباشرة (بيانات حقيقية)' : 'Customer Insights (Real Data)'}
          </h2>
          <p className="text-xs text-[#6B6661] mt-1">
            {isArabic
              ? 'إحصائيات يومية مجمّعة بدون تخزين بريد أو أرقام هواتف، مع إرسال نفس الأحداث إلى Google Analytics 4.'
              : 'Privacy-safe daily aggregated counters (zero phone/email stored) synced alongside Google Analytics 4.'}
            {data?.dateRange && (
              <span className="font-mono font-bold text-[#910F22] mx-1.5" dir="ltr">
                {data.dateRange.from} → {data.dateRange.to}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([1, 7, 30] as const).map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setDays(range)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                days === range
                  ? 'bg-[#910F22] text-white border-[#910F22] shadow-sm'
                  : 'bg-[#FAF6F0] text-[#4A4642] border-[#E7DDD0] hover:bg-white'
              }`}
            >
              {range === 1
                ? isArabic
                  ? 'اليوم'
                  : 'Today'
                : range === 7
                  ? isArabic
                    ? 'آخر 7 أيام'
                    : '7 Days'
                  : isArabic
                    ? 'آخر 30 يوماً'
                    : '30 Days'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadInsights(days)}
            disabled={loading}
            className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-white border border-[#E7DDD0] text-[#1E1E1E] hover:bg-[#FAF6F0] flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            title={isArabic ? 'تحديث' : 'Refresh'}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isArabic ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white rounded-3xl p-10 border border-[#F0EAE1] text-center text-sm font-bold text-[#6B6661]">
          {isArabic ? 'جارٍ تحميل تحليلات العملاء...' : 'Loading live customer insights...'}
        </div>
      ) : data ? (
        <>
          {/* 5 Primary KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white rounded-2xl p-4 border border-[#F0EAE1] shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-[#6B6661] mb-2">
                <span>{isArabic ? 'الزيارات' : 'Visits'}</span>
                <Eye className="w-4 h-4 text-[#910F22]" />
              </div>
              <p className="text-2xl font-black text-[#1E1E1E]">{data.kpis.visits}</p>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#F0EAE1] shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-[#6B6661] mb-2">
                <span>{isArabic ? 'الزوار الفريدون' : 'Unique Visitors'}</span>
                <Users className="w-4 h-4 text-blue-600" />
              </div>
              <p className="text-2xl font-black text-[#1E1E1E]">{data.kpis.uniqueVisitors}</p>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#F0EAE1] shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-[#6B6661] mb-2">
                <span>{isArabic ? 'التسجيلات الجديدة' : 'Sign-ups'}</span>
                <UserPlus className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-black text-[#1E1E1E]">{data.kpis.signUps}</p>
              <p className="text-[10px] text-[#6B6661] mt-0.5">
                {isArabic
                  ? `توثيق بريد: ${data.kpis.emailVerified}`
                  : `Email verified: ${data.kpis.emailVerified}`}
              </p>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#F0EAE1] shadow-sm">
              <div className="flex items-center justify-between text-xs font-bold text-[#6B6661] mb-2">
                <span>{isArabic ? 'العملاء النشطون' : 'Active Customers'}</span>
                <Activity className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-black text-[#1E1E1E]">{data.kpis.activeCustomers}</p>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#F0EAE1] shadow-sm col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#6B6661] mb-2">
                <span>{isArabic ? 'الطلبات' : 'Orders'}</span>
                <ShoppingBag className="w-4 h-4 text-[#910F22]" />
              </div>
              <p className="text-2xl font-black text-[#1E1E1E]">{data.kpis.orders}</p>
              {data.kpis.cancelledOrders > 0 && (
                <p className="text-[10px] text-red-600 font-bold mt-0.5">
                  {isArabic
                    ? `ملغاة: ${data.kpis.cancelledOrders}`
                    : `Cancelled: ${data.kpis.cancelledOrders}`}
                </p>
              )}
            </div>
          </div>

          {/* Conversion Funnel + New vs Returning */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <TrendingDown className="w-4 h-4 text-[#910F22]" />
                {isArabic
                  ? 'مسار تحويل العميل ونسبة التسرب (Funnel)'
                  : 'Customer Conversion Funnel & Drop-off'}
              </h3>
              <div className="space-y-3">
                {data.funnel.map((step, idx) => {
                  const widthPct = Math.max(4, Math.round((step.count / maxFunnel) * 100));
                  return (
                    <div key={step.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#1E1E1E]">
                          {idx + 1}. {funnelLabel(step.key)}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-[#1E1E1E]">{step.count}</span>
                          {idx > 0 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700">
                              {isArabic
                                ? `تسرب ${step.dropOffPercent}%`
                                : `${step.dropOffPercent}% drop-off`}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="w-full h-3 rounded-full bg-[#F5EFE6] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#910F22] to-[#C83E52] transition-all"
                          style={{ width: `${step.count === 0 ? 0 : widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm flex flex-col justify-between">
              <div>
                <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                  <Users className="w-4 h-4 text-emerald-600" />
                  {isArabic ? 'العملاء الجدد مقابل المتكررين' : 'New vs Returning Customers'}
                </h3>
                {totalNewRet === 0 ? (
                  <p className="text-xs text-[#6B6661] py-6 text-center">
                    {isArabic ? 'لا توجد طلبات في هذه الفترة بعد.' : 'No orders recorded in this period yet.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="w-full h-4 rounded-full bg-[#F5EFE6] overflow-hidden flex">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${newPct}%` }}
                      />
                      <div
                        className="h-full bg-[#910F22]"
                        style={{ width: `${returningPct}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                        <p className="text-[11px] font-bold text-emerald-800">
                          {isArabic ? 'عملاء جدد' : 'New'}
                        </p>
                        <p className="text-xl font-black text-emerald-900">
                          {data.newVsReturning.newCustomers}
                        </p>
                        <p className="text-[10px] font-bold text-emerald-700">{newPct}%</p>
                      </div>
                      <div className="p-3 rounded-2xl bg-[#FFF5F5] border border-[#910F22]/20">
                        <p className="text-[11px] font-bold text-[#910F22]">
                          {isArabic ? 'عملاء متكررون' : 'Returning'}
                        </p>
                        <p className="text-xl font-black text-[#910F22]">
                          {data.newVsReturning.returningCustomers}
                        </p>
                        <p className="text-[10px] font-bold text-[#910F22]/80">{returningPct}%</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-5 pt-4 border-t border-[#F0EAE1]">
                <p className="text-[11px] text-[#6B6661] leading-relaxed">
                  {isArabic
                    ? 'يُصنّف العميل كـ "متكرر" إذا أتم أكثر من طلب واحد غير ملغى على المنصة.'
                    : 'A customer is marked "Returning" when they have more than one non-cancelled order.'}
                </p>
              </div>
            </div>
          </div>

          {/* Most Viewed vs Most Ordered Restaurants & Items */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <Store className="w-4 h-4 text-[#910F22]" />
                {isArabic ? 'أكثر المطاعم مشاهدةً وطلباً' : 'Most Viewed vs Most Ordered Restaurants'}
              </h3>
              {data.topRestaurants.length === 0 ? (
                <p className="text-xs text-[#6B6661] py-6 text-center">
                  {isArabic ? 'لا توجد مشاهدات أو طلبات مسجلة بعد.' : 'No restaurant views or orders yet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-[#6B6661] border-b border-[#F0EAE1]">
                        <th className="py-2 text-start font-bold">{isArabic ? 'المطعم' : 'Restaurant'}</th>
                        <th className="py-2 text-center font-bold">{isArabic ? 'المشاهدات' : 'Views'}</th>
                        <th className="py-2 text-center font-bold">{isArabic ? 'الطلبات' : 'Orders'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F5EFE6]">
                      {data.topRestaurants.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 font-bold text-[#1E1E1E]">{r.name}</td>
                          <td className="py-2.5 text-center font-bold text-blue-700">{r.views}</td>
                          <td className="py-2.5 text-center font-black text-[#910F22]">{r.orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <UtensilsCrossed className="w-4 h-4 text-[#910F22]" />
                {isArabic ? 'أكثر الأصناف مشاهدةً وطلباً' : 'Most Viewed vs Most Ordered Items'}
              </h3>
              {data.topItems.length === 0 ? (
                <p className="text-xs text-[#6B6661] py-6 text-center">
                  {isArabic ? 'لا توجد مشاهدات أو طلبات أصناف بعد.' : 'No item views or orders yet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-[#6B6661] border-b border-[#F0EAE1]">
                        <th className="py-2 text-start font-bold">{isArabic ? 'الصنف' : 'Item'}</th>
                        <th className="py-2 text-center font-bold">{isArabic ? 'المشاهدات' : 'Views'}</th>
                        <th className="py-2 text-center font-bold">{isArabic ? 'الطلبات' : 'Orders'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F5EFE6]">
                      {data.topItems.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2.5 font-bold text-[#1E1E1E]">{it.name}</td>
                          <td className="py-2.5 text-center font-bold text-blue-700">{it.views}</td>
                          <td className="py-2.5 text-center font-black text-[#910F22]">{it.orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Popular Searches & Zero-Result Searches */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <Search className="w-4 h-4 text-emerald-600" />
                {isArabic ? 'أكثر كلمات البحث شيوعاً' : 'Popular Searches'}
              </h3>
              {data.popularSearches.length === 0 ? (
                <p className="text-xs text-[#6B6661] py-4 text-center">
                  {isArabic ? 'لا توجد عمليات بحث مسجلة في هذه الفترة.' : 'No searches recorded in this period.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.popularSearches.map((s) => (
                    <span
                      key={s.term}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF6F0] border border-[#E7DDD0] text-xs font-bold text-[#1E1E1E]"
                    >
                      <span>{s.term}</span>
                      <span className="px-1.5 py-0.5 rounded-md bg-[#910F22] text-white text-[10px] font-black">
                        {s.count}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                {isArabic ? 'عمليات بحث بدون نتائج (فرص جديدة)' : 'Searches With Zero Results'}
              </h3>
              {data.noResultSearches.length === 0 ? (
                <p className="text-xs text-[#6B6661] py-4 text-center">
                  {isArabic ? 'ممتاز — جميع عمليات البحث وجدت نتائج.' : 'Great — no zero-result searches in this period.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.noResultSearches.map((s) => (
                    <span
                      key={s.term}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900"
                    >
                      <span>{s.term}</span>
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-600 text-white text-[10px] font-black">
                        {s.count}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Peak Hours & Peak Days */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <Clock className="w-4 h-4 text-[#910F22]" />
                {isArabic ? 'ساعات الذروة (توقيت الإمارات)' : 'Peak Hours (UAE Time)'}
              </h3>
              <div className="grid grid-cols-12 gap-1 items-end h-32 pt-2" dir="ltr">
                {data.peakHours.map((h) => {
                  const pct = h.count === 0 ? 4 : Math.max(10, Math.round((h.count / maxHour) * 100));
                  return (
                    <div
                      key={h.hour}
                      className="flex flex-col items-center justify-end h-full group"
                      title={`${h.hour}: ${h.count}`}
                    >
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          h.count > 0 ? 'bg-[#910F22]' : 'bg-[#EFE9DF]'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[9px] font-mono text-[#6B6661] mt-1">
                        {h.hour.slice(0, 2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
              <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-4">
                <BarChart3 className="w-4 h-4 text-blue-600" />
                {isArabic ? 'أيام الذروة في الأسبوع' : 'Peak Days of Week'}
              </h3>
              <div className="space-y-2.5">
                {data.peakDays.map((d) => {
                  const pct = d.count === 0 ? 0 : Math.max(6, Math.round((d.count / maxDay) * 100));
                  return (
                    <div key={d.day} className="flex items-center gap-3 text-xs">
                      <span className="w-16 font-bold text-[#4A4642]">
                        {isArabic ? DAY_LABELS_AR[d.day] || d.day : d.day}
                      </span>
                      <div className="flex-1 h-3 rounded-full bg-[#F5EFE6] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-8 text-end font-black text-[#1E1E1E]">{d.count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Slowest Restaurants to Accept an Order */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#F0EAE1] shadow-sm">
            <h3 className="text-sm sm:text-base font-black text-[#1E1E1E] flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-amber-600" />
              {isArabic
                ? 'أبطأ المطاعم في قبول الطلبات (متوسط وقت القبول)'
                : 'Slowest Restaurants to Accept Orders (Avg Accept Time)'}
            </h3>
            {data.slowestRestaurants.length === 0 ? (
              <p className="text-xs text-[#6B6661] py-4 text-center">
                {isArabic
                  ? 'لا توجد بيانات كافية بعد — سيُقاس وقت الاستجابة تلقائياً بمجرد قبول المطاعم للطلبات.'
                  : 'Not enough data yet — response time is tracked automatically once restaurants accept orders.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#6B6661] border-b border-[#F0EAE1]">
                      <th className="py-2 text-start font-bold">{isArabic ? 'المطعم' : 'Restaurant'}</th>
                      <th className="py-2 text-center font-bold">
                        {isArabic ? 'متوسط وقت القبول' : 'Avg Accept Time'}
                      </th>
                      <th className="py-2 text-center font-bold">
                        {isArabic ? 'عدد الطلبات المقبولة' : 'Accepted Orders'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5EFE6]">
                    {data.slowestRestaurants.map((r) => (
                      <tr key={r.merchantId}>
                        <td className="py-2.5 font-bold text-[#1E1E1E]">{r.name}</td>
                        <td className="py-2.5 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full font-black ${
                              r.avgAcceptMinutes >= 15
                                ? 'bg-red-100 text-red-700'
                                : r.avgAcceptMinutes >= 5
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {r.avgAcceptMinutes} {isArabic ? 'دقيقة' : 'min'}
                          </span>
                        </td>
                        <td className="py-2.5 text-center font-bold text-[#4A4642]">
                          {r.acceptedOrdersCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};
