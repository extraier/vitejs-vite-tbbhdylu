// guestExperience.ts
// ==================
//
// 2026-08-23 — Manus P2a: 4 server-authoritative callables for the
// guestExperience projection. PDF §3.2.
//
// Why this file is thin:
// All decision logic lives in `./guestExperience.pure.ts` so tests
// can import it without pulling in firebase-admin (see
// firebase-functions-testability skill Trap #1).
//
// The 4 callables:
//   - publishGuestExperience  — owner-side: draft → public projection
//   - getGuestPortalBootstrap — guest-side: minimal profile (no PII)
//   - respondToRsvp           — guest-side: RSVP write (only this path
//                                can write /guests/{id} fields now)
//   - saveGuestMessage        — guest-side: 心意 / message write
//
// PDF §3.2 also requires moving the red-packet UI to a payment-intent
// / confirmation callable. That's P2c (commit `confirmRedPacket`).
// Gift amounts are not copied off the guest doc. Bootstrap reads the
// caller's own guestGifts/{guestDocId} record (rules: that guest only).

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { randomUUID } from 'node:crypto';
import {
  MEDIA_LIMITS,
  mediaFolder,
  mediaUrl,
  referencedPaths,
  sanitizeInvitationContent,
  sniffMedia,
} from './invitationMedia.pure';

import {
  OwnershipError,
  LinkInvalidError,
  assertOwnerOrCoOwner,
  projectDraft,
  withEventHero,
  validateLinkShape,
  sanitizeRsvpRequest,
  mealChoiceIsAllowed,
  readInvitedCount,
  readRsvpDeadline,
  sanitizeRsvpSettings,
  RSVP_MAX_PARTY,
  sanitizeGuestMessage,
  buildBootstrapGuest,
} from './guestExperience.pure';
import { attachOwnGiftStatus } from './guestGifts.pure';
import { hasCustomInvitation } from './entitlementResolver';

const db = getFirestore();
const APP_ID = 'savetheday-production';
const REGION = 'us-central1';

// ---------------------------------------------------------------------------
// Doc refs (centralised so a future path-rename touches one line)
// ---------------------------------------------------------------------------

const eventRef = (ownerUid: string, eventId: string) =>
  db.doc(`artifacts/${APP_ID}/users/${ownerUid}/events/${eventId}`);

const experienceRef = (
  ownerUid: string,
  eventId: string,
  id: 'draft' | 'public',
) =>
  db.doc(
    `artifacts/${APP_ID}/users/${ownerUid}/events/${eventId}/guestExperience/${id}`,
  );

const linkRef = (ownerUid: string, authUid: string) =>
  db.doc(`artifacts/${APP_ID}/users/${ownerUid}/guestLinks/${authUid}`);

const guestRef = (ownerUid: string, eventId: string, guestDocId: string) =>
  db.doc(
    `artifacts/${APP_ID}/users/${ownerUid}/events/${eventId}/guests/${guestDocId}`,
  );

// ---------------------------------------------------------------------------
// 1. publishGuestExperience — owner-side, draft → public
// ---------------------------------------------------------------------------

export const publishGuestExperience = onCall(
  { region: REGION },
  async (req) => {
    if (!req.auth?.uid) {
      throw new HttpsError('unauthenticated', 'sign in required');
    }
    const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
    const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
    if (!ownerUid || !eventId) {
      throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
    }

    const [eventSnap, draftSnap] = await Promise.all([
      eventRef(ownerUid, eventId).get(),
      experienceRef(ownerUid, eventId, 'draft').get(),
    ]);

    try {
      assertOwnerOrCoOwner(eventSnap.data(), ownerUid, req.auth.uid);
    } catch (err) {
      if (err instanceof OwnershipError) {
        throw new HttpsError(err.code, err.message);
      }
      throw err;
    }

    if (!draftSnap.exists) {
      throw new HttpsError(
        'failed-precondition',
        'guest experience draft required',
      );
    }

    const projection = projectDraft(
      withEventHero(draftSnap.data() ?? {}, eventSnap.data()),
    );
    if (!projection) {
      throw new HttpsError(
        'failed-precondition',
        '請先喺婚禮設定填好婚禮名稱同日期',
      );
    }

    await experienceRef(ownerUid, eventId, 'public').set({
      ...projection,
      publishedAt: FieldValue.serverTimestamp(),
      publishedByUid: req.auth.uid,
    });
    return { ok: true };
  },
);

