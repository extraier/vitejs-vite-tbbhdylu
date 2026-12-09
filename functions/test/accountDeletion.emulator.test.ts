/**
 * Runs only when the Firestore emulator is already pointed at
 * demo-savetheday-wedding. It never touches savetheday-2377a.
 *
 *   firebase emulators:exec --only firestore --project demo-savetheday-wedding \
 *     "cd functions && npx vitest run --no-coverage test/accountDeletion.emulator.test.ts"
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { executeAccountDeletion } from '../src/accountDeletion';
import { CO_OWNER_BLOCK_MESSAGE } from '../src/accountDeletion.pure';

const RUN = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const PROJECT = 'demo-savetheday-wedding';
const APP = 'savetheday-production';

describe.skipIf(!RUN)('deleteAccount on the Firestore emulator', () => {
  let db: Firestore;

  beforeAll(() => {
    process.env.GCLOUD_PROJECT = PROJECT;
    if (getApps().length === 0) initializeApp({ projectId: PROJECT });
    db = getFirestore();
    const host = process.env.FIRESTORE_EMULATOR_HOST || '';
    if (!host.includes('127.0.0.1') && !host.includes('localhost')) {
      throw new Error(`Refusing to run against ${host}`);
    }
  });

  afterAll(async () => {
    if (db) await db.terminate();
  });

  it('rejects a wrong confirm before deleting anything', async () => {
    const deletedAuth: string[] = [];
    await expect(executeAccountDeletion({
      uid: 'nobody',
      email: 'nobody@example.com',
      confirm: 'delete',
      db,
      deleteAuthUser: async (uid) => { deletedAuth.push(uid); },
      deleteStoragePrefix: async () => undefined,
    })).rejects.toThrow('請輸入「刪除」確認。');
    expect(deletedAuth).toEqual([]);
  });

  it('deletes this account and leaves the other owner wedding', async () => {
    const ownerA = 'owner-a';
    const uid = 'uid-b';
    const eventA = db.doc(`artifacts/${APP}/users/${ownerA}/events/wedding-a`);
    const eventB = db.doc(`artifacts/${APP}/users/${uid}/events/wedding-b`);
    await eventA.set({ userId: ownerA, coOwners: [ownerA, uid], title: 'A wedding' });
    await eventA.collection('guests').doc('g1').set({ name: '嘉賓' });
    await eventA.collection('rundown').doc('slot').set({ assignedVendorUid: uid, title: '進場' });
    await eventA.collection('vendorViews').doc(uid).collection('rundown').doc('slot').set({
      vendorUid: uid,
      title: '進場',
    });
    await eventA.collection('vendorAccess').doc(uid).set({ active: true });
    await db.doc(`artifacts/${APP}/users/${ownerA}/coOwners/${uid}`).set({ active: true });
    await db.doc(`artifacts/${APP}/users/${ownerA}/helpers/${uid}`).set({ helperUid: uid, status: 'active' });

    await eventB.set({ userId: uid, coOwners: [uid], title: 'B wedding' });
    await eventB.collection('guests').doc('g1').set({ name: '自己的賓客' });
    await eventB.collection('payments').doc('p1').set({
      paymentId: 'p1',
      ownerUid: uid,
      eventId: 'wedding-b',
      amount: 500,
      kind: 'red-packet-self-report',
      status: 'confirmed',
      guestName: '不應保留',
    });
    await db.doc(`artifacts/${APP}/users/${uid}`).set({ email: 'b@example.com', tier: 'premium' });
    await db.doc(`artifacts/${APP}/users/${uid}/paymentReceipts/r1`).set({
      amount: 99,
      status: 'approved',
      unlockType: 'custom-template',
    });
    await db.doc(`vendors/${uid}`).set({ name: 'Studio', claimedByUid: uid, portfolio: ['https://example/p.jpg'] });
    const inquiry = db.doc(`artifacts/${APP}/vendorInquiries/thread-b`);
    await inquiry.set({ vendorUid: uid, coupleUid: ownerA });
    await inquiry.collection('messages').doc('m1').set({ text: 'hi', senderUid: uid });
    await db.doc(`artifacts/${APP}/seatingPublishers/tok-b`).set({ ownerUid: uid, eventId: 'wedding-b' });
    await db.doc(`artifacts/${APP}/publicSeating/tok-b`).set({ eventId: 'wedding-b' });
    await db.doc(`artifacts/${APP}/findSeatAssignments/tok-b`).set({ expiresAt: 1 });
    await db.doc(`artifacts/${APP}/findSeatAssignments/tok-b/rows/guest`).set({ name: '嘉賓' });
    await db.collection('jobRequests').doc('job-b').set({ coupleUid: uid, serviceNeeded: '攝影服務' });
    await db.collection('jobBoard').doc('job-b').set({ serviceNeeded: '攝影服務' });

    const deletedAuth: string[] = [];
    const prefixes: string[] = [];
    await executeAccountDeletion({
      uid,
      email: 'b@example.com',
      confirm: '刪除',
      db,
      deleteAuthUser: async (id) => { deletedAuth.push(id); },
      deleteStoragePrefix: async (prefix) => { prefixes.push(prefix); },
    });

    const keptEvent = await eventA.get();
    expect(keptEvent.exists).toBe(true);
    expect(keptEvent.get('coOwners')).toEqual([ownerA]);
    expect((await eventA.collection('guests').doc('g1').get()).get('name')).toBe('嘉賓');
    expect((await eventA.collection('rundown').doc('slot').get()).get('title')).toBe('進場');
    expect((await eventA.collection('vendorViews').doc(uid).collection('rundown').doc('slot').get()).exists).toBe(false);
    expect((await eventA.collection('vendorAccess').doc(uid).get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${ownerA}/coOwners/${uid}`).get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${ownerA}/helpers/${uid}`).get()).exists).toBe(false);

    expect((await eventB.get()).exists).toBe(false);
    expect((await eventB.collection('guests').doc('g1').get()).exists).toBe(false);
    const retained = await db.doc(`artifacts/${APP}/retainedPayments/${uid}/items/wedding-b_p1`).get();
    expect(retained.get('amount')).toBe(500);
    expect(retained.get('guestName')).toBeUndefined();
    expect((await db.doc(`artifacts/${APP}/users/${uid}/paymentReceipts/r1`).get()).get('amount')).toBe(99);
    expect((await db.doc(`artifacts/${APP}/users/${uid}`).get()).exists).toBe(false);
    expect((await db.doc(`vendors/${uid}`).get()).exists).toBe(false);
    expect((await inquiry.get()).exists).toBe(false);
    expect((await inquiry.collection('messages').doc('m1').get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/publicSeating/tok-b`).get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/findSeatAssignments/tok-b/rows/guest`).get()).exists).toBe(false);
    expect((await db.collection('jobRequests').doc('job-b').get()).exists).toBe(false);
    expect((await db.collection('jobBoard').doc('job-b').get()).exists).toBe(false);
    expect(deletedAuth).toEqual([uid]);
    expect(prefixes).toContain('vendors/uid-b/portfolio/');
    expect(prefixes).not.toContain('payment-receipts/uid-b/');
  });

  it('refuses while an owned wedding still has an active co-owner, then deletes after removal', async () => {
    const owner = 'co-owner-a';
    const partner = 'co-partner-b';
    const event = db.doc(`artifacts/${APP}/users/${owner}/events/wedding-co`);
    await event.set({ userId: owner, coOwners: [owner, partner], title: '共同管理' });
    await event.collection('guests').doc('g1').set({ name: '嘉賓' });
    await event.collection('tables').doc('t1').set({ label: '主家' });
    await event.collection('rundown').doc('slot').set({ title: '進場' });
    await event.collection('payments').doc('p1').set({
      paymentId: 'p1',
      ownerUid: owner,
      eventId: 'wedding-co',
      amount: 800,
      kind: 'red-packet-self-report',
      guestName: '不應保留',
    });
    await db.doc(`artifacts/${APP}/users/${owner}/coOwners/${partner}`).set({
      coOwnerUid: partner,
      email: 'partner@example.com',
      status: 'active',
    });
    await db.doc(`artifacts/${APP}/users/${owner}`).set({ email: 'owner@example.com' });

    const deletedAuth: string[] = [];
    const prefixes: string[] = [];
    const attempt = () => executeAccountDeletion({
      uid: owner,
      email: 'owner@example.com',
      confirm: '刪除',
      db,
      deleteAuthUser: async (id) => { deletedAuth.push(id); },
      deleteStoragePrefix: async (prefix) => { prefixes.push(prefix); },
    });

    await expect(attempt()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: CO_OWNER_BLOCK_MESSAGE,
    });
    expect(deletedAuth).toEqual([]);
    expect(prefixes).toEqual([]);
    expect((await event.get()).exists).toBe(true);
    expect((await event.get()).get('coOwners')).toEqual([owner, partner]);
    expect((await event.collection('guests').doc('g1').get()).get('name')).toBe('嘉賓');
    expect((await event.collection('tables').doc('t1').get()).get('label')).toBe('主家');
    expect((await event.collection('rundown').doc('slot').get()).get('title')).toBe('進場');
    expect((await db.doc(`artifacts/${APP}/users/${owner}/coOwners/${partner}`).get()).get('status')).toBe('active');
    expect((await db.doc(`artifacts/${APP}/users/${owner}`).get()).exists).toBe(true);
    expect((await db.doc(`artifacts/${APP}/retainedPayments/${owner}/items/wedding-co_p1`).get()).exists).toBe(false);

    await event.update({ coOwners: [owner] });
    await db.doc(`artifacts/${APP}/users/${owner}/coOwners/${partner}`).set({
      status: 'revoked',
      coOwnerUid: partner,
    }, { merge: true });

    await attempt();
    expect(deletedAuth).toEqual([owner]);
    expect((await event.get()).exists).toBe(false);
    expect((await event.collection('guests').doc('g1').get()).exists).toBe(false);
    expect((await event.collection('tables').doc('t1').get()).exists).toBe(false);
    expect((await event.collection('rundown').doc('slot').get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${owner}/coOwners/${partner}`).get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${owner}`).get()).exists).toBe(false);
    const retained = await db.doc(`artifacts/${APP}/retainedPayments/${owner}/items/wedding-co_p1`).get();
    expect(retained.get('amount')).toBe(800);
    expect(retained.get('guestName')).toBeUndefined();
  });

  it('refuses when only the coOwners doc is still active', async () => {
    const owner = 'co-owner-doc-only';
    const partner = 'co-partner-doc-only';
    const event = db.doc(`artifacts/${APP}/users/${owner}/events/wedding-doc`);
    await event.set({ userId: owner, coOwners: [owner], title: '文件仲係 active' });
    await event.collection('guests').doc('g1').set({ name: '嘉賓' });
    await db.doc(`artifacts/${APP}/users/${owner}/coOwners/${partner}`).set({
      coOwnerUid: partner,
      status: 'active',
    });
    const deletedAuth: string[] = [];
    await expect(executeAccountDeletion({
      uid: owner,
      email: null,
      confirm: '刪除',
      db,
      deleteAuthUser: async (id) => { deletedAuth.push(id); },
      deleteStoragePrefix: async () => undefined,
    })).rejects.toMatchObject({
      code: 'failed-precondition',
      message: CO_OWNER_BLOCK_MESSAGE,
    });
    expect(deletedAuth).toEqual([]);
    expect((await event.collection('guests').doc('g1').get()).exists).toBe(true);
  });

  it('finishes on a second call when the first fails before Auth is deleted', async () => {
    const uid = 'retry-owner';
    const event = db.doc(`artifacts/${APP}/users/${uid}/events/wedding-retry`);
    await event.set({ userId: uid, coOwners: [uid], title: '重試' });
    await event.collection('guests').doc('g1').set({ name: '自己的賓客' });
    await db.doc(`artifacts/${APP}/users/${uid}/paymentReceipts/r1`).set({ amount: 40, status: 'approved' });
    await db.doc(`vendors/${uid}`).set({ name: 'Retry Studio', claimedByUid: uid });

    const deletedAuth: string[] = [];
    let storageCalls = 0;
    const run = () => executeAccountDeletion({
      uid,
      email: 'retry@example.com',
      confirm: '刪除',
      db,
      deleteAuthUser: async (id) => { deletedAuth.push(id); },
      deleteStoragePrefix: async () => {
        storageCalls += 1;
        if (storageCalls === 1) throw new Error('storage failed halfway');
      },
    });

    await expect(run()).rejects.toThrow('storage failed halfway');
    expect(deletedAuth).toEqual([]);
    expect((await event.collection('guests').doc('g1').get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${uid}/paymentReceipts/r1`).get()).get('amount')).toBe(40);

    await run();
    expect(deletedAuth).toEqual([uid]);
    expect((await event.get()).exists).toBe(false);
    expect((await db.doc(`vendors/${uid}`).get()).exists).toBe(false);
    expect((await db.doc(`artifacts/${APP}/users/${uid}/paymentReceipts/r1`).get()).get('amount')).toBe(40);
    expect(storageCalls).toBeGreaterThan(1);
  });

  it('treats an already-deleted Auth user as finished', async () => {
    const uid = 'auth-already-gone';
    await db.doc(`artifacts/${APP}/users/${uid}`).set({ email: 'gone@example.com' });
    const result = await executeAccountDeletion({
      uid,
      email: 'gone@example.com',
      confirm: '刪除',
      db,
      deleteAuthUser: async () => {
        const err = new Error('user not found') as Error & { code?: string };
        err.code = 'auth/user-not-found';
        throw err;
      },
      deleteStoragePrefix: async () => undefined,
    });
    expect(result).toEqual({ ok: true });
    expect((await db.doc(`artifacts/${APP}/users/${uid}`).get()).exists).toBe(false);
  });
});
