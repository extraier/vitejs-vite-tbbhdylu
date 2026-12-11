// VendorStatsPanel — vendor-facing 商戶數據: profile + portfolio views,
// contact clicks, saves, inquiries, quotes and deals. Data comes from
// the getMyVendorStats callable (counts only, cached 15 min server-side).
import { useCallback, useEffect, useState } from 'react';
import {
  Eye,
  Image as ImageIcon,
  MousePointerClick,
  Heart,
  MessageCircle,
  FileText,
  Handshake,
  Loader2,
  RefreshCw,
  BarChart3,
} from 'lucide-react';
import { fetchMyVendorStats } from '../lib/vendorStats';

export const VENDOR_STAT_CARDS = [
  { key: 'profileViews', label: '檔案瀏覽', Icon: Eye, tone: 'text-sky-600 bg-sky-50' },
  { key: 'portfolioViews', label: '作品集瀏覽', Icon: ImageIcon, tone: 'text-emerald-600 bg-emerald-50' },
  { key: 'contactClicks', label: '聯絡點擊', Icon: MousePointerClick, tone: 'text-indigo-600 bg-indigo-50' },
  { key: 'saves', label: '被收藏', Icon: Heart, tone: 'text-pink-600 bg-pink-50' },
  { key: 'inquiries', label: '收到查詢', Icon: MessageCircle, tone: 'text-amber-600 bg-amber-50' },
  { key: 'quotes', label: '已報價', Icon: FileText, tone: 'text-violet-600 bg-violet-50' },
  { key: 'deals', label: '成交', Icon: Handshake, tone: 'text-rose-600 bg-rose-50' },
];

function formatTime(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('zh-HK', {
    timeZone: 'Asia/Hong_Kong',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function VendorStatsPanel({ loader = fetchMyVendorStats }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError('');
      try {
        setStats(await loader({ refresh }));
      } catch (err) {
        setError(err?.message || '暫時未能載入商戶數據');
      } finally {
        setLoading(false);
      }
    },
    [loader],
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const unavailable = new Set(stats?.unavailable || []);

  return (
    <section aria-label="商戶數據" className="mb-6 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center">
            <BarChart3 className="w-4 h-4 text-slate-700" />
          </span>
          <div>
            <h2 className="font-black text-slate-800">商戶數據</h2>
            <p className="text-xs text-slate-500">近 30 日 · 累計（只計數字，唔顯示新人資料）</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={loading}
          aria-label="重新整理商戶數據"
          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 mb-3">
          {error}
        </p>
      )}

      {!stats && loading && <p className="text-sm text-slate-500">載入中…</p>}

      {stats && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {VENDOR_STAT_CARDS.map(({ key, label, Icon, tone }) => {
              const m = stats.metrics?.[key];
              const missing = unavailable.has(key) || !m;
              const headline = missing ? '—' : m.last30d ?? m.total;
              return (
                <div key={key} data-testid={`vendor-stat-${key}`} className="rounded-xl border border-slate-100 p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${tone}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold text-slate-600">{label}</span>
                  </div>
                  <div className="text-2xl font-black text-slate-900">{headline}</div>
                  <div className="text-[11px] text-slate-500">
                    {missing ? '暫時未有數據' : m.last30d === null ? '累計' : `近 30 日 · 累計 ${m.total}`}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400 mt-3">
            成交 = 新人將指派畀你嘅籌備任務標記為「已確認（已付款）」。更新時間 {formatTime(stats.generatedAt)}
          </p>
        </>
      )}
    </section>
  );
}
