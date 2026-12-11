// vendorStats.pure.ts — pure aggregation for the vendor-facing 商戶數據
// panel. The callable in vendorStats.ts collects raw timestamps per
// metric (counts only, never couple identities) and this module turns
// them into { last30d, total, monthly } so it can be unit-tested
// without Firestore.

export const VENDOR_STAT_METRICS = [
  'profileViews',
  'contactClicks',
  'portfolioViews',
  'saves',
  'inquiries',
  'quotes',
  'deals',
] as const;

export type VendorStatMetric = (typeof VENDOR_STAT_METRICS)[number];

export interface MetricSummary {
  total: number;
  /** null when the source has no timestamps (e.g. deals). */
  last30d: number | null;
  /** Oldest → newest, `months` entries keyed YYYY-MM in HKT. */
  monthly: Array<{ month: string; count: number }>;
}

export type MetricInput = { times: Array<number | null>; timed: boolean };

const DAY_MS = 24 * 60 * 60 * 1000;
const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;

/** YYYY-MM of a millisecond timestamp, in Hong Kong time. */
export function hktMonth(ms: number): string {
  const d = new Date(ms + HKT_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The last `count` HKT months ending with the month of `nowMs`. */
export function recentMonths(nowMs: number, count: number): string[] {
  const d = new Date(nowMs + HKT_OFFSET_MS);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth(); // 0-based
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.unshift(`${y}-${String(m + 1).padStart(2, '0')}`);
    m -= 1;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
  }
  return out;
}

export function summarizeMetric(input: MetricInput, nowMs: number, months = 6): MetricSummary {
  const keys = recentMonths(nowMs, months);
  const buckets = new Map(keys.map((k) => [k, 0]));
  let last30d = 0;
  for (const t of input.times) {
    if (typeof t !== 'number' || !Number.isFinite(t)) continue;
    if (t <= nowMs && nowMs - t <= 30 * DAY_MS) last30d += 1;
    const k = hktMonth(t);
    if (buckets.has(k)) buckets.set(k, (buckets.get(k) || 0) + 1);
  }
  return {
    total: input.times.length,
    last30d: input.timed ? last30d : null,
    monthly: keys.map((month) => ({ month, count: input.timed ? buckets.get(month) || 0 : 0 })),
  };
}

export function summarizeVendorStats(
  inputs: Record<VendorStatMetric, MetricInput>,
  nowMs: number,
  months = 6,
): Record<VendorStatMetric, MetricSummary> {
  const out = {} as Record<VendorStatMetric, MetricSummary>;
  for (const metric of VENDOR_STAT_METRICS) {
    out[metric] = summarizeMetric(inputs[metric] || { times: [], timed: true }, nowMs, months);
  }
  return out;
}

/** Vendor doc ids that may hold this vendor's history: the uid plus any
 *  seeded slug they claimed. Deduped, non-empty, max 10 (Firestore `in`). */
export function vendorIdAliases(uid: string, extra: Array<unknown>): string[] {
  const ids = [uid, ...extra]
    .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
    .map((v) => String(v).trim())
    .filter(Boolean);
  return Array.from(new Set(ids)).slice(0, 10);
}
