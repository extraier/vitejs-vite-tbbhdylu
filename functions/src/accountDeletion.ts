/**
 * deleteAccount removes the signed-in user's Auth record and their
 * own wedding, helper, and vendor data. Payment receipts and red-packet
 * audit amounts are copied or left in place for accounting.
 *
 * A co-owner is removed from someone else's wedding. That wedding stays.
 * If this user owns a wedding that still has an active partner, nothing
 * is deleted. Auth is deleted last so a failed run can be retried.
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldValue,
  getFirestore,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type UpdateData,
} from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  APP_ID,
  CO_OWNER_BLOCK_MESSAGE,
  confirmTextAccepted,
  deletedStoragePrefixes,
  eventDeletionDecision,
  isVendorProjectionPath,
  ownedAccountHasActiveCoOwner,
  parseUserEventPath,
  retainedPaymentRecord,
  userSubcollectionAction,
} from './accountDeletion.pure';

function ensureApp() {
  if (getApps().length === 0) initializeApp();
}

function isMissingDoc(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 5 || code === '5' || code === 'not-found' || code === 'NOT_FOUND';
}

function isAuthUserMissing(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { code?: unknown }).code === 'auth/user-not-found';
}

async function deleteTree(db: Firestore, ref: DocumentReference | CollectionReference) {
  try {
    await db.recursiveDelete(ref);
  } catch (err) {
    if (isMissingDoc(err)) return;
    throw err;
  }
}

async function updateIfPresent(
  ref: DocumentReference,
  data: UpdateData<DocumentData>,
) {
  try {
    await ref.update(data);
  } catch (err) {
    if (isMissingDoc(err)) return;
    throw err;
  }
}

async function deleteQueryDocs(docs: QueryDocumentSnapshot[]) {
  for (const doc of docs) await doc.ref.delete();
}

async function retainEventPayments(db: Firestore, eventRef: DocumentReference, uid: string) {
  const payments = await eventRef.collection('payments').get();
  for (const payment of payments.docs) {
    const kept = retainedPaymentRecord(payment.data() as Record<string, unknown>);
    await db.doc(`artifacts/${APP_ID}/retainedPayments/${uid}/items/${eventRef.id}_${payment.id}`).set({
      ...kept,
      sourcePath: payment.ref.path,
      retainedAt: FieldValue.serverTimestamp(),
    });
  }
}

export async function executeAccountDeletion(args: {
  uid: string;
  email?: string | null;
  confirm: unknown;
  db: Firestore;
  deleteAuthUser: (uid: string) => Promise<void>;
  deleteStoragePrefix: (prefix: string) => Promise<void>;
}): Promise<{ ok: true }> {
  if (!confirmTextAccepted(args.confirm)) {
    throw new HttpsError('invalid-argument', '請輸入「刪除」確認。');
  }
  const { uid, db } = args;
  const email = String(args.email || '').trim().toLowerCase();
  const userRef = db.collection('artifacts').doc(APP_ID).collection('users').doc(uid);

  const ownedEvents = await userRef.collection('events').get();
  const coOwnerSnap = await userRef.collection('coOwners').get();
  if (ownedAccountHasActiveCoOwner({
    ownerUid: uid,
    events: ownedEvents.docs.map((doc) => ({ coOwners: doc.get('coOwners') })),
    coOwnerDocs: coOwnerSnap.docs.map((doc) => ({
      id: doc.id,
      status: doc.get('status'),
      coOwnerUid: doc.get('coOwnerUid'),
    })),
  })) {
    throw new HttpsError('failed-precondition', CO_OWNER_BLOCK_MESSAGE);
  }

  const coOwned = await db.collectionGroup('events').where('coOwners', 'array-contains', uid).get();
  for (const event of coOwned.docs) {
    const parsed = parseUserEventPath(event.ref.path);
    if (!parsed) continue;
    const decision = eventDeletionDecision({
      path: event.ref.path,
      ownerUid: parsed.ownerUid,
      eventId: parsed.eventId,
      coOwners: event.get('coOwners'),
    }, uid);
    if (decision !== 'remove-co-owner') continue;
    await updateIfPresent(event.ref, { coOwners: FieldValue.arrayRemove(uid) });
    await db.doc(`artifacts/${APP_ID}/users/${parsed.ownerUid}/coOwners/${uid}`).delete();
  }

  const helperDocs = await db.collectionGroup('helpers').where('helperUid', '==', uid).get();
  for (const helper of helperDocs.docs) {
    const ownerUid = helper.ref.parent.parent?.id;
    if (ownerUid === uid) continue;
    await helper.ref.delete();
  }
  if (email) {
    const pending = await db.collectionGroup('pendingInvites')
      .where('email', '==', email)
      .where('kind', '==', 'helper')
      .get();
    for (const invite of pending.docs) {
      const ownerUid = invite.ref.parent.parent?.id;
      if (ownerUid === uid) continue;
      await invite.ref.delete();
    }
  }

  const publishers = await db.collection(`artifacts/${APP_ID}/seatingPublishers`).where('ownerUid', '==', uid).get();
  for (const publisher of publishers.docs) {
    const token = publisher.id;
    await deleteTree(db, db.doc(`artifacts/${APP_ID}/findSeatAssignments/${token}`));
    await db.doc(`artifacts/${APP_ID}/publicSeating/${token}`).delete();
    await publisher.ref.delete();
  }

  const inquiryCollections = [
    db.collection(`artifacts/${APP_ID}/vendorInquiries`),
    db.collection('vendorInquiries'),
  ];
  const inquiryIds = new Set<string>();
  for (const col of inquiryCollections) {
    for (const field of ['vendorUid', 'coupleUid', 'vendorSlug', 'fromUid'] as const) {
      const snap = await col.where(field, '==', uid).get();
      for (const doc of snap.docs) {
        if (inquiryIds.has(doc.ref.path)) continue;
        inquiryIds.add(doc.ref.path);
        await deleteTree(db, doc.ref);
      }
    }
  }

  const jobs = await db.collection('jobRequests').where('coupleUid', '==', uid).get();
  for (const job of jobs.docs) {
    await db.collection('jobBoard').doc(job.id).delete();
    await job.ref.delete();
  }
  for (const field of ['vendorUid', 'coupleUid'] as const) {
    const proposals = await db.collection('proposals').where(field, '==', uid).get();
    await deleteQueryDocs(proposals.docs);
  }

  const ratings = await db.collectionGroup('ratings').where('coupleUid', '==', uid).get();
  for (const rating of ratings.docs) {
    if (rating.ref.path.startsWith(`vendors/${uid}/`)) continue;
    await rating.ref.delete();
  }

  const vendorDocs = await db.collection('vendors').where('claimedByUid', '==', uid).get();
  const vendorRefs = new Map<string, DocumentReference>();
  vendorRefs.set(uid, db.collection('vendors').doc(uid));
  for (const doc of vendorDocs.docs) vendorRefs.set(doc.id, doc.ref);
  for (const ref of vendorRefs.values()) {
    await deleteTree(db, ref);
  }

  const touchedEvents = new Set<string>();
  for (const group of ['rundown', 'resources'] as const) {
    const assigned = await db.collectionGroup(group).where('assignedVendorUid', '==', uid).get();
    for (const doc of assigned.docs) {
      if (isVendorProjectionPath(doc.ref.path)) continue;
      const parsed = parseUserEventPath(doc.ref.path);
      if (!parsed || parsed.ownerUid === uid) continue;
      touchedEvents.add(`${parsed.ownerUid}/${parsed.eventId}`);
    }
  }
  const projections = await db.collectionGroup('rundown').where('vendorUid', '==', uid).get();
  for (const doc of projections.docs) {
    if (!isVendorProjectionPath(doc.ref.path)) continue;
    const parsed = parseUserEventPath(doc.ref.path);
    if (!parsed || parsed.ownerUid === uid) continue;
    touchedEvents.add(`${parsed.ownerUid}/${parsed.eventId}`);
    await doc.ref.delete();
  }
  for (const key of touchedEvents) {
    const [ownerUid, eventId] = key.split('/');
    const eventRef = db.collection('artifacts').doc(APP_ID).collection('users').doc(ownerUid).collection('events').doc(eventId);
    await deleteTree(db, eventRef.collection('vendorViews').doc(uid));
    await eventRef.collection('vendorAccess').doc(uid).delete();
  }

  await db.doc(`vendorEmailProofs/${uid}`).delete();
  const claimLogs = await db.collection('vendorEmailClaimLogs').where('uid', '==', uid).get();
  for (const log of claimLogs.docs) await log.ref.delete();

  const subcollections = await userRef.listCollections();
  for (const col of subcollections) {
    if (userSubcollectionAction(col.id) === 'keep') continue;
    if (col.id === 'events') {
      const events = await col.get();
      for (const event of events.docs) {
        await retainEventPayments(db, event.ref, uid);
        await deleteTree(db, event.ref);
      }
      continue;
    }
    await deleteTree(db, col);
  }
  await userRef.delete();

  for (const prefix of deletedStoragePrefixes(uid)) {
    await args.deleteStoragePrefix(prefix);
  }

  try {
    await args.deleteAuthUser(uid);
  } catch (err) {
    if (!isAuthUserMissing(err)) throw err;
  }
  return { ok: true };
}

async function deleteStoragePrefix(prefix: string) {
  const bucket = getStorage().bucket();
  const [files] = await bucket.getFiles({ prefix });
  for (const file of files) {
    await file.delete().catch((err: { code?: number }) => {
      if (err?.code === 404) return;
      throw err;
    });
  }
}

export const deleteAccount = onCall(
  { cors: true, region: 'us-central1', timeoutSeconds: 300, memory: '512MiB' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    ensureApp();
    return executeAccountDeletion({
      uid: req.auth.uid,
      email: req.auth.token.email || null,
      confirm: req.data?.confirm,
      db: getFirestore(),
      deleteAuthUser: (uid) => getAuth().deleteUser(uid),
      deleteStoragePrefix,
    });
  },
);