// ---------------------------------------------------------------------------
// 1b. saveRsvpSettings — owner-side, RSVP on/off, deadline and options
// ---------------------------------------------------------------------------
//
// Writes only the rsvp block, to the draft and the public projection
// together. A later publishGuestExperience copies draft over public,
// so both have to agree.

export const saveRsvpSettings = onCall({ region: REGION }, async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError('unauthenticated', 'sign in required');
  }
  const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
  const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
  if (!ownerUid || !eventId) {
    throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
  }
  const settings = sanitizeRsvpSettings(req.data ?? {});
  if (!settings) {
    throw new HttpsError('invalid-argument', 'invalid RSVP deadline');
  }

  const eventSnap = await eventRef(ownerUid, eventId).get();
  try {
    assertOwnerOrCoOwner(eventSnap.data(), ownerUid, req.auth.uid);
  } catch (err) {
    if (err instanceof OwnershipError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }

  const rsvp = {
    enabled: settings.enabled,
    deadlineAt:
      settings.deadlineMs === null
        ? null
        : Timestamp.fromMillis(settings.deadlineMs),
    allowPartySize: true,
    maxPartySize: RSVP_MAX_PARTY,
    mealOptions: settings.mealOptions,
    allowNote: settings.allowNote,
    askCeremony: settings.askCeremony,
  };
  const batch = db.batch();
  for (const id of ['draft', 'public'] as const) {
    batch.set(
      experienceRef(ownerUid, eventId, id),
      { schemaVersion: 1, rsvp, rsvpUpdatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
  await batch.commit();
  return { ok: true };
});

// Guest invitation look. 'plain' is the original single page; the others
// use the cover + tabs layout. Written to draft and public together, like
// the RSVP settings, so a later publish keeps the choice.
export const INVITATION_TEMPLATES = ['plain', 'hongbao', 'ivory', 'garden'] as const;

export const saveInvitationTheme = onCall({ region: REGION }, async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError('unauthenticated', 'sign in required');
  }
  const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
  const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
  const templateId = String(req.data?.templateId ?? '');
  if (!ownerUid || !eventId) {
    throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
  }
  if (!(INVITATION_TEMPLATES as readonly string[]).includes(templateId)) {
    throw new HttpsError('invalid-argument', 'unknown invitation template');
  }
  const eventSnap = await eventRef(ownerUid, eventId).get();
  try {
    assertOwnerOrCoOwner(eventSnap.data(), ownerUid, req.auth.uid);
  } catch (err) {
    if (err instanceof OwnershipError) {
      throw new HttpsError(err.code, err.message);
    }
    throw err;
  }
  const batch = db.batch();
  for (const id of ['draft', 'public'] as const) {
    batch.set(
      experienceRef(ownerUid, eventId, id),
      { schemaVersion: 1, theme: { templateId }, themeUpdatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
  await batch.commit();
  return { ok: true, templateId };
});

async function requireCouple(req: { auth?: { uid: string } | undefined; data?: unknown }) {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'sign in required');
  const data = (req.data ?? {}) as Record<string, unknown>;
  const ownerUid = String(data.ownerUid ?? '').trim().slice(0, 128);
  const eventId = String(data.eventId ?? '').trim().slice(0, 128);
  if (!ownerUid || !eventId || ownerUid.includes('/') || eventId.includes('/')) {
    throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
  }
  const eventSnap = await eventRef(ownerUid, eventId).get();
  try {
    assertOwnerOrCoOwner(eventSnap.data(), ownerUid, req.auth.uid);
  } catch (err) {
    if (err instanceof OwnershipError) throw new HttpsError(err.code, err.message);
    throw err;
  }
  return { uid: req.auth.uid, ownerUid, eventId, data };
}

// Couple uploads a cover/story photo or a music track. The type is read
// from the bytes; the file gets a random name and a download token (the
// folder stays closed by storage rules). Nothing is shown to guests until saveInvitationContent.
export const uploadInvitationMedia = onCall({ region: REGION, memory: '512MiB' }, async (req) => {
  const { uid, ownerUid, eventId, data } = await requireCouple(req);
  // Own photos and music are part of the custom invitation unlock
  // (HK$49, Premium, or one approved IG/FB post for this wedding).
  // The three built-in styles and the story text stay free.
  if (!(await hasCustomInvitation(ownerUid, eventId))) {
    throw new HttpsError('permission-denied', 'custom invitation locked');
  }
  const base64 = typeof data.base64 === 'string' ? data.base64 : '';
  const buffer = Buffer.from(base64, 'base64');
  const sniffed = sniffMedia(buffer);
  if (!sniffed) throw new HttpsError('invalid-argument', 'unsupported file type');
  if (buffer.length > MEDIA_LIMITS[sniffed.kind]) {
    throw new HttpsError('invalid-argument', `file too large (max ${MEDIA_LIMITS[sniffed.kind]} bytes)`);
  }
  const path = `${mediaFolder(ownerUid, eventId)}${randomUUID()}.${sniffed.ext}`;
  const token = randomUUID();
  const file = getStorage().bucket().file(path);
  await file.save(buffer, {
    contentType: sniffed.contentType,
    metadata: {
      cacheControl: 'public, max-age=31536000, immutable',
      metadata: { uploadedByUid: uid, firebaseStorageDownloadTokens: token },
    },
    resumable: false,
    validation: 'crc32c',
  });
  const url = mediaUrl(file.bucket.name, path, token);
  return { ok: true, url, kind: sniffed.kind };
});

// Saves cover photo, story and music to draft and public together (like
// the theme), then removes this event's uploaded files nothing uses.
export const saveInvitationContent = onCall({ region: REGION }, async (req) => {
  const { ownerUid, eventId, data } = await requireCouple(req);
  const bucket = getStorage().bucket();
  const content = sanitizeInvitationContent(data.content, bucket.name, ownerUid, eventId);
  const batch = db.batch();
  for (const id of ['draft', 'public'] as const) {
    batch.set(
      experienceRef(ownerUid, eventId, id),
      {
        schemaVersion: 1,
        theme: { coverUrl: content.coverUrl },
        story: content.story,
        music: content.music,
        contentUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
  await batch.commit();
  try {
    const keep = referencedPaths(content, bucket.name);
    const [files] = await bucket.getFiles({ prefix: mediaFolder(ownerUid, eventId) });
    await Promise.all(files.filter((f) => !keep.has(f.name)).map((f) => f.delete({ ignoreNotFound: true })));
  } catch (err) {
    console.warn('saveInvitationContent: cleanup skipped', err instanceof Error ? err.message : err);
  }
  return { ok: true, content };
});

// ---------------------------------------------------------------------------
// 2. getGuestPortalBootstrap — guest-side, minimal profile
// ---------------------------------------------------------------------------

export const getGuestPortalBootstrap = onCall(
  { region: REGION },
  async (req) => {
    if (!req.auth?.uid) {
      throw new HttpsError('unauthenticated', 'guest session required');
    }
    const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
    const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
    if (!ownerUid || !eventId) {
      throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
    }

    let linkGuestId: string;
    let guestDocId: string;
    try {
      const link = await linkRef(ownerUid, req.auth.uid).get();
      const verified = validateLinkShape(
        link.data() ?? null,
        ownerUid,
        eventId,
        req.auth.uid,
      );
      linkGuestId = verified.guestId;
      guestDocId = verified.guestDocId;
    } catch (err) {
      if (err instanceof LinkInvalidError) {
        throw new HttpsError('permission-denied', err.message, { reason: err.reason });
      }
      throw err;
    }

    const guestSnap = await guestRef(ownerUid, eventId, guestDocId).get();
    if (!guestSnap.exists) {
      throw new HttpsError('not-found', 'guest record not found');
    }

    const guest = buildBootstrapGuest(
      guestSnap.id,
      (guestSnap.data() ?? {}) as Parameters<typeof buildBootstrapGuest>[1],
      linkGuestId,
    );
    if (!guest) {
      throw new HttpsError('not-found', 'guest record not found');
    }

    const giftSnap = await db.doc(
      `artifacts/${APP_ID}/users/${ownerUid}/events/${eventId}/guestGifts/${guestDocId}`,
    ).get();
    return { guest: attachOwnGiftStatus(guest, giftSnap.data()) };
  },
);

// ---------------------------------------------------------------------------
// 3. respondToRsvp — guest-side, RSVP write
// ---------------------------------------------------------------------------

export const respondToRsvp = onCall({ region: REGION }, async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError('unauthenticated', 'guest session required');
  }
  const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
  const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
  if (!ownerUid || !eventId) {
    throw new HttpsError('invalid-argument', 'invalid RSVP request');
  }

  let guestDocId: string;
  let linkGuestId: string;
  try {
    const link = await linkRef(ownerUid, req.auth.uid).get();
    const verified = validateLinkShape(
      link.data() ?? null,
      ownerUid,
      eventId,
      req.auth.uid,
    );
    guestDocId = verified.guestDocId;
    linkGuestId = verified.guestId;
  } catch (err) {
    if (err instanceof LinkInvalidError) {
      throw new HttpsError('permission-denied', err.message, { reason: err.reason });
    }
    throw err;
  }

  // Load the public projection to gate RSVP on its policy fields
  // (enabled, deadline, mealOptions, allowPartySize, allowNote).
  const publicSnap = await experienceRef(ownerUid, eventId, 'public').get();
  if (!publicSnap.exists) {
    throw new HttpsError('failed-precondition', 'RSVP is unavailable');
  }
  const config = publicSnap.data()?.rsvp;
  if (!config || config.enabled !== true) {
    throw new HttpsError('failed-precondition', 'RSVP is unavailable');
  }
  const deadline = readRsvpDeadline(config.deadlineAt);
  if (deadline.state === 'invalid') {
    throw new HttpsError('failed-precondition', 'RSVP is unavailable');
  }
  if (deadline.state === 'set' && deadline.ms < Date.now()) {
    throw new HttpsError('deadline-exceeded', 'RSVP deadline passed');
  }

  // The party size is capped by this guest's own invitation, so the
  // row has to be read before the reply is accepted.
  const guestSnap = await guestRef(ownerUid, eventId, guestDocId).get();
  if (!guestSnap.exists || guestSnap.data()?.guestId !== linkGuestId) {
    throw new HttpsError('not-found', 'guest record not found');
  }

  const sanitized = sanitizeRsvpRequest(
    {
      status: req.data?.status,
      partySize: req.data?.partySize,
      mealChoice: req.data?.mealChoice,
      note: req.data?.note,
      ceremony: req.data?.ceremony,
    },
    {
      allowPartySize: config.allowPartySize === true,
      maxPartySize:
        typeof config.maxPartySize === 'number' ? config.maxPartySize : 1,
      allowNote: config.allowNote === true,
      invitedCount: readInvitedCount(guestSnap.data()?.headCount),
      askCeremony: config.askCeremony === true,
    },
  );
  if (!sanitized) {
    throw new HttpsError('invalid-argument', 'invalid RSVP request');
  }

  // Re-validate meal against the live projection's allowlist
  // (sanitizeRsvpRequest doesn't see it because meal options live
  // server-side, not on the request).
  if (
    !mealChoiceIsAllowed(sanitized.mealChoice, config.mealOptions ?? [])
  ) {
    throw new HttpsError('invalid-argument', 'invalid meal choice');
  }

  // update, not a merging set: a guest deleted a moment ago must not
  // come back as a row that only holds an RSVP.
  await guestRef(ownerUid, eventId, guestDocId).update({
    rsvpStatus: sanitized.status,
    rsvpPartySize: sanitized.partySize,
    rsvpMealChoice: sanitized.mealChoice,
    rsvpNote: sanitized.note,
    rsvpCeremonyStatus: sanitized.ceremony,
    rsvpUpdatedAt: FieldValue.serverTimestamp(),
  });
  return {
    ok: true,
    status: sanitized.status,
    partySize: sanitized.partySize,
    ceremony: sanitized.ceremony,
  };
});

// ---------------------------------------------------------------------------
// 4. saveGuestMessage — guest-side, message write
// ---------------------------------------------------------------------------

export const saveGuestMessage = onCall({ region: REGION }, async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError('unauthenticated', 'guest session required');
  }
  const ownerUid = String(req.data?.ownerUid ?? '').trim().slice(0, 128);
  const eventId = String(req.data?.eventId ?? '').trim().slice(0, 128);
  if (!ownerUid || !eventId) {
    throw new HttpsError('invalid-argument', 'ownerUid and eventId required');
  }

  let guestDocId: string;
  try {
    const link = await linkRef(ownerUid, req.auth.uid).get();
    const verified = validateLinkShape(
      link.data() ?? null,
      ownerUid,
      eventId,
      req.auth.uid,
    );
    guestDocId = verified.guestDocId;
  } catch (err) {
    if (err instanceof LinkInvalidError) {
      throw new HttpsError('permission-denied', err.message, { reason: err.reason });
    }
    throw err;
  }

  const { message } = sanitizeGuestMessage({ message: req.data?.message });

  await guestRef(ownerUid, eventId, guestDocId).set(
    {
      guestMessage: message,
      guestMessageUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  return { ok: true };
});
