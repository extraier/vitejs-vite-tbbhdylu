/**
 * Wedding-day rules (scenarios 17–20).
 *
 * Runs only when FIRESTORE_RULES_TEST=1, same gate as
 * firestore.rules.test.ts. Project id is local to the emulator.
 */
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  setDoc,
  updateDoc,
  setLogLevel,
  Timestamp,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { alreadyCheckedInCopy } from '../../src/lib/receptionCheckIn.js';

const PROJECT_ID = 'savetheday-wedding-day-rules';
const APP = 'savetheday-production';
const skipEmulator = process.env.FIRESTORE_RULES_TEST !== '1';

const owner = 'wd-rule-owner';
const partner = 'wd-rule-partner';
const eventId = 'wd-rule-event';
const helperUid = 'wd-rule-helper';
const revokedUid = 'wd-rule-revoked';
const guestUid = 'wd-rule-guest';
const base = `artifacts/${APP}/users/${owner}/events/${eventId}`;
const token = 'wedding-day-rules-token';

let env: RulesTestEnvironment;

function readRules(): string {
  return readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8');
}

if (!skipEmulator) setLogLevel('error');

beforeAll(async () => {
  if (skipEmulator) return;
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readRules() },
  });
});

afterAll(async () => {
  if (skipEmulator) return;
  await env.cleanup();
});

beforeEach(async () => {
  if (skipEmulator) return;
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `artifacts/${APP}/users/${owner}/events/${eventId}`), {
      name: '規則測試婚禮',
      coOwners: [partner],
    });
    await setDoc(doc(db, `artifacts/${APP}/users/${owner}/coOwners/${partner}`), {
      status: 'active',
    });
    await setDoc(doc(db, `artifacts/${APP}/users/${owner}/helpers/${helperUid}`), {
      status: 'active',
      eventId,
      helperUid,
      perms: { canScan: true, canViewGuestList: false, canViewGiftAmount: false },
    });
    await setDoc(doc(db, `artifacts/${APP}/users/${owner}/helpers/${revokedUid}`), {
      status: 'revoked',
      eventId,
      helperUid: revokedUid,
      perms: { canScan: true, canViewGuestList: true },
    });
    await setDoc(doc(db, `${base}/guests/g-1`), {
      guestId: 'G0001',
      name: '陳小明',
      phone: '+85290000001',
      tableNumber: '主家1',
      hasAttended: false,
    });
    await setDoc(doc(db, `${base}/guests/g-2`), {
      guestId: 'G0002',
      name: '李小美',
      tableNumber: 'T04',
      hasAttended: false,
    });
    await setDoc(doc(db, `${base}/guestDirectory/g-1`), {
      guestId: 'G0001',
      name: '陳小明',
      tableNumber: '主家1',
      hasAttended: false,
    });
    await setDoc(doc(db, `${base}/guestGifts/g-1`), {
      giftAmount: 800,
      hasGifted: true,
    });
    await setDoc(doc(db, `${base}/guestGifts/g-2`), {
      giftAmount: 1500,
      hasGifted: true,
    });
    await setDoc(doc(db, `${base}/redPackets/payme`), {
      provider: 'payme',
      label: 'PayMe',
      qrUrl: 'https://example.test/payme',
    });
    await setDoc(doc(db, `${base}/payments/p-1`), {
      guestId: 'G0002',
      amount: 1500,
    });
    await setDoc(doc(db, `artifacts/${APP}/users/${owner}/guestLinks/${guestUid}`), {
      ownerUid: owner,
      eventId,
      guestId: 'G0001',
      guestDocId: 'g-1',
      redeemedByUid: guestUid,
      expiresAt: Timestamp.fromMillis(Date.now() + 60 * 60_000),
      revoked: false,
    });
    const expiresAt = Date.now() + 60 * 60_000;
    await setDoc(doc(db, `artifacts/${APP}/seatingPublishers/${token}`), {
      ownerUid: owner,
      eventId,
      expiresAt,
    });
    await setDoc(doc(db, `artifacts/${APP}/publicSeating/${token}`), {
      eventId,
      expiresAt,
      canvas: { width: 100, height: 100 },
      tables: [{ id: 'table-01', label: '主家1' }],
    });
    await setDoc(doc(db, `artifacts/${APP}/findSeatAssignments/${token}`), { expiresAt });
    await setDoc(doc(db, `artifacts/${APP}/findSeatAssignments/${token}/rows/g-1`), {
      name: '陳小明',
      tableId: 'table-01',
      tableLabel: '主家1',
    });
    await setDoc(doc(db, `artifacts/${APP}/findSeatAssignments/${token}/rows/g-2`), {
      name: '李小美',
      tableId: 'table-04',
      tableLabel: 'T04',
    });
  });
});

