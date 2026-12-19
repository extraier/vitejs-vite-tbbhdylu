import { useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Gift, Minus, Plus, Search } from 'lucide-react';
import {
  allocation,
  expiryState,
  formatHkd,
  formFromPlan,
  MAX_QTY_PER_GUEST,
  planFromForm,
  qtyOf,
  suggestedNeed,
} from '../../lib/cakeCardPlan';

const field = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 tabular-nums';

/**
 * 餅卡: work out the purchase, save it as one budget line, and track how
 * many cards each guest household gets.
 */
export function CakeCardPlanner({ guests = [], task = null, canEdit = false, onSavePlan, onSetQty, onSetAllQty }) {
  const saved = task?.cakeCardPlan || null;
  const [form, setForm] = useState(() => formFromPlan(saved, suggestedNeed(guests)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const { households, cards } = allocation(guests);
  const preview = useMemo(() => planFromForm(form), [form]);
  const have = saved?.vouchers ?? 0;
  const expiry = expiryState(saved?.expiryDate);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map();
    for (const g of guests) {
      if (q && !String(g.name || '').toLowerCase().includes(q)) continue;
      const key = g.group || '未分組';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(g);
    }
    return [...map.entries()];
  }, [guests, query]);

  async function save() {
    const { plan, error: err } = planFromForm(form);
    if (err) { setError(err); return; }
    setError('');
    setBusy(true);
    try {
      await onSavePlan(plan);
    } catch {
      setError('儲存唔到，請檢查網絡再試。');
    } finally {
      setBusy(false);
    }
  }

  async function bulk(qty) {
    setBusy(true);
    try { await onSetAllQty(qty); } finally { setBusy(false); }
  }

  return (
    <section className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 mb-8" aria-labelledby="cake-title" data-testid="cake-card-planner">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cake-title" className="text-xl font-bold text-slate-800 flex items-center gap-2">
          <Gift className="w-6 h-6 text-rose-500" aria-hidden="true" /> 餅卡
        </h2>
        <a href="/cake-cards" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm font-bold text-rose-700 underline underline-offset-4">
          比較唔同品牌 <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

      {expiry.state === 'soon' && (
        <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          {expiry.days === 0 ? '餅卡今日到期，記得派晒或者換餅。' : `餅卡仲有 ${expiry.days} 日到期（${saved.expiryDate}），記得派晒或者換餅。`}
        </p>
      )}
      {expiry.state === 'expired' && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm font-bold text-rose-800">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          餅卡已經喺 {saved.expiryDate} 到期。
        </p>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-bold text-slate-700">買幾多、幾錢</h3>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-xs text-slate-600">品牌或餅卡名稱<input className={field} value={form.brand} maxLength={40} onChange={set('brand')} disabled={!canEdit} /></label>
            <label className="text-xs text-slate-600">每張面值（HK$）<input className={field} inputMode="decimal" value={form.face} onChange={set('face')} disabled={!canEdit} /></label>
            <label className="text-xs text-slate-600">每張實際售價（HK$）<input className={field} inputMode="decimal" value={form.price} onChange={set('price')} disabled={!canEdit} /></label>
            <label className="text-xs text-slate-600">買幾多張…<input className={field} inputMode="numeric" placeholder="冇就留空" value={form.buy} onChange={set('buy')} disabled={!canEdit} /></label>
            <label className="text-xs text-slate-600">…送幾多張<input className={field} inputMode="numeric" placeholder="冇就留空" value={form.free} onChange={set('free')} disabled={!canEdit} /></label>
            <label className="text-xs text-slate-600">
              要幾多張
              <input className={field} inputMode="numeric" value={form.need} onChange={set('need')} disabled={!canEdit} />
            </label>
            <label className="text-xs text-slate-600">餅卡到期日<input type="date" className={field} value={form.expiry} onChange={set('expiry')} disabled={!canEdit} /></label>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setForm((f) => ({ ...f, need: String(suggestedNeed(guests)) }))} className="mt-2 text-sm font-bold text-rose-700 underline underline-offset-4">
              {cards > 0 ? `用已分配嘅 ${cards} 張` : `用賓客名單：${guests.length} 戶，每戶一張`}
            </button>
          )}

          {preview.plan && (
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3" data-testid="cake-quote">
              <div><dt className="text-xs text-slate-500">要買</dt><dd className="font-bold tabular-nums">{preview.plan.paid} 張</dd></div>
              <div><dt className="text-xs text-slate-500">送</dt><dd className="font-bold tabular-nums">{preview.plan.freeCards} 張</dd></div>
              <div><dt className="text-xs text-slate-500">到手</dt><dd className="font-bold tabular-nums">{preview.plan.vouchers} 張</dd></div>
              <div><dt className="text-xs text-slate-500">實付</dt><dd className="font-bold tabular-nums">{formatHkd(preview.plan.payableCents)}</dd></div>
              <div><dt className="text-xs text-slate-500">平均每張</dt><dd className="font-bold tabular-nums">{formatHkd(preview.plan.averageCents)}</dd></div>
            </dl>
          )}
          {error && <p role="alert" className="mt-2 text-sm font-bold text-rose-700">{error}</p>}
          {canEdit && (
            <button type="button" onClick={save} disabled={busy} className="mt-3 min-h-[44px] rounded-full bg-slate-900 px-6 text-sm font-bold text-white disabled:opacity-50">
              {saved ? '更新預算' : '存入預算'}
            </button>
          )}
          {saved && (
            <p className="mt-2 text-xs text-slate-600">
              預算已計：{saved.brand} {saved.vouchers} 張，{formatHkd(saved.payableCents)}。再儲存會更新同一項，唔會重複計。
            </p>
          )}
        </div>

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-700">派餅卡名單</h3>
            <p className="text-sm tabular-nums text-slate-700" data-testid="cake-allocation">
              {households} 戶 · 已分配 <strong>{cards}</strong>{have > 0 ? ` / 到手 ${have}` : ''} 張
            </p>
          </div>
          {have > 0 && cards > have && (
            <p role="status" className="mt-1 text-sm font-bold text-rose-700">分配多過到手 {cards - have} 張，要加買或者減少分配。</p>
          )}
          {guests.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">未有賓客。喺嘉賓名單加咗人之後，呢度就可以揀邊個派餅卡。</p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="relative flex-1 min-w-[10rem]">
                  <span className="sr-only">搵賓客</span>
                  <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400" aria-hidden="true" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搵賓客" className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm" />
                </label>
                {canEdit && (
                  <>
                    <button type="button" disabled={busy} onClick={() => bulk(1)} className="min-h-[40px] rounded-full border border-slate-300 px-3 text-sm font-bold text-slate-700 disabled:opacity-50">全部每戶一張</button>
                    <button type="button" disabled={busy} onClick={() => bulk(0)} className="min-h-[40px] rounded-full border border-slate-300 px-3 text-sm font-bold text-slate-700 disabled:opacity-50">全部清除</button>
                  </>
                )}
              </div>
              <div className="mt-3 max-h-[28rem] overflow-y-auto rounded-xl border border-slate-200">
                {groups.map(([group, list]) => (
                  <div key={group}>
                    <p className="sticky top-0 bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{group}</p>
                    <ul>
                      {list.map((g) => {
                        const q = qtyOf(g);
                        return (
                          <li key={g.id} className="flex items-center gap-3 border-t border-slate-100 px-3 py-2">
                            <label className="flex flex-1 items-center gap-2 text-sm text-slate-800">
                              <input
                                type="checkbox"
                                className="h-5 w-5 accent-rose-600"
                                checked={q > 0}
                                disabled={!canEdit}
                                onChange={(e) => onSetQty(g.id, e.target.checked ? 1 : 0)}
                              />
                              <span>{g.name || '未命名'}</span>
                              {g.headCount > 1 && <span className="text-xs text-slate-500">（{g.headCount} 位）</span>}
                            </label>
                            {q > 0 && (
                              <span className="flex items-center gap-1">
                                <button type="button" aria-label={`${g.name} 少一張`} disabled={!canEdit} onClick={() => onSetQty(g.id, q - 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40">
                                  <Minus className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <span className="w-7 text-center text-sm font-bold tabular-nums" aria-label={`${g.name} ${q} 張`}>{q}</span>
                                <button type="button" aria-label={`${g.name} 多一張`} disabled={!canEdit || q >= MAX_QTY_PER_GUEST} onClick={() => onSetQty(g.id, q + 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40">
                                  <Plus className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
