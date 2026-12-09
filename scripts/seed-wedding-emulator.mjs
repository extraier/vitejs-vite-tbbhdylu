#!/usr/bin/env node
/**
 * Seed one wedding into the local Firebase Emulator Suite.
 *
 * Refuses to run unless Auth, Firestore, and Storage emulator hosts
 * are set and are loopback addresses. The Firebase project id is
 * always `demo-savetheday-wedding` (the same id the Vite app uses
 * when VITE_FIREBASE_EMULATOR=1). Production project savetheday-2377a
 * is never initialized.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *   FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 \
 *   node scripts/seed-wedding-emulator.mjs
 *
 * Guest links use the same HMAC payload as functions/src/invitations.ts
 * (`owner|event|guestId|expiresAt`, base64url + sha256 hex). The key
 * is the emulator-only constant below, not a production secret.
 * Reception QR URLs use the live shape from src/lib/invitationQr.js.
 */

import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { receptionDirectoryProjection } from './receptionDirectory.mjs';

export const PROJECT_ID = 'demo-savetheday-wedding';
export const APP_ID = 'savetheday-production';
export const PRODUCTION_PROJECT_ID = 'savetheday-2377a';
/** Emulator-only. Matches nothing in production. */
export const EMULATOR_LINK_SECRET = 'wedding-emulator-link-secret';
export const SIM_PASSWORD = 'WeddingSim-2026';

const REQUIRED_HOSTS = [
  'FIRESTORE_EMULATOR_HOST',
  'FIREBASE_AUTH_EMULATOR_HOST',
  'FIREBASE_STORAGE_EMULATOR_HOST',
];

const SURNAMES = ['陳', '李', '張', '黃', '何', '林', '劉', '吳', '蔡', '楊', '鄭', '謝', '許', '羅', '梁', '周'];
const GIVEN = ['嘉怡', '俊傑', '美玲', '志偉', '詠詩', '家豪', '芷晴', '子軒', '凱琳', '浩然', '雅婷', '博文', '思穎', '天宇', '樂怡', '穎琳'];