describe.skipIf(skipEmulator)('wedding day rules 17 — guest isolation', () => {
  it('a guest cannot read another guest, their gift, or the guest list', async () => {
    const guest = env.authenticatedContext(guestUid).firestore();
    await assertSucceeds(getDoc(doc(guest, `${base}/guests/g-1`)));
    await assertFails(getDoc(doc(guest, `${base}/guests/g-2`)));
    await assertFails(getDocs(collection(guest, `${base}/guests`)));
    await assertSucceeds(getDoc(doc(guest, `${base}/guestGifts/g-1`)));
    await assertFails(getDoc(doc(guest, `${base}/guestGifts/g-2`)));
    await assertFails(getDocs(collection(guest, `${base}/guestGifts`)));
    await assertFails(getDocs(collection(guest, `${base}/guestDirectory`)));
    await assertFails(getDoc(doc(guest, `${base}/payments/p-1`)));
  });

  it('a guest can read the couple payment QR and cannot write a gift', async () => {
    const guest = env.authenticatedContext(guestUid).firestore();
    await assertSucceeds(getDoc(doc(guest, `${base}/redPackets/payme`)));
    await assertFails(updateDoc(doc(guest, `${base}/guestGifts/g-1`), { giftAmount: 1 }));
    await assertFails(updateDoc(doc(guest, `${base}/guests/g-1`), { hasAttended: true }));
  });
});

describe.skipIf(skipEmulator)('wedding day rules 18 — find-seat exposure', () => {
  it('a token can open one chart and cannot list every chart', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(anon, `artifacts/${APP}/publicSeating/${token}`)));
    await assertFails(getDocs(collection(anon, `artifacts/${APP}/publicSeating`)));
  });

  it('WD-08 a find-seat token cannot list or open name rows', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(anon, `artifacts/${APP}/findSeatAssignments/${token}/rows`)));
    await assertFails(getDoc(doc(anon, `artifacts/${APP}/findSeatAssignments/${token}/rows/g-1`)));
    await assertSucceeds(getDoc(doc(anon, `artifacts/${APP}/publicSeating/${token}`)));
  });
});

describe.skipIf(skipEmulator)('wedding day rules 19 — helper reception', () => {
  it('a scan helper can check in and read the directory, not gifts', async () => {
    const helper = env.authenticatedContext(helperUid).firestore();
    const directory = await getDoc(doc(helper, `${base}/guestDirectory/g-1`));
    expect(directory.data()).toEqual({
      guestId: 'G0001',
      name: '陳小明',
      tableNumber: '主家1',
      hasAttended: false,
    });
    expect(directory.data()).not.toHaveProperty('phone');
    expect(directory.data()).not.toHaveProperty('email');
    expect(directory.data()).not.toHaveProperty('notes');
    await assertSucceeds(getDocs(collection(helper, `${base}/guestDirectory`)));
    await assertFails(getDocs(collection(helper, `${base}/guests`)));
    await assertFails(getDoc(doc(helper, `${base}/guestGifts/g-1`)));
    await assertSucceeds(updateDoc(doc(helper, `${base}/guests/g-1`), {
      hasAttended: true,
      lastScannedBy: helperUid,
      lastScannedAt: Date.now(),
    }));
    await assertFails(updateDoc(doc(helper, `${base}/guests/g-1`), { giftAmount: 800 }));
    await assertFails(updateDoc(doc(helper, `${base}/guestGifts/g-1`), { giftAmount: 1 }));
    await assertFails(updateDoc(doc(helper, `${base}/redPackets/payme`), { label: 'stolen' }));
    await assertSucceeds(setDoc(doc(helper, `${base}/scanLog/g-1`), {
      guestId: 'G0001',
      guestDocId: 'g-1',
      helperUid,
      scannedAt: Date.now(),
    }));
    const scan = await getDoc(doc(helper, `${base}/scanLog/g-1`));
    expect(scan.data()?.guestId).toBe('G0001');
    const guest = env.authenticatedContext(guestUid).firestore();
    await assertFails(getDoc(doc(guest, `${base}/scanLog/g-1`)));
  });

  it('a revoked helper cannot check in', async () => {
    const helper = env.authenticatedContext(revokedUid).firestore();
    await assertFails(updateDoc(doc(helper, `${base}/guests/g-1`), {
      hasAttended: true,
      lastScannedBy: revokedUid,
      lastScannedAt: Date.now(),
    }));
    await assertFails(getDocs(collection(helper, `${base}/guestDirectory`)));
    await assertFails(setDoc(doc(helper, `${base}/scanLog/g-1`), {
      guestId: 'G0001',
      guestDocId: 'g-1',
      helperUid: revokedUid,
      scannedAt: Date.now(),
    }));
  });

  it('the couple reception desk can record a scan', async () => {
    const desk = env.authenticatedContext(owner).firestore();
    await assertSucceeds(setDoc(doc(desk, `${base}/scanLog/g-1`), {
      guestId: 'G0001',
      guestDocId: 'g-1',
      helperUid: owner,
      scannedAt: Date.now(),
    }));
    const co = env.authenticatedContext(partner).firestore();
    await assertSucceeds(setDoc(doc(co, `${base}/scanLog/g-2`), {
      guestId: 'G0002',
      guestDocId: 'g-2',
      helperUid: partner,
      scannedAt: Date.now(),
    }));
  });

  it('WD-05 two helpers within one race leave one scan log', async () => {
    const secondUid = 'wd-rule-helper-2';
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `artifacts/${APP}/users/${owner}/helpers/${secondUid}`), {
        status: 'active',
        eventId,
        helperUid: secondUid,
        perms: { canScan: true },
      });
    });
    const first = env.authenticatedContext(helperUid).firestore();
    const second = env.authenticatedContext(secondUid).firestore();
    async function checkIn(db: ReturnType<typeof first>, uid: string, helperName: string) {
      const logRef = doc(db, `${base}/scanLog/g-2`);
      return runTransaction(db, async (tx) => {
        const logSnap = await tx.get(logRef);
        if (logSnap.exists()) {
          const data = logSnap.data() || {};
          return {
            already: true,
            message: alreadyCheckedInCopy({
              helperName: data.helperName,
              scannedAt: data.scannedAt,
            }),
          };
        }
        const now = Date.now();
        tx.set(logRef, {
          guestId: 'G0002',
          guestDocId: 'g-2',
          guestName: '李小美',
          helperUid: uid,
          helperName,
          eventId,
          scannedAt: now,
          tableLabel: 'T04',
        });
        return { already: false as const, scannedAt: now };
      });
    }
    async function checkInOrAlready(db: ReturnType<typeof first>, uid: string, helperName: string) {
      try {
        const result = await checkIn(db, uid, helperName);
        if (!result.already) {
          await updateDoc(doc(db, `${base}/guests/g-2`), {
            hasAttended: true,
            lastScannedBy: uid,
            lastScannedByName: helperName,
            lastScannedAt: result.scannedAt,
          });
        }
        return result;
      } catch (err) {
        const code = String((err as { code?: string })?.code || '');
        if (!code.includes('permission-denied')) throw err;
        const snap = await getDoc(doc(db, `${base}/scanLog/g-2`));
        if (!snap.exists()) throw err;
        return {
          already: true,
          message: alreadyCheckedInCopy({
            helperName: snap.data()?.helperName,
            scannedAt: snap.data()?.scannedAt,
          }),
        };
      }
    }
    const [left, right] = await Promise.all([
      checkInOrAlready(first, helperUid, '接待一'),
      checkInOrAlready(second, secondUid, '接待二'),
    ]);
    const outcomes = [left, right];
    expect(outcomes.filter((item) => item.already).length).toBe(1);
    expect(outcomes.filter((item) => !item.already).length).toBe(1);
    const already = outcomes.find((item) => item.already);
    expect(already?.message).toMatch(/已報到 ✓ 由 接待/);
    const logs = await getDocs(collection(first, `${base}/scanLog`));
    const forGuest = logs.docs.filter((row) => row.id === 'g-2' || row.data().guestDocId === 'g-2');
    expect(forGuest).toHaveLength(1);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const guestRow = await getDoc(doc(ctx.firestore(), `${base}/guests/g-2`));
      expect(guestRow.data()?.hasAttended).toBe(true);
    });
  });
});

