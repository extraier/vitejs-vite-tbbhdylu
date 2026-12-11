// vendorStats.ts — getMyVendorStats callable for the vendor-facing
// 商戶數據 panel (views, saves, inquiries, quotes, deals).
//
// Counts only: no couple names, uids or messages ever leave this
// function. Sources:
//   profileViews / contactClicks  /vendor_events (type view / click)
//   portfolioViews                /vendorImageViews (vendorSlug)
//   saves                         collectionGroup favorites (vendorId), couple shortlists
//   inquiries                     artifacts/{app}/vendorInquiries (chat threads) + legacy /vendorInquiries
//   quotes                        /proposals (vendorUid)
//   deals                         collectionGroup tasks assigned to the vendor and
//                                 marked 已確認（已付款） by the couple (isCompleted)
//
// Results are cached for 15 minutes in /vendorStatsCache/{uid}
// (server-only; rules deny clients) so repeated opens stay cheap.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, Timestamp, type Query } from 'firebase-admin/firestore';
import {
  summarizeVendorStats,
  vendorIdAliases,
  type MetricInput,
  type VendorStatMetric,
} from './vendorStats.pure';

const APP_ID = 'savetheday-production';
const CACHE_TTL_MS = 15 * 60 * 1000;

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

async function times(q: Query, field: string): Promise<Array<number | null>> {
  const snap = await q.select(field).get();
  return snap.docs.map((d) => toMillis(d.get(field)));
}

export const getMyVendorStats = onCall(
  { cors: true, region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const isAdmin = req.auth.token.admin === true;
    const requested = typeof req.data?.vendorUid === 'string' ? req.data.vendorUid.trim() : '';
    const uid = isAdmin && requested ? requested : req.auth.uid;
    const refresh = req.data?.refresh === true;

    const db = getFirestore();
    const vendorSnap = await db.collection('vendors').doc(uid).get();
    if (!vendorSnap.exists) {
      throw new HttpsError('failed-precondition', '未搵到商戶檔案。');
    }

    const cacheRef = db.collection('vendorStatsCache').doc(uid);
    const now = Date.now();
    if (!refresh) {
      const cached = await cacheRef.get();
      const at = toMillis(cached.get('computedAt'));
      if (cached.exists && at && now - at < CACHE_TTL_MS) {
        return { ...(cached.get('payload') as object), cached: true };
      }
    }

    const claimed = await db.collection('vendors').where('claimedByUid', '==', uid).select().get();
    const ids = vendorIdAliases(uid, [vendorSnap.get('originalSlug'), ...claimed.docs.map((d) => d.id)]);

    const unavailable: VendorStatMetric[] = [];
    const inputs = {} as Record<VendorStatMetric, MetricInput>;
    const run = async (metric: VendorStatMetric, timed: boolean, fn: () => Promise<Array<number | null>>) => {
      try {
        inputs[metric] = { times: await fn(), timed };
      } catch (err) {
        console.warn(`getMyVendorStats ${metric} failed:`, (err as Error)?.message);
        unavailable.push(metric);
        inputs[metric] = { times: [], timed };
      }
    };

    const events = db
      .collection('vendor_events')
      .where('vendorId', 'in', ids)
      .select('type', 'timestamp')
      .get()
      .then((snap) => snap.docs);
    events.catch(() => undefined); // surfaced per metric via run()

    await Promise.all([
      run('profileViews', true, async () =>
        (await events).filter((d) => d.get('type') === 'view').map((d) => toMillis(d.get('timestamp'))),
      ),
      run('contactClicks', true, async () =>
        (await events).filter((d) => d.get('type') === 'click').map((d) => toMillis(d.get('timestamp'))),
      ),
      run('portfolioViews', true, () =>
        times(db.collection('vendorImageViews').where('vendorSlug', 'in', ids), 'createdAt'),
      ),
      run('saves', true, async () => {
        const snap = await db.collectionGroup('favorites').where('vendorId', 'in', ids).select('createdAt').get();
        return snap.docs
          .filter((d) => d.ref.path.startsWith(`artifacts/${APP_ID}/users/`))
          .map((d) => toMillis(d.get('createdAt')));
      }),
      run('inquiries', true, async () => {
        const [threads, legacy] = await Promise.all([
          times(db.collection(`artifacts/${APP_ID}/vendorInquiries`).where('vendorUid', '==', uid), 'createdAt'),
          times(db.collection('vendorInquiries').where('vendorSlug', 'in', ids), 'createdAt'),
        ]);
        return [...threads, ...legacy];
      }),
      run('quotes', true, () => times(db.collection('proposals').where('vendorUid', '==', uid), 'createdAt')),
      run('deals', false, async () => {
        const snap = await db.collectionGroup('tasks').where('assignedVendorUid', '==', uid).select('isCompleted').get();
        return snap.docs
          .filter((d) => d.ref.path.startsWith(`artifacts/${APP_ID}/users/`) && d.get('isCompleted') === true)
          .map(() => null);
      }),
    ]);

    const payload = {
      generatedAt: now,
      metrics: summarizeVendorStats(inputs, now),
      unavailable: unavailable.sort(),
    };
    try {
      await cacheRef.set({ computedAt: Timestamp.fromMillis(now), payload });
    } catch (err) {
      console.warn('getMyVendorStats cache write failed:', (err as Error)?.message);
    }
    return { ...payload, cached: false };
  },
);
