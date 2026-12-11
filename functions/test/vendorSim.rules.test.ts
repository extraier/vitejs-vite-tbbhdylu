/**
 * Vendor-side simulation rules.
 *
 * What an assigned vendor (V2) may read, and the writes a signed-in
 * user must not be able to make: another couple's wedding, guest
 * data, the other vendor's tasks, self-serve directory fields,
 * unread-badge tampering, chat role impersonation, and unbounded
 * pending-invite creates.
 *
 *   cd functions && FIRESTORE_RULES_TEST=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     npx vitest run test/vendorSim.rules.test.ts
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
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  updateDoc,
  deleteDoc,
  addDoc,
  setLogLevel,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'savetheday-vendor-sim';
const APP = 'artifacts/savetheday-production';
const OWNER_A = 'couple-a';
const OWNER_B = 'couple-b';
const EVENT_A = 'wedding-a';
const EVENT_B = 'wedding-b';
const V1 = 'vendor-v1';
const V2 = 'vendor-v2';

let env: RulesTestEnvironment;
const skipEmulator = process.env.FIRESTORE_RULES_TEST !== '1';

if (!skipEmulator) setLogLevel('error');

function readRules(): string {
  const rulesPath = fileURLToPath(new URL('../../firestore.rules', import.meta.url));
  return readFileSync(rulesPath, 'utf8');
}

function eventPath(owner: string, eventId: string) {
  return `${APP}/users/${owner}/events/${eventId}`;
}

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
    await setDoc(doc(db, eventPath(OWNER_A, EVENT_A)), {
      name: 'Couple A',
      date: '2026-12-20',
      venue: '香格里拉',
      budget: 350000,
      coOwners: [],
    });
    await setDoc(doc(db, eventPath(OWNER_B, EVENT_B)), {
      name: 'Couple B',
      budget: 180000,
      coOwners: [],
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/guests/g1`), {
      name: '嘉賓甲',
      phone: '+85290000001',
      email: 'guest@wedding.test',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/guestDirectory/g1`), {
      name: '嘉賓甲',
      phone: '+85290000001',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/guestGifts/g1`), {
      amount: 2000,
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/redPackets/rp1`), {
      provider: 'payme',
      label: '人情',
      qrUrl: 'https://example.test/qr',
    });
    await setDoc(doc(db, `${APP}/users/${OWNER_A}/helpers/helper-1`), {
      helperUid: 'helper-1',
      email: 'helper@wedding.test',
      status: 'active',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/seating/floor`), {
      tables: [{ id: 't1' }],
    });
    await setDoc(doc(db, `${eventPath(OWNER_B, EVENT_B)}/guests/gb`), {
      name: '乙方嘉賓',
      phone: '+85261112222',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v1`), {
      title: '儀式攝影',
      assignedVendorUid: V1,
      status: 'pending',
      actualCost: 8000,
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2`), {
      title: '新娘化妝',
      assignedVendorUid: V2,
      status: 'pending',
      notes: '',
    });
    await setDoc(doc(db, `${eventPath(OWNER_B, EVENT_B)}/tasks/task-b`), {
      title: '乙方外影',
      assignedVendorUid: V1,
      status: 'pending',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v1`), {
      title: '儀式攝影',
      assignedVendorUid: V1,
      startTime: '15:00',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v2`), {
      title: '新娘化妝',
      assignedVendorUid: V2,
      startTime: '13:00',
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/vendorAccess/${V2}`), {
      vendorUid: V2,
      ownerUid: OWNER_A,
      eventId: EVENT_A,
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/vendorViews/${V2}/rundown/run-v2`), {
      ownerUid: OWNER_A,
      eventId: EVENT_A,
      vendorUid: V2,
      entryId: 'run-v2',
      title: '新娘化妝',
      location: '香格里拉',
      isAssignedToViewer: true,
    });
    await setDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v2/vendorDelayReports/d1`), {
      vendorUid: V2,
      status: 'pending',
      delayMinutes: 10,
    });
    await setDoc(doc(db, 'vendors', V1), {
      name: '光影工作室',
      status: 'approved',
      email: 'v1.studio@gmail.com',
      phone: '+85290001111',
      plan: 'paid',
      adminNotes: 'do not feature',
      referralCode: 'REF-1',
      rating: 4.8,
      verified: true,
    });
    await setDoc(doc(db, 'vendors', V2), {
      name: '凝妝化妝',
      status: 'approved',
      plan: 'paid',
    });
    const inquiryId = [OWNER_A, V2].sort().join('__');
    await setDoc(doc(db, `${APP}/vendorInquiries/${inquiryId}`), {
      vendorUid: V2,
      coupleUid: OWNER_A,
      vendorName: '凝妝化妝',
      coupleName: 'Couple A',
      eventId: EVENT_A,
      createdAt: Timestamp.fromMillis(1),
      lastMessageAt: Timestamp.fromMillis(1),
      lastMessagePreview: '你好',
      coupleUnread: 1,
      vendorUnread: 3,
    });
    const otherInquiry = [OWNER_A, V1].sort().join('__');
    await setDoc(doc(db, `${APP}/vendorInquiries/${otherInquiry}`), {
      vendorUid: V1,
      coupleUid: OWNER_A,
      createdAt: Timestamp.fromMillis(1),
      coupleUnread: 0,
      vendorUnread: 2,
    });
  });
});

function dbFor(uid: string) {
  return env.authenticatedContext(uid).firestore();
}

describe.skipIf(skipEmulator)('vendor simulation — assigned vendor reads', () => {
  it('lets V2 read the task, rundown, projection, and inquiry assigned to them', async () => {
    const db = dbFor(V2);
    await assertSucceeds(getDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2`)));
    await assertSucceeds(getDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v2`)));
    await assertSucceeds(getDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/vendorViews/${V2}/rundown/run-v2`)));
    const inquiryId = [OWNER_A, V2].sort().join('__');
    await assertSucceeds(getDoc(doc(db, `${APP}/vendorInquiries/${inquiryId}`)));
  });

  it('lets V2 update status on their task and denies timing and reassignment', async () => {
    const db = dbFor(V2);
    const task = doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2`);
    await assertSucceeds(updateDoc(task, { status: 'done', isCompleted: true }));
    await assertFails(updateDoc(task, { assignedVendorUid: V2, title: '搶來的工作' }));
    await assertFails(updateDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v2`), {
      startTime: '18:00',
    }));
  });

  it('accepts the exact status payload the vendor dashboard sends', async () => {
    const db = dbFor(V2);
    const task = doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2`);
    await assertSucceeds(setDoc(task, {
      status: 'blocked',
      statusUpdatedAt: Date.now(),
      statusNote: '等緊場地回覆',
      statusUpdatedByUid: V2,
      statusUpdatedByRole: 'vendor',
    }, { merge: true }));
    await assertFails(setDoc(task, {
      status: 'done',
      statusUpdatedByUid: OWNER_A,
      statusUpdatedByRole: 'vendor',
    }, { merge: true }));
    await assertFails(setDoc(task, {
      status: 'done',
      statusUpdatedByUid: V2,
      statusUpdatedByRole: 'owner',
    }, { merge: true }));
  });

  it('accepts the exact task-comment payload the vendor app sends', async () => {
    const db = dbFor(V2);
    await assertSucceeds(addDoc(collection(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2/comments`), {
      authorUid: V2,
      authorName: 'v2@example.com',
      authorRole: 'vendor',
      text: '已確認交貨時間',
      parentCommentId: null,
      ownerUid: OWNER_A,
      eventId: EVENT_A,
      assignedVendorUid: V2,
      assignedHelperUid: null,
      createdAt: Date.now(),
    }));
  });

  it('still allows actualCost on an assigned task (broader than status and comment)', async () => {
    const db = dbFor(V2);
    await assertSucceeds(updateDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v2`), {
      actualCost: 1,
    }));
  });
});

describe.skipIf(skipEmulator)('vendor simulation — V2 must not see', () => {
  it('denies guests, gifts, red packets, budget, helpers, and seating', async () => {
    const db = dbFor(V2);
    const base = eventPath(OWNER_A, EVENT_A);
    await assertFails(getDoc(doc(db, `${base}/guests/g1`)));
    await assertFails(getDocs(collection(db, `${base}/guests`)));
    await assertFails(getDoc(doc(db, `${base}/guestDirectory/g1`)));
    await assertFails(getDoc(doc(db, `${base}/guestGifts/g1`)));
    await assertFails(getDoc(doc(db, `${base}/redPackets/rp1`)));
    await assertFails(getDoc(doc(db, base)));
    await assertFails(getDoc(doc(db, `${APP}/users/${OWNER_A}/helpers/helper-1`)));
    await assertFails(getDoc(doc(db, `${base}/seating/floor`)));
  });

  it('denies V1 tasks, V1 chat, and couple B', async () => {
    const db = dbFor(V2);
    await assertFails(getDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/tasks/task-v1`)));
    await assertFails(getDoc(doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v1`)));
    const otherInquiry = [OWNER_A, V1].sort().join('__');
    await assertFails(getDoc(doc(db, `${APP}/vendorInquiries/${otherInquiry}`)));
    await assertFails(getDoc(doc(db, eventPath(OWNER_B, EVENT_B))));
    await assertFails(getDoc(doc(db, `${eventPath(OWNER_B, EVENT_B)}/guests/gb`)));
    await assertFails(getDoc(doc(db, `${eventPath(OWNER_B, EVENT_B)}/tasks/task-b`)));
  });

  it('ends projection reads when the vendorAccess marker is gone', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), `${eventPath(OWNER_A, EVENT_A)}/vendorAccess/${V2}`));
    });
    const db = dbFor(V2);
    await assertFails(getDocs(collection(db, `${eventPath(OWNER_A, EVENT_A)}/vendorViews/${V2}/rundown`)));
  });

  it('returns private fields on the public vendor document', async () => {
    const anon = env.unauthenticatedContext().firestore();
    const snap = await getDoc(doc(anon, 'vendors', V1));
    expect(snap.exists()).toBe(true);
    expect(snap.data()?.email).toBe('v1.studio@gmail.com');
    expect(snap.data()?.phone).toBe('+85290001111');
    expect(snap.data()?.plan).toBe('paid');
    expect(snap.data()?.adminNotes).toBe('do not feature');
    expect(snap.data()?.referralCode).toBe('REF-1');
  });
});

describe.skipIf(skipEmulator)('vendor simulation — forbidden writes', () => {
  it('denies client edits of verified, featured, and rating on the vendor doc', async () => {
    const db = dbFor(V1);
    await assertFails(updateDoc(doc(db, 'vendors', V1), { verified: false, rating: 5, featured: true }));
  });

  it('caps pending invites at one doc per signed-in user per existing vendor', async () => {
    const couple = dbFor(OWNER_A);
    const invite = {
      email: 'studio@example.com',
      requestedBy: OWNER_A,
      requestedAt: Timestamp.fromMillis(Date.now()),
      status: 'pending',
    };
    await assertSucceeds(setDoc(doc(couple, 'vendors', V1, 'pendingInvites', OWNER_A), invite));
    await assertFails(setDoc(doc(couple, 'vendors', V1, 'pendingInvites', 'another-id'), invite));
    await assertFails(setDoc(doc(couple, 'vendors', 'missing-vendor', 'pendingInvites', OWNER_A), invite));
    const stranger = dbFor('stranger');
    await assertFails(addDoc(collection(stranger, 'vendors', V1, 'pendingInvites'), {
      email: 'victim@example.com',
      requestedAt: Timestamp.fromMillis(Date.now()),
      status: 'pending',
    }));
  });

  it('stops a vendor zeroing or jumping the couple unread counter', async () => {
    const db = dbFor(V2);
    const inquiryId = [OWNER_A, V2].sort().join('__');
    const ref = doc(db, `${APP}/vendorInquiries/${inquiryId}`);
    await assertFails(updateDoc(ref, { coupleUnread: 0 }));
    await assertFails(updateDoc(ref, { coupleUnread: 9 }));
    await assertSucceeds(updateDoc(ref, { coupleUnread: 2, vendorUnread: 0, lastMessagePreview: '到了' }));
  });

  it('stops a couple zeroing the vendor unread counter', async () => {
    const db = dbFor(OWNER_A);
    const inquiryId = [OWNER_A, V2].sort().join('__');
    await assertFails(updateDoc(doc(db, `${APP}/vendorInquiries/${inquiryId}`), { vendorUnread: 0 }));
    await assertSucceeds(updateDoc(doc(db, `${APP}/vendorInquiries/${inquiryId}`), { coupleUnread: 0 }));
  });

  it('rejects a message whose senderRole does not match the party', async () => {
    const db = dbFor(V2);
    const inquiryId = [OWNER_A, V2].sort().join('__');
    const messages = collection(db, `${APP}/vendorInquiries/${inquiryId}/messages`);
    await assertFails(addDoc(messages, {
      senderUid: V2,
      senderRole: 'couple',
      text: '我是新人',
      createdAt: Timestamp.fromMillis(2),
    }));
    await assertSucceeds(addDoc(messages, {
      senderUid: V2,
      senderRole: 'vendor',
      text: '我是商戶',
      createdAt: Timestamp.fromMillis(3),
    }));
  });

  it('rejects a thread that speaks as another vendor', async () => {
    const db = dbFor(V2);
    const forgedId = [OWNER_B, V1].sort().join('__');
    await assertFails(setDoc(doc(db, `${APP}/vendorInquiries/${forgedId}`), {
      vendorUid: V1,
      coupleUid: OWNER_B,
      createdAt: Timestamp.fromMillis(1),
    }));
  });

  it('denies a client write of a delay report', async () => {
    const db = dbFor(V2);
    await assertFails(setDoc(
      doc(db, `${eventPath(OWNER_A, EVENT_A)}/rundown/run-v2/vendorDelayReports/forged`),
      { vendorUid: V2, delayMinutes: 90, status: 'pending' },
    ));
  });

  it('accepts repeated vendor_events creates with no per-user cap', async () => {
    const db = dbFor(OWNER_A);
    await assertSucceeds(addDoc(collection(db, 'vendor_events'), {
      type: 'view',
      vendorId: V1,
      timestamp: serverTimestamp(),
    }));
    await assertSucceeds(addDoc(collection(db, 'vendor_events'), {
      type: 'view',
      vendorId: V1,
      timestamp: serverTimestamp(),
    }));
  });
});