describe.skipIf(skipEmulator)('wedding day rules 20 — open partner questions', () => {
  it('WD-20a a co-owner can revoke a helper doc directly', async () => {
    const co = env.authenticatedContext(partner).firestore();
    await assertSucceeds(updateDoc(
      doc(co, `artifacts/${APP}/users/${owner}/helpers/${helperUid}`),
      { status: 'revoked' },
    ));
    await env.withSecurityRulesDisabled(async (ctx) => {
      const snap = await getDoc(doc(ctx.firestore(), `artifacts/${APP}/users/${owner}/helpers/${helperUid}`));
      expect(snap.data()?.status).toBe('revoked');
    });
  });

  it('WD-20b a co-owner cannot edit the event doc', async () => {
    const co = env.authenticatedContext(partner).firestore();
    await assertFails(updateDoc(doc(co, `artifacts/${APP}/users/${owner}/events/${eventId}`), {
      name: '另一半改名',
    }));
    const desk = env.authenticatedContext(owner).firestore();
    await assertSucceeds(updateDoc(doc(desk, `artifacts/${APP}/users/${owner}/events/${eventId}`), {
      name: '主人改名',
    }));
  });

  it('WD-20c a helper cannot create a second helper doc, and one uid is one doc', async () => {
    const helper = env.authenticatedContext(helperUid).firestore();
    await assertFails(setDoc(doc(helper, `artifacts/${APP}/users/${owner}/helpers/someone-else`), {
      status: 'active',
      eventId: 'another-event',
      perms: { canScan: true },
    }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      const ref = doc(ctx.firestore(), `artifacts/${APP}/users/${owner}/helpers/${helperUid}`);
      await setDoc(ref, { status: 'active', eventId: 'second-event', perms: { canScan: true } });
      const snap = await getDoc(ref);
      expect(snap.data()?.eventId).toBe('second-event');
    });
  });
});
