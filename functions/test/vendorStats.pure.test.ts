import { describe, expect, it } from 'vitest';
import {
  hktMonth,
  recentMonths,
  summarizeMetric,
  summarizeVendorStats,
  vendorIdAliases,
} from '../src/vendorStats.pure';

const NOW = Date.UTC(2026, 11, 11, 8, 0, 0); // 2026-12-11 16:00 HKT
const DAY = 24 * 60 * 60 * 1000;

describe('hktMonth / recentMonths', () => {
  it('buckets by Hong Kong time, not UTC', () => {
    // 2026-11-30 17:00 UTC is already 1 Dec in HKT.
    expect(hktMonth(Date.UTC(2026, 10, 30, 17, 0, 0))).toBe('2026-12');
  });
  it('returns the last N months oldest first, across a year boundary', () => {
    expect(recentMonths(Date.UTC(2027, 0, 15), 3)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('summarizeMetric', () => {
  it('counts total, last 30 days and monthly buckets', () => {
    const times = [NOW - 1 * DAY, NOW - 29 * DAY, NOW - 31 * DAY, NOW - 200 * DAY, null];
    const s = summarizeMetric({ times, timed: true }, NOW, 6);
    expect(s.total).toBe(5);
    expect(s.last30d).toBe(2);
    expect(s.monthly.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(s.monthly.find((m) => m.month === '2026-12')?.count).toBe(1);
    expect(s.monthly.find((m) => m.month === '2026-11')?.count).toBe(2);
  });
  it('ignores future timestamps for the 30-day window', () => {
    expect(summarizeMetric({ times: [NOW + DAY], timed: true }, NOW).last30d).toBe(0);
  });
  it('reports null last30d for untimed sources such as deals', () => {
    const s = summarizeMetric({ times: [null, null], timed: false }, NOW);
    expect(s.total).toBe(2);
    expect(s.last30d).toBeNull();
    expect(s.monthly.every((m) => m.count === 0)).toBe(true);
  });
});

describe('summarizeVendorStats', () => {
  it('fills every metric even when inputs are missing', () => {
    const out = summarizeVendorStats({} as never, NOW);
    expect(Object.keys(out).sort()).toEqual(
      ['contactClicks', 'deals', 'inquiries', 'portfolioViews', 'profileViews', 'quotes', 'saves'],
    );
    expect(out.saves.total).toBe(0);
  });
});

describe('vendorIdAliases', () => {
  it('keeps uid first, adds claimed slugs, drops blanks and duplicates', () => {
    expect(vendorIdAliases('uid1', ['slug-a', '', null, 'uid1', 42, undefined])).toEqual(['uid1', 'slug-a', '42']);
  });
  it('caps at 10 ids for Firestore in-queries', () => {
    expect(vendorIdAliases('u', Array.from({ length: 20 }, (_, i) => `s${i}`))).toHaveLength(10);
  });
});
