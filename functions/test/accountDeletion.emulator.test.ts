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
});