function emulatorHostname(value) {
  const trimmed = String(value).trim().replace(/^https?:\/\//, '');
  const hostPort = trimmed.split('/')[0];
  if (hostPort.startsWith('[')) {
    const end = hostPort.indexOf(']');
    return end > 1 ? hostPort.slice(1, end) : hostPort;
  }
  return hostPort.split(':')[0];
}

function isLoopback(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/** @returns {string | null} a refusal message, or null when it is safe to seed. */
export function emulatorRefusalReason(env = process.env) {
  for (const key of REQUIRED_HOSTS) {
    const raw = env[key];
    if (!raw || !String(raw).trim()) {
      return `Refusing to seed: ${key} is not set. This script only writes to the Firebase emulator.`;
    }
    const host = emulatorHostname(raw);
    if (!isLoopback(host)) {
      return `Refusing to seed: ${key}=${raw} is not a loopback emulator host.`;
    }
  }
  return null;
}

export function signLinkToken(ownerUid, eventId, guestId, expiresAt, secret = EMULATOR_LINK_SECRET) {
  const payload = `${ownerUid}|${eventId}|${guestId}|${expiresAt}`;
  const sig = createHmac('sha256', secret).update(payload).digest('hex');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function buildInvitationUrl(origin, ownerUid, eventId, guestId) {
  return `${origin}/?o=${encodeURIComponent(ownerUid)}&e=${encodeURIComponent(eventId)}&g=${encodeURIComponent(guestId)}`;
}

function buildRoster() {
  const guests = [];
  for (let i = 0; i < 360; i += 1) {
    const surname = SURNAMES[i % SURNAMES.length];
    const given = GIVEN[Math.floor(i / SURNAMES.length) % GIVEN.length];
    guests.push({
      index: i,
      docId: `gst-${String(i).padStart(4, '0')}`,
      guestId: `G${String(i).padStart(4, '0')}`,
      name: `${surname}${given}`,
      phone: '',
      email: '',
      rsvpStatus: 'accepted',
      tableNumber: '未分配',
      tableId: null,
      hasAttended: false,
    });
  }

  guests[0].name = '陳小明';
  guests[80].name = '陳小明';
  guests[2].name = '司徒司馬上官歐陽陳嘉軒文博';
  guests[3].name = 'Emily Chan';
  guests[4].name = 'Chris Wong';
  guests[5].name = '陳開心🎉';
  guests[6].phone = '+85291234567';
  guests[6].email = 'guest6@wedding.test';
  guests[6].notes = '忌口：海鮮';

  for (let i = 10; i <= 14; i += 1) {
    guests[i].rsvpStatus = 'declined';
  }

  let cursor = 0;
  let household = 0;
  const sizes = [1, 2, 3, 4];
  while (cursor < guests.length) {
    const size = Math.min(sizes[household % sizes.length], guests.length - cursor);
    const householdId = `hh-${String(household).padStart(3, '0')}`;
    for (let k = 0; k < size; k += 1) {
      guests[cursor + k].householdId = householdId;
      guests[cursor + k].isHouseholdParent = k === 0;
      guests[cursor + k].headCount = k === 0 ? size : 1;
      guests[cursor + k].rsvpPartySize = size;
    }
    cursor += size;
    household += 1;
  }

  const partial = [100, 101, 102, 103];
  for (let k = 0; k < partial.length; k += 1) {
    guests[partial[k]].householdId = 'hh-partial';
    guests[partial[k]].isHouseholdParent = k === 0;
    guests[partial[k]].headCount = k === 0 ? 4 : 1;
    guests[partial[k]].rsvpPartySize = 4;
    guests[partial[k]].name = ['周家豪', '周詠詩', '周子軒', '周樂怡'][k];
  }

  const tables = [];
  for (let t = 0; t < 30; t += 1) {
    const vip = t < 3;
    tables.push({
      id: `table-${String(t + 1).padStart(2, '0')}`,
      label: vip ? `主家${t + 1}` : `T${String(t + 1).padStart(2, '0')}`,
      shape: 'round',
      capacity: 12,
      tableCategory: vip ? 'bride_groom' : 'friends',
      x: (t % 6) * 180,
      y: Math.floor(t / 6) * 180,
      rotation: 0,
      source: 'manual',
      vip,
    });
  }

  const unassigned = new Set();
  for (let i = 350; i <= 359; i += 1) unassigned.add(i);

  let seat = 0;
  for (const guest of guests) {
    if (unassigned.has(guest.index)) continue;
    const table = tables[Math.floor(seat / 12)];
    guest.tableId = table.id;
    guest.tableNumber = table.label;
    guest.publishedTableId = table.id;
    guest.publishedTableLabel = table.label;
    seat += 1;
  }

  // Printed find-seat row stays on the old table. The live guest
  // doc and tableAssignments move, which is scenario 3.
  const moved = guests[40];
  moved.publishedTableId = moved.tableId;
  moved.publishedTableLabel = moved.tableNumber;
  moved.tableId = tables[29].id;
  moved.tableNumber = tables[29].label;

  return { guests, tables, seated: seat };
}

async function ensureAuthUser(auth, { uid, email, displayName }) {
  try {
    await auth.getUser(uid);
    await auth.updateUser(uid, { email, displayName, password: SIM_PASSWORD, emailVerified: true });
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
    await auth.createUser({
      uid,
      email,
      displayName,
      password: SIM_PASSWORD,
      emailVerified: true,
    });
  }
}

async function seedVendorSide(db, auth, { ownerUid, eventId, now }) {
  const coupleB = 'wd-couple-b';
  const eventB = 'wd-couple-b-wedding';
  await ensureAuthUser(auth, {
    uid: coupleB,
    email: 'couple.b@wedding.test',
    displayName: '張小芳',
  });
  const vendors = [
    {
      uid: 'vsim-photo',
      email: 'v1.studio@gmail.com',
      name: '光影工作室 Light & Frame',
      category: 'photography',
      status: 'approved',
      plan: 'paid',
      signupStatus: 'claimed',
      auth: true,
    },
    {
      uid: 'vsim-mua',
      email: 'v2.mua@gmail.com',
      name: '凝妝化妝',
      category: 'makeup',
      status: 'approved',
      plan: 'paid',
      signupStatus: 'claimed',
      auth: true,
    },
    {
      uid: 'vsim-florist',
      email: 'v3.florist@gmail.com',
      name: '花間 Florist',
      category: 'florist',
      status: 'approved',
      plan: 'free',
      signupStatus: 'claimed',
      auth: true,
    },
    {
      uid: 'vsim-emcee',
      email: 'v4.emcee@gmail.com',
      name: '司儀阿明',
      category: 'emcee',
      status: 'pending',
      plan: 'free',
      signupStatus: 'invited',
      auth: true,
    },
    {
      uid: 'vsim-band',
      email: 'v5.band@gmail.com',
      name: '熱場樂隊',
      category: 'band',
      status: 'suspended',
      plan: 'paid',
      signupStatus: 'claimed',
      auth: true,
    },
    {
      uid: 'vsim-banquet',
      email: 'banquet@venue.hk',
      name: '海景酒家宴會廳',
      category: 'banquet',
      status: 'approved',
      plan: 'free',
      signupStatus: 'invited',
      auth: false,
    },
  ];

  for (const vendor of vendors) {
    if (vendor.auth) {
      await ensureAuthUser(auth, {
        uid: vendor.uid,
        email: vendor.email,
        displayName: vendor.name,
      });
      await auth.setCustomUserClaims(vendor.uid, { vendor: true });
      await db.doc(`artifacts/${APP_ID}/users/${vendor.uid}`).set({
        uid: vendor.uid,
        role: 'vendor',
        displayName: vendor.name,
        email: vendor.email,
      }, { merge: true });
    }
    await db.doc(`vendors/${vendor.uid}`).set({
      name: vendor.name,
      category: vendor.category,
      status: vendor.status,
      plan: vendor.plan,
      signupStatus: vendor.signupStatus,
      email: vendor.email,
      phone: vendor.uid === 'vsim-photo' ? '+85290001111' : '',
      rating: vendor.uid === 'vsim-photo' ? 4.8 : 0,
      vendorUid: vendor.uid,
      ownerUid: vendor.uid,
    });
  }

  // Invite addressed to the studio inbox. The photographer signs in
  // with a different Gmail, so email matching does not attach it.
  await db.doc(`artifacts/${APP_ID}/users/${ownerUid}/vendorContacts/vsim-photo-invite`).set({
    vendorName: '光影工作室 Light & Frame',
    category: 'photography',
    vendorEmail: 'v1@studio.hk',
    linkedVendorUid: '',
    eventId,
  });
  await db.doc('vendorInvites/vsim-photo').set({
    invitedEmail: 'v1@studio.hk',
    signupStatus: 'invited',
    invitedBy: ownerUid,
  });

  const coupleBRoot = db.doc(`artifacts/${APP_ID}/users/${coupleB}`);
  await coupleBRoot.set({ uid: coupleB, role: 'owner', displayName: '張小芳', email: 'couple.b@wedding.test' }, { merge: true });
  const eventBRef = coupleBRoot.collection('events').doc(eventB);
  await eventBRef.set({
    name: '張小芳 婚禮',
    date: '2026-11-02',
    time: '18:00',
    venue: '灣仔會展',
    coOwners: [],
    _ownerUid: coupleB,
    budget: 180000,
  });
  await eventBRef.collection('guests').doc('gst-b1').set({
    name: '乙方嘉賓',
    phone: '+85261112222',
    email: 'guest.b@wedding.test',
    hasAttended: false,
  });

  const eventARef = db.doc(`artifacts/${APP_ID}/users/${ownerUid}/events/${eventId}`);
  const assignments = [
    { vendorUid: 'vsim-photo', taskId: 'task-photo', title: '儀式攝影', eventRef: eventARef, ownerUid, eventId },
    { vendorUid: 'vsim-mua', taskId: 'task-mua', title: '新娘化妝', eventRef: eventARef, ownerUid, eventId },
    { vendorUid: 'vsim-photo', taskId: 'task-photo-b', title: '乙方外影', eventRef: eventBRef, ownerUid: coupleB, eventId: eventB },
  ];
  for (const row of assignments) {
    await row.eventRef.collection('tasks').doc(row.taskId).set({
      title: row.title,
      status: 'pending',
      assignedVendorUid: row.vendorUid,
      eventId: row.eventId,
      notes: '',
    });
    await row.eventRef.collection('rundown').doc(row.taskId).set({
      title: row.title,
      assignedVendorUid: row.vendorUid,
      startTime: '15:00',
      endTime: '16:00',
      location: row.eventId === eventB ? '灣仔會展' : '九龍香格里拉大酒店',
    });
    await row.eventRef.collection('resources').doc(row.taskId).set({
      title: `${row.title} 物資`,
      assignedVendorUid: row.vendorUid,
    });
    await row.eventRef.collection('vendorAccess').doc(row.vendorUid).set({
      vendorUid: row.vendorUid,
      ownerUid: row.ownerUid,
      eventId: row.eventId,
      grantedAt: now,
    });
    await row.eventRef.collection('vendorViews').doc(row.vendorUid).collection('rundown').doc(row.taskId).set({
      ownerUid: row.ownerUid,
      eventId: row.eventId,
      vendorUid: row.vendorUid,
      entryId: row.taskId,
      title: row.title,
      location: row.eventId === eventB ? '灣仔會展' : '九龍香格里拉大酒店',
      isAssignedToViewer: true,
      operationalStatus: 'scheduled',
    });
  }

  // V2's projection also carries V1's slot title and time, which is
  // what the assignment trigger writes for non-assigned viewers.
  await eventARef.collection('vendorViews').doc('vsim-mua').collection('rundown').doc('task-photo').set({
    ownerUid,
    eventId,
    vendorUid: 'vsim-mua',
    entryId: 'task-photo',
    title: '儀式攝影',
    location: '九龍香格里拉大酒店',
    startTime: now,
    isAssignedToViewer: false,
    operationalStatus: 'scheduled',
  });

  const inquiry = (vendorUid, vendorName) => {
    const id = [ownerUid, vendorUid].sort().join('__');
    return db.doc(`artifacts/${APP_ID}/vendorInquiries/${id}`).set({
      vendorUid,
      coupleUid: ownerUid,
      vendorName,
      coupleName: '陳大文',
      eventId,
      createdAt: now,
      lastMessageAt: now,
      lastMessagePreview: '請問幾點到場？',
      coupleUnread: 0,
      vendorUnread: 1,
    });
  };
  await inquiry('vsim-photo', '光影工作室 Light & Frame');
  await inquiry('vsim-mua', '凝妝化妝');
  await eventARef.collection('rundown').doc('task-photo').collection('vendorDelayReports').doc('delay-1').set({
    vendorUid: 'vsim-photo',
    delayMinutes: 20,
    note: '塞車',
    status: 'pending',
    createdAt: now,
  });

  return {
    coupleB,
    eventB,
    inviteEmail: 'v1@studio.hk',
    signInEmail: 'v1.studio@gmail.com',
    vendors: vendors.map((vendor) => ({
      uid: vendor.uid,
      email: vendor.email,
      name: vendor.name,
      category: vendor.category,
      status: vendor.status,
      plan: vendor.plan,
      signupStatus: vendor.signupStatus,
      hasAuth: vendor.auth,
    })),
  };
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const refusal = emulatorRefusalReason();
  if (refusal) {
    console.error(refusal);
    process.exit(2);
  }
  if (PROJECT_ID === PRODUCTION_PROJECT_ID) {
    console.error('Refusing to seed: project id is the production project.');
    process.exit(2);
  }

  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.FIREBASE_TOKEN;

  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');
  if (getApps().length === 0) {
    initializeApp({ projectId: PROJECT_ID });
  }
  const db = getFirestore();
  const auth = getAuth();
  const origin = process.env.WEDDING_APP_ORIGIN || 'http://127.0.0.1:5173';
  const ownerUid = 'wd-owner-a';
  const partnerUid = 'wd-owner-b';
  const eventId = 'wd-wedding';
  const otherEventId = 'wd-other-wedding';
  const now = Date.now();
  const linkExpiresAt = now + 30 * 24 * 60 * 60 * 1000;
  const findSeatExpiresAt = now + 18 * 60 * 60 * 1000;
  const findSeatToken = `wd${randomBytes(18).toString('base64url')}`;
  const expiredToken = `expired${randomBytes(16).toString('base64url')}`;

  const people = [
    { uid: ownerUid, email: 'owner.a@wedding.test', displayName: '陳大文', role: 'owner' },
    { uid: partnerUid, email: 'owner.b@wedding.test', displayName: '李小美', role: 'partner' },
    { uid: 'wd-helper-1', email: 'helper1@wedding.test', displayName: '接待一', role: 'helper' },
    { uid: 'wd-helper-2', email: 'helper2@wedding.test', displayName: '接待二', role: 'helper' },
    { uid: 'wd-helper-3', email: 'helper3@wedding.test', displayName: '接待三', role: 'helper' },
    { uid: 'wd-helper-revoked', email: 'helper.revoked@wedding.test', displayName: '已撤銷', role: 'revoked-helper' },
    { uid: 'wd-vendor-1', email: 'vendor1@wedding.test', displayName: '金龍酒席', role: 'vendor' },
  ];
  for (const person of people) {
    await ensureAuthUser(auth, person);
  }

  const userRoot = db.doc(`artifacts/${APP_ID}/users/${ownerUid}`);
  const eventRef = userRoot.collection('events').doc(eventId);
  await db.recursiveDelete(eventRef);

  const { guests, tables } = buildRoster();
  const receptionPerms = {
    canScan: true,
    canViewGuestList: true,
    canViewBudget: false,
    canViewChecklist: false,
    canViewPhotos: false,
    canUploadPhotos: false,
    canEditGuests: false,
    canViewGiftAmount: false,
  };

  await eventRef.set({
    name: '陳大文 & 李小美 婚禮',
    date: '2026-12-20',
    time: '18:30',
    venue: '九龍香格里拉大酒店',
    address: '香港九龍尖沙咀梳士巴利道64號',
    coOwners: [partnerUid],
    _ownerUid: ownerUid,
    budget: 350000,
  });
  await userRoot.collection('coOwners').doc(partnerUid).set({
    status: 'active',
    email: 'owner.b@wedding.test',
    displayName: '李小美',
  });
  await eventRef.collection('guestExperience').doc('public').set({
    schemaVersion: 1,
    hero: { coupleNames: '陳大文 & 李小美', dateLabel: '2026年12月20日' },
  });

  for (const helper of people.filter((p) => p.role === 'helper' || p.role === 'revoked-helper')) {
    await userRoot.collection('helpers').doc(helper.uid).set({
      ownerUid,
      helperUid: helper.uid,
      email: helper.email,
      displayName: helper.displayName,
      status: helper.role === 'revoked-helper' ? 'revoked' : 'active',
      eventId,
      eventName: '陳大文 & 李小美 婚禮',
      perms: receptionPerms,
      invitedAt: now,
      acceptedAt: now,
    });
  }

  await db.doc(`vendors/${people[6].uid}`).set({
    name: '金龍酒席',
    email: people[6].email,
    status: 'active',
    category: 'banquet',
  });

  for (const table of tables) {
    await eventRef.collection('tables').doc(table.id).set({
      label: table.label,
      shape: table.shape,
      capacity: table.capacity,
      tableCategory: table.tableCategory,
      x: table.x,
      y: table.y,
      rotation: table.rotation,
      source: table.source,
    });
  }

  let batch = db.batch();
  let ops = 0;
  const flush = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = db.batch();
    ops = 0;
  };
  const queue = async (ref, data) => {
    batch.set(ref, data);
    ops += 1;
    if (ops >= 400) await flush();
  };

  const shareLinks = [];
  for (const guest of guests) {
    const docData = {
      eventId,
      guestId: guest.guestId,
      name: guest.name,
      email: guest.email,
      phone: guest.phone,
      group: guest.tableId && tables.find((t) => t.id === guest.tableId)?.vip ? '主家' : '朋友',
      tableNumber: guest.tableNumber,
      headCount: guest.headCount,
      householdId: guest.householdId,
      isHouseholdParent: guest.isHouseholdParent === true,
      rsvpStatus: guest.rsvpStatus,
      rsvpPartySize: guest.rsvpPartySize,
      hasAttended: false,
      notes: guest.notes || '',
    };
    await queue(eventRef.collection('guests').doc(guest.docId), docData);
    await queue(
      eventRef.collection('guestDirectory').doc(guest.docId),
      receptionDirectoryProjection(docData),
    );
    if (guest.tableId) {
      await queue(eventRef.collection('tableAssignments').doc(guest.docId), {
        guestId: guest.docId,
        tableId: guest.tableId,
        assignedBy: ownerUid,
        assignedByRole: 'owner',
      });
    }
    if (shareLinks.length < 10 && guest.rsvpStatus !== 'declined') {
      const token = signLinkToken(ownerUid, eventId, guest.guestId, linkExpiresAt);
      shareLinks.push({
        docId: guest.docId,
        guestId: guest.guestId,
        name: guest.name,
        token,
        url: `${buildInvitationUrl(origin, ownerUid, eventId, guest.guestId)}&token=${encodeURIComponent(token)}`,
      });
    }
  }
  await flush();

  const otherRef = userRoot.collection('events').doc(otherEventId);
  await otherRef.set({
    name: '另一場婚禮',
    coOwners: [],
    _ownerUid: ownerUid,
  });
  await otherRef.collection('guests').doc('gst-other').set({
    eventId: otherEventId,
    guestId: 'GOTHER',
    name: '其他婚禮嘉賓',
    tableNumber: 'T01',
    hasAttended: false,
    headCount: 1,
    rsvpStatus: 'accepted',
  });

  const publicTables = tables.map((table) => ({
    id: table.id,
    label: table.label,
    shape: table.shape,
    capacity: table.capacity,
    x: table.x,
    y: table.y,
    rotation: table.rotation,
    tableCategory: table.tableCategory,
  }));
  await db.doc(`artifacts/${APP_ID}/seatingPublishers/${findSeatToken}`).set({
    ownerUid,
    eventId,
    expiresAt: findSeatExpiresAt,
  });
  await db.doc(`artifacts/${APP_ID}/publicSeating/${findSeatToken}`).set({
    eventId,
    expiresAt: findSeatExpiresAt,
    canvas: { width: 1200, height: 800 },
    tables: publicTables,
  });
  await db.doc(`artifacts/${APP_ID}/findSeatAssignments/${findSeatToken}`).set({
    expiresAt: findSeatExpiresAt,
  });
  await db.doc(`artifacts/${APP_ID}/seatingPublishers/${expiredToken}`).set({
    ownerUid,
    eventId,
    expiresAt: now - 60_000,
  });
  await db.doc(`artifacts/${APP_ID}/publicSeating/${expiredToken}`).set({
    eventId,
    expiresAt: now - 60_000,
    canvas: { width: 1200, height: 800 },
    tables: publicTables,
  });

  batch = db.batch();
  ops = 0;
  for (const guest of guests) {
    if (!guest.publishedTableId) continue;
    await queue(db.doc(`artifacts/${APP_ID}/findSeatAssignments/${findSeatToken}/rows/${guest.docId}`), {
      name: guest.name,
      tableId: guest.publishedTableId,
      tableLabel: guest.publishedTableLabel,
    });
  }
  await flush();

  const highlight = (guest) => ({
    docId: guest.docId,
    guestId: guest.guestId,
    name: guest.name,
    tableNumber: guest.tableNumber,
    tableId: guest.tableId,
    publishedTableLabel: guest.publishedTableLabel || null,
    rsvpStatus: guest.rsvpStatus,
    phone: guest.phone || null,
    qrUrl: buildInvitationUrl(origin, ownerUid, eventId, guest.guestId),
  });

  const vendorSide = await seedVendorSide(db, auth, { ownerUid, eventId, now });

  const manifest = {
    projectId: PROJECT_ID,
    appId: APP_ID,
    origin,
    password: SIM_PASSWORD,
    ownerUid,
    partnerUid,
    eventId,
    otherEventId,
    eventName: '陳大文 & 李小美 婚禮',
    people,
    findSeatToken,
    findSeatUrl: `${origin}/?find-seat=${encodeURIComponent(findSeatToken)}`,
    expiredFindSeatToken: expiredToken,
    expiredFindSeatUrl: `${origin}/?find-seat=${encodeURIComponent(expiredToken)}`,
    counts: {
      guests: guests.length,
      tables: tables.length,
      unassigned: guests.filter((g) => !g.tableId).length,
      declined: guests.filter((g) => g.rsvpStatus === 'declined').length,
      vipTables: tables.filter((t) => t.vip).length,
    },
    duplicates: guests.filter((g) => g.name === '陳小明').map(highlight),
    longName: highlight(guests[2]),
    english: [highlight(guests[3]), highlight(guests[4])],
    emoji: highlight(guests[5]),
    unassigned: guests.filter((g) => !g.tableId).slice(0, 3).map(highlight),
    declined: guests.filter((g) => g.rsvpStatus === 'declined').map(highlight),
    moved: highlight(guests[40]),
    partialParty: [100, 101, 102, 103].map((i) => highlight(guests[i])),
    phoneGuest: highlight(guests[6]),
    shareLinks,
    roster: guests.map((guest) => ({
      docId: guest.docId,
      guestId: guest.guestId,
      name: guest.name,
      tableNumber: guest.tableNumber,
      rsvpStatus: guest.rsvpStatus,
    })),
    otherEventGuest: {
      guestId: 'GOTHER',
      docId: 'gst-other',
      qrUrl: buildInvitationUrl(origin, ownerUid, otherEventId, 'GOTHER'),
    },
    sampleCheckIn: highlight(guests[20]),
    vendorSide,
  };

  const outPath = process.env.WEDDING_SEED_MANIFEST
    || path.resolve('.wedding-sim/seed.json');
  await mkdir(path.dirname(outPath), { recursive: true });
  const body = JSON.stringify(manifest, null, 2);
  await writeFile(outPath, body);
  await mkdir(path.resolve('test-results'), { recursive: true });
  await writeFile(path.resolve('test-results/wedding-seed.json'), body);
  console.log(`Seeded ${guests.length} guests into emulator project ${PROJECT_ID}.`);
  console.log(`Manifest: ${outPath}`);
  console.log(JSON.stringify(manifest.counts));
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
