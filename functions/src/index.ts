/**
 * Cloud Functions — Guest Link Issuance & Redemption
 * ==================================================
 *
 * Why this exists
 * ---------------
 * Without server-side signing, the guest URL ?o=UID&e=EID&g=GID is trivial
 * to tamper with: anyone who learns one couple's Firebase UID can read
 * their guests list. This module replaces that with a single signed token
 * ?t=<HMAC> that the client redeems into a guestLinks document. From that
 * point on, auth.uid IS the credential — no more raw UIDs in URLs.
 *
 * HMAC secret
 * -----------
 * Configure via:
 *   firebase functions:secrets:set HMAC_KEY
 * Default falls back to a built-in dev secret if not set (DO NOT ship that).
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, FieldPath, Timestamp } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import * as crypto from 'crypto';
import { resolveGuestLinkTtlHours } from './guestLinkTtl';
import { guestLinkIndexDocPath, readGuestLinkIndexPath } from './guestLinkIndex.pure';
import { evaluateGuestLinkIssue } from './guestLinkIssue.pure';
import { readExpiresAtMillis } from './guestExperience.pure';
import {
  collectVendorNameHits,
  normalizeVendorSearchCap,
  vendorSearchDenial,
  VENDOR_SEARCH_MAX_SCAN,
  VENDOR_SEARCH_PAGE_SIZE,
} from './vendorSearch.pure';

initializeApp();
const db = getFirestore();

// 2026-07-18 — Cloud functions were reading/writing under
// `.collection('artifacts').doc(appId)` (random doc ID). Every Firestore
// read+write from the client SDK goes to
// `.doc('savetheday-production')`. So the functions were creating
// docs in a parallel, isolated namespace that no client could
// ever see. Fix: every CF that touches /artifacts must hard-code
// `appId = 'savetheday-production'` (matching the constant in the
// front-end lib/firebase.ts) so the function writes land where
// the client reads. Without this, `inviteHelper`, `acceptHelperInvite`,
// issueGuestLink, redeemGuestLink, vendor profile sync, etc.
// silently fail to land data the user can see.
const appId = 'savetheday-production';

const HMAC_KEY = defineSecret('LINK_SECRET');

// HMAC-SHA256 of `${ownerUid}|${eventId}|${guestId}|${expiresAt}`.
// Mirrors the client-side token signer so QR codes can be verified offline
// (e.g. for a future printer integration).
export function signGuestLink(
  secret: string,
  ownerUid: string,
  eventId: string,
  guestId: string,
  expiresAt: number,
): string {
  const payload = `${ownerUid}|${eventId}|${guestId}|${expiresAt}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyGuestLink(
  secret: string,
  token: string,
  ownerUid: string,
  eventId: string,
  guestId: string,
  expiresAt: number,
): boolean {
  const expected = signGuestLink(secret, ownerUid, eventId, guestId, expiresAt);
  // Constant-time compare
  if (expected.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'));
}

/**
 * issueGuestLink — owner-only.
 * Generates a signed token and writes a guestLinks document.
 * Client then embeds ?t=<token> in the QR-code URL.
 */
export const issueGuestLink = onCall(
  { secrets: [HMAC_KEY], cors: true, region: "us-central1" },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const { eventId, guestId, ttlHours: rawTtl } = req.data as {
      eventId: string;
      guestId: string;
      ttlHours?: unknown;
    };
    if (!eventId || !guestId) {
      throw new HttpsError('invalid-argument', 'eventId and guestId required.');
    }
    let ttlHours: number;
    try {
      ttlHours = resolveGuestLinkTtlHours(rawTtl);
    } catch (err) {
      throw new HttpsError('invalid-argument', (err as Error).message);
    }

    const ownerUid = req.auth.uid;
    const nowMs = Date.now();
    const expiresAtMs = nowMs + ttlHours * 3600 * 1000;
    const located = await locateGuestForLink(ownerUid, eventId, guestId);
    const decision = evaluateGuestLinkIssue({
      ownerUid,
      eventId,
      guestId,
      eventExists: located.eventExists,
      guestDocId: located.guestDocId,
      ambiguousGuest: located.ambiguousGuest,
      expiresAtMs,
      nowMs,
    });
    if (!decision.ok) {
      throw new HttpsError(decision.code, decision.message);
    }

    const secret = HMAC_KEY.value();
    const token = signGuestLink(secret, ownerUid, eventId, guestId, decision.expiresAtMs);

    // Persist as a doc keyed by a random ID (NOT auth.uid — the guest
    // hasn't redeemed yet). The client receives the docId + token and
    // embeds them in the QR URL.
    // expiresAt is a Timestamp so rules (`expiresAt > request.time`)
    // and validateLinkShape agree with verifyShareToken.
    const linkRef = db
      .collection('artifacts').doc(appId) // any appId
      .collection('users').doc(ownerUid)
      .collection('guestLinks').doc();

    const indexRef = db.doc(guestLinkIndexDocPath(appId, linkRef.id));
    const batch = db.batch();
    batch.set(linkRef, {
      ownerUid,
      eventId,
      guestId,
      guestDocId: decision.guestDocId,
      expiresAt: Timestamp.fromMillis(decision.expiresAtMs),
      token,
      redeemedByUid: null,
      redeemedAt: null,
      revoked: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.set(indexRef, {
      ownerUid,
      eventId,
      guestId,
      path: linkRef.path,
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    return { linkId: linkRef.id, token, expiresAt: decision.expiresAtMs };
  },
);

/**
 * The guest must already exist on the caller's event. Matches
 * verifyShareToken: prefer the guestId field, then the doc id.
 */
async function locateGuestForLink(
  ownerUid: string,
  eventId: string,
  guestId: string,
): Promise<{ eventExists: boolean; guestDocId: string | null; ambiguousGuest: boolean }> {
  const eventRef = db
    .collection('artifacts').doc(appId)
    .collection('users').doc(ownerUid)
    .collection('events').doc(eventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) {
    return { eventExists: false, guestDocId: null, ambiguousGuest: false };
  }
  const guests = eventRef.collection('guests');
  const byField = await guests.where('guestId', '==', guestId).limit(2).get();
  if (byField.size > 1) {
    return { eventExists: true, guestDocId: null, ambiguousGuest: true };
  }
  if (byField.size === 1) {
    return { eventExists: true, guestDocId: byField.docs[0].id, ambiguousGuest: false };
  }
  const byId = await guests.doc(guestId).get();
  if (byId.exists) {
    return { eventExists: true, guestDocId: byId.id, ambiguousGuest: false };
  }
  return { eventExists: true, guestDocId: null, ambiguousGuest: false };
}

/**
 * redeemGuestLink — guest calls this after scanning the QR.
 * Verifies the HMAC, checks expiry, and atomically claims the link by
 * setting redeemedByUid = auth.uid. Then the rules engine takes over:
 * every subsequent read/write uses auth.uid == redeemedByUid.
 */
export const redeemGuestLink = onCall(
  { secrets: [HMAC_KEY], cors: true, region: "us-central1" },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const { linkId, token } = req.data as { linkId: string; token: string };
    if (!linkId || !token) {
      throw new HttpsError('invalid-argument', 'linkId and token required.');
    }

    const authUid = req.auth.uid;
    const indexRef = db.doc(guestLinkIndexDocPath(appId, linkId));

    const claimed = await db.runTransaction(async (tx) => {
      const indexSnap = await tx.get(indexRef);
      const indexedPath = readGuestLinkIndexPath(indexSnap.data());
      if (!indexSnap.exists || !indexedPath) {
        return { error: { code: 'not-found' as const, message: 'Invalid link.' } };
      }
      const linkRef = db.doc(indexedPath);
      const linkSnap = await tx.get(linkRef);
      if (!linkSnap.exists) {
        return { error: { code: 'not-found' as const, message: 'Invalid link.' } };
      }
      const link = linkSnap.data()!;
      if (link.revoked) {
        return { error: { code: 'permission-denied' as const, message: 'Link revoked.' } };
      }
      const expiresMs = readExpiresAtMillis(link.expiresAt);
      if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
        return { error: { code: 'deadline-exceeded' as const, message: 'Link expired.' } };
      }
      if (link.redeemedByUid && link.redeemedByUid !== authUid) {
        return { error: { code: 'already-exists' as const, message: 'Link already redeemed by another device.' } };
      }
      if (!verifyGuestLink(
        HMAC_KEY.value(),
        token,
        link.ownerUid,
        link.eventId,
        link.guestId,
        expiresMs,
      )) {
        return { error: { code: 'permission-denied' as const, message: 'Invalid signature.' } };
      }

      // Atomic claim. The rules check `auth.uid == doc.id` for guestLinks,
      // so we MUST move the doc into a slot keyed by auth.uid.
      const ownerUid = link.ownerUid as string;
      let guestDocId = typeof link.guestDocId === 'string' ? link.guestDocId : '';
      if (!guestDocId && typeof link.guestId === 'string' && typeof link.eventId === 'string') {
        const guests = db
          .collection('artifacts').doc(appId)
          .collection('users').doc(ownerUid)
          .collection('events').doc(link.eventId)
          .collection('guests');
        const byField = await tx.get(guests.where('guestId', '==', link.guestId).limit(1));
        if (!byField.empty) guestDocId = byField.docs[0].id;
        else {
          const byId = await tx.get(guests.doc(link.guestId));
          if (byId.exists) guestDocId = byId.id;
        }
      }
      if (!guestDocId) {
        return { error: { code: 'not-found' as const, message: 'Guest not found on this event.' } };
      }
      const newRef = db
        .collection('artifacts').doc(appId)
        .collection('users').doc(ownerUid)
        .collection('guestLinks').doc(authUid);
      tx.set(newRef, {
        ...link,
        // Always a Timestamp, including legacy links stored as epoch ms.
        expiresAt: Timestamp.fromMillis(expiresMs),
        guestDocId,
        redeemedByUid: authUid,
        redeemedAt: FieldValue.serverTimestamp(),
      });
      if (linkRef.path !== newRef.path) tx.delete(linkRef);
      tx.set(indexRef, {
        ownerUid,
        eventId: link.eventId,
        guestId: link.guestId,
        path: newRef.path,
        redeemedByUid: authUid,
      }, { merge: true });
      return { ownerUid, eventId: link.eventId as string, guestId: link.guestId as string };
    });

    if ('error' in claimed && claimed.error) {
      throw new HttpsError(claimed.error.code, claimed.error.message);
    }
    return claimed;
  },
);

/**
 * revokeGuestLink — owner can kill a leaked link before redemption.
 */
export const revokeGuestLink = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { linkId } = req.data as { linkId: string };
  if (!linkId) throw new HttpsError('invalid-argument', 'linkId required.');

  const indexRef = db.doc(guestLinkIndexDocPath(appId, linkId));
  const revoked = await db.runTransaction(async (tx) => {
    const indexSnap = await tx.get(indexRef);
    const indexedPath = readGuestLinkIndexPath(indexSnap.data());
    if (!indexSnap.exists || !indexedPath) {
      return { error: { code: 'not-found' as const, message: 'Invalid link.' } };
    }
    const linkRef = db.doc(indexedPath);
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      return { error: { code: 'not-found' as const, message: 'Invalid link.' } };
    }
    if (linkSnap.data()!.ownerUid !== req.auth!.uid) {
      return { error: { code: 'permission-denied' as const, message: 'Not your link.' } };
    }
    tx.update(linkRef, { revoked: true });
    return { ok: true as const };
  });
  if ('error' in revoked && revoked.error) {
    throw new HttpsError(revoked.error.code, revoked.error.message);
  }
  return { ok: true };
});

// =============================================================================
// Helpers — 兄弟姊妹 permission system
// =============================================================================
//
// Unlike guests (who use single-use QR tokens), helpers register their own
// Firebase Auth account and sign in directly. The owner invites them by email,
// which creates a `helpers/{helperUid}` doc with their permissions. The rules
// engine then enforces per-tab access based on the perms flags.

import { getAuth } from 'firebase-admin/auth';
import {
  buildHelperReinviteDoc,
  classifyExistingHelperInvite,
  resolveHelperInviteAcceptance,
} from './helperInvitePure';

// All possible helper permissions. Kept in sync with the client UI.
export const HELPER_PERMS = [
  'canScan',
  'canViewGuestList',
  'canViewBudget',
  'canViewChecklist',
  'canViewPhotos',
  'canUploadPhotos',
  'canEditGuests',
  'canViewGiftAmount',
] as const;

export type HelperPerm = (typeof HELPER_PERMS)[number];

export type HelperPerms = Record<HelperPerm, boolean>;

function defaultHelperPerms(): HelperPerms {
  return {
    canScan: false,
    canViewGuestList: false,
    canViewBudget: false,
    canViewChecklist: false,
    canViewPhotos: false,
    canUploadPhotos: false,
    canEditGuests: false,
    canViewGiftAmount: false,
  };
}

/**
 * inviteHelper — owner-only.
 * Looks up the Firebase Auth user by email, creates a helpers/{uid} doc.
 * The helper sees this doc when they next open the app (status='invited').
 * They can then call acceptHelperInvite to flip status to 'active'.
 *
 * If the email isn't registered yet, we still write a placeholder doc keyed
 * by email (not uid) — when the user later signs up with that email, the
 * client detects the placeholder and migrates it to a uid-keyed doc.
 */
export const inviteHelper = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const { email, displayName, perms, phone, eventId } = req.data as {
    email: string;
    displayName: string;
    phone?: string;
    perms: Partial<HelperPerms>;
    // 2026-08-15 — Vendor and Helper Onboarding & Assignment
    // Architecture Audit (P0-B). eventId is required: every
    // helper invitation must scope to a specific wedding so
    // the Helper Dashboard's event-scoped queries can find
    // the assigned work. Without eventId the helper lands in
    // an empty workspace after accepting.
    eventId: string;
  };

  if (!email || !displayName) {
    throw new HttpsError('invalid-argument', 'email and displayName required.');
  }
  const normalizedEmail = email.trim().toLowerCase();

  // 2026-08-15 — Helper onboarding audit (P0-B). Require eventId
  // on every invite. The dashboard's per-event queries would
  // silently no-op without it. Validate ownership too so a
  // malicious client can't invite helpers into another owner's
  // event.
  if (!eventId || typeof eventId !== 'string') {
    throw new HttpsError('invalid-argument', 'eventId required. Pick a current wedding first.');
  }
  const eventRef = db
    .collection('artifacts').doc(appId)
    .collection('users').doc(req.auth.uid)
    .collection('events').doc(eventId);
  const eventSnap = await eventRef.get();
  if (!eventSnap.exists) {
    throw new HttpsError('not-found', 'Event not found or not owned by caller.');
  }
  const eventName = (eventSnap.data()?.name as string | undefined) || '';

  // Merge incoming perms with defaults (so missing flags are explicitly false).
  const mergedPerms = { ...defaultHelperPerms(), ...perms };

  const ownerUid = req.auth.uid;

  // Try to find an existing Firebase Auth user with this email.
  let helperUid: string | null = null;
  try {
    const userRecord = await getAuth().getUserByEmail(normalizedEmail);
    helperUid = userRecord.uid;
  } catch (err: unknown) {
    // User not registered yet — write to a placeholder.
    const code = (err as { code?: string }).code;
    if (code !== 'auth/user-not-found') {
      throw err;
    }
  }

  const helperDoc = {
    ownerUid,
    // 2026-08-15 — Helper onboarding audit (P0-B). Stash eventId
    // + eventName on every helper doc. acceptHelperInvite copies
    // these through to the helpers/{uid} collection via the
    // `...data` spread, so the active assignment has them too.
    eventId,
    eventName,
    // 2026-08-15 — Helper onboarding audit (P1 — pendingInvites
    // collision). Stamp `kind: 'helper'` so acceptHelperInvite's
    // collection-group scan can filter out vendor pending invites
    // that share the same generic collection name. Vendors stamp
    // `kind: 'vendor'` (or remain unset for legacy records). The
    // acceptance path requires `kind == 'helper'`.
    kind: 'helper' as const,
    email: normalizedEmail,
    displayName,
    phone: phone ?? null,
    status: 'invited',
    perms: mergedPerms,
    invitedAt: FieldValue.serverTimestamp(),
    acceptedAt: null,
    revokedAt: null,
    invitedByUid: ownerUid,
    helperUid,  // null if user hasn't signed up yet
  };

  let preservedActive = false;
  if (helperUid) {
    // User exists — write to helpers/{uid}. A second invite must not
    // demote someone who already accepted: status, acceptedAt, and
    // helperUid stay. Perms, name, and event still update.
    const helperRef = db
      .collection('artifacts').doc(appId)
      .collection('users').doc(ownerUid)
      .collection('helpers').doc(helperUid);
    const existingSnap = await helperRef.get();
    const planned = buildHelperReinviteDoc({
      existing: existingSnap.exists
        ? (existingSnap.data() as Record<string, unknown>)
        : null,
      next: helperDoc,
    });
    preservedActive = planned.preservedActive;
    await helperRef.set(planned.doc);
  } else {
    // User not registered yet — write to a pendingInvites collection.
    // When they later sign up with this email, acceptHelperInvite
    // migrates it.
    await db
      .collection('artifacts').doc(appId)
      .collection('users').doc(ownerUid)
      .collection('pendingInvites').doc(normalizedEmail)
      .set(helperDoc);
  }

  // 2026-07-18 — Note on email delivery. We intentionally do NOT
  // generate the email magic link from the cloud function for two
  // reasons:
  //   1. `getAuth().generateSignInWithEmailLink()` returns a deep
  //      link but does NOT auto-send email. Sending requires either
  //      a third-party email provider (SendGrid/Resend) or the
  //      client-side `sendSignInLinkToEmail()` which auto-delivers
  //      through Firebase's built-in templates.
  //   2. Calling sendSignInLinkToEmail from a CF requires admin
  //      SDK's `sendCustomEmailVerification` or building our own
  //      SMTP — out of scope for this fix.
  // The actual email delivery happens client-side right after this
  // CF returns — see `handleInvite` in HelperManager.jsx.

  return {
    ok: true,
    helperUid,
    pendingEmailRegistration: !helperUid,
    alreadyActive: preservedActive,
  };
});

/**
 * acceptHelperInvite — called by the helper after signing in.
 * If the helper signed up using an email that has a pendingInvite, this
 * migrates it to helpers/{uid} and sets status='active'.
 */
export const acceptHelperInvite = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const authUid = req.auth.uid;
  const authEmail = req.auth.token.email?.toLowerCase();
  if (!authEmail) {
    throw new HttpsError('invalid-argument', 'Auth user has no email.');
  }

  // Find helper invites addressed to this email.
  //
  // kind == 'helper' keeps ordinary vendor outreach docs out of
  // the candidate set. It is not sufficient on its own: a client
  // can stamp kind: 'helper' on a doc under their own user, or
  // on /vendors/{slug}/pendingInvites. acceptHelperDocs ignores
  // body.ownerUid and accepts only docs whose path is
  // artifacts/{appId}/users/{ownerUid}/pendingInvites/{id} and
  // whose body ownerUid matches that path owner.
  const pending = await db
    .collectionGroup('pendingInvites')
    .where('email', '==', authEmail)
    .where('kind', '==', 'helper')
    .get();

  // Registered invitees never get a pendingInvites doc. Their invite
  // is helpers/{uid} with status 'invited'. An empty pending query is
  // not "no invite" until that collection is checked too.
  //
  // 2026-12-07 — email-keyed invites need a verified email. Otherwise
  // anyone who signs up first with the invitee's address (email +
  // password sign-up does not verify) inherits the helper perms.
  // Email-link and Google sign-ins are verified, so the normal flow
  // is unchanged. helpers/{uid} invites are bound by uid, not email.
  const emailVerified = req.auth.token.email_verified === true;
  try {
    return await acceptHelperDocs(emailVerified ? pending.docs : [], authUid, authEmail);
  } catch (err) {
    if (!emailVerified && !pending.empty) {
      throw new HttpsError(
        'failed-precondition',
        '請先驗證你的電郵地址，然後再接受邀請。 (Please verify your email address first, then accept the invite again.)',
      );
    }
    throw err;
  }
});

// Shared acceptance body. ownerUid always comes from the document
// path (artifacts/{appId}/users/{ownerUid}/pendingInvites/{id} or
// helpers/{authUid}), never from the body. A body ownerUid that
// disagrees with the path is a forge and that doc is skipped.
async function acceptHelperDocs(
  pendingDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  authUid: string,
  authEmail: string,
) {
  const existingHelpers = await db
    .collectionGroup('helpers')
    .where('helperUid', '==', authUid)
    .get();

  if (pendingDocs.length === 0 && existingHelpers.empty) {
    throw new HttpsError('not-found', 'No helper invite found for this email.');
  }

  const batch = db.batch();
  const accepted: { ownerUid: string; perms: HelperPerms; eventId: string }[] = [];
  const writtenHelperPaths = new Set<string>();
  const existingByPath = new Map(existingHelpers.docs.map((doc) => [doc.ref.path, doc]));

  for (const doc of pendingDocs) {
    const decision = resolveHelperInviteAcceptance({
      path: doc.ref.path,
      data: doc.data() as Record<string, unknown>,
      authEmail,
      expectedAppId: appId,
    });
    if (!decision.ok) {
      console.warn('[acceptHelperInvite] rejected invite', {
        reason: decision.reason,
        path: doc.ref.path,
      });
      continue;
    }

    const eventSnap = await db
      .collection('artifacts').doc(appId)
      .collection('users').doc(decision.ownerUid)
      .collection('events').doc(decision.eventId)
      .get();
    if (!eventSnap.exists) {
      console.warn('[acceptHelperInvite] rejected invite with unknown event', {
        path: doc.ref.path,
        eventId: decision.eventId,
      });
      continue;
    }

    const newRef = db
      .collection('artifacts').doc(appId)
      .collection('users').doc(decision.ownerUid)
      .collection('helpers').doc(authUid);

    const alreadyActive = existingByPath.get(newRef.path)?.data()?.status === 'active';
    if (alreadyActive) {
      // A stale email invite must not overwrite an active helper.
      batch.delete(doc.ref);
    } else {
      batch.set(newRef, {
        ...doc.data(),
        ownerUid: decision.ownerUid,
        eventId: decision.eventId,
        email: decision.email,
        helperUid: authUid,
        status: 'active',
        acceptedAt: FieldValue.serverTimestamp(),
      });
      batch.delete(doc.ref);
    }
    writtenHelperPaths.add(newRef.path);

    accepted.push({
      ownerUid: decision.ownerUid,
      perms: decision.perms as HelperPerms,
      eventId: decision.eventId,
    });
  }

  for (const doc of existingHelpers.docs) {
    if (writtenHelperPaths.has(doc.ref.path)) continue;
    const decision = classifyExistingHelperInvite({
      path: doc.ref.path,
      data: doc.data() as Record<string, unknown>,
      authUid,
      authEmail,
      expectedAppId: appId,
    });
    if (!decision.ok) {
      if (decision.reason !== 'status' && decision.reason !== 'uid' && decision.reason !== 'not-helper-path') {
        console.warn('[acceptHelperInvite] rejected helper doc', {
          reason: decision.reason,
          path: doc.ref.path,
        });
      }
      continue;
    }

    const eventSnap = await db
      .collection('artifacts').doc(appId)
      .collection('users').doc(decision.ownerUid)
      .collection('events').doc(decision.eventId)
      .get();
    if (!eventSnap.exists) {
      console.warn('[acceptHelperInvite] rejected invite with unknown event', {
        path: doc.ref.path,
        eventId: decision.eventId,
      });
      continue;
    }

    batch.update(doc.ref, {
      status: 'active',
      acceptedAt: FieldValue.serverTimestamp(),
      helperUid: authUid,
    });
    accepted.push({
      ownerUid: decision.ownerUid,
      perms: decision.perms as HelperPerms,
      eventId: decision.eventId,
    });
  }

  if (accepted.length === 0) {
    throw new HttpsError('permission-denied', 'No valid helper invite for this account.');
  }

  await batch.commit();
  return { ok: true, accepted };
}

/**
 * revokeHelper — owner-only. Marks a helper's status as 'revoked'.
 * The helper can no longer access the owner's data (rules check status == 'active').
 */
export const revokeHelper = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const { helperUid } = req.data as { helperUid: string };
  if (!helperUid) throw new HttpsError('invalid-argument', 'helperUid required.');

  const helperRef = db
    .collection('artifacts').doc(appId)
    .collection('users').doc(req.auth.uid)
    .collection('helpers').doc(helperUid);

  const snap = await helperRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Helper not found.');

  await helperRef.update({
    status: 'revoked',
    revokedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

/**
 * updateHelperPerms — owner-only. Updates the perms on a helper's doc.
 * The helper sees the new perms on their next page refresh.
 */
export const updateHelperPerms = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const { helperUid, perms } = req.data as {
    helperUid: string;
    perms: Partial<HelperPerms>;
  };

  if (!helperUid || !perms) {
    throw new HttpsError('invalid-argument', 'helperUid and perms required.');
  }

  // Validate all keys are valid perm names.
  for (const key of Object.keys(perms)) {
    if (!(HELPER_PERMS as readonly string[]).includes(key)) {
      throw new HttpsError('invalid-argument', `Unknown perm: ${key}`);
    }
  }

  const helperRef = db
    .collection('artifacts').doc(appId)
    .collection('users').doc(req.auth.uid)
    .collection('helpers').doc(helperUid);

  const snap = await helperRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Helper not found.');

  // Merge into existing perms (don't unset flags the owner didn't touch).
  const currentPerms = snap.data()!.perms as HelperPerms;
  await helperRef.update({
    perms: { ...currentPerms, ...perms },
  });

  return { ok: true };
});
/**
 * linkVendorContact — owner-only. Re-stamps `linkedVendorUid` on a
 * vendorContact whose catalog link was previously erased (e.g. the
 * 2026-08-09 incident where `handleAddVendorContact` defaulted
 * `linkedVendorUid` to null instead of preserving the picked
 * vendor's id). Same validation as a fresh link: the vendor doc
 * must exist at `/vendors/{vendorUid}`. The owner can also pass
 * `dryRun: true` to preview which vendor would be linked without
 * writing — useful for a "重新連結商戶" UI control that lets the
 * couple confirm before stamping.
 *
 * Audit fields stamped on write:
 *   linkedVendorUid   — the vendor's uid (slug)
 *   invitationAccepted — true (the link is restored)
 *   linkedAt          — server timestamp
 *   linkSource        — 'manual-relink' (vs 'catalog-pick' for fresh adds)
 */
export const linkVendorContact = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const { contactId, vendorUid, dryRun } = req.data as {
    contactId: string;
    vendorUid: string;
    dryRun?: boolean;
  };

  if (!contactId || !vendorUid) {
    throw new HttpsError('invalid-argument', 'contactId and vendorUid required.');
  }

  const ownerUid = req.auth.uid;

  // Validate ownership of the contact. Path-bound ownerUid matches
  // the caller for owner-scoped reads (rules check `isOwner(ownerUid)`).
  const contactRef = db
    .collection('artifacts').doc(appId)
    .collection('users').doc(ownerUid)
    .collection('vendorContacts').doc(contactId);

  const contactSnap = await contactRef.get();
  if (!contactSnap.exists) {
    throw new HttpsError('not-found', 'Contact not found.');
  }
  const contactData = contactSnap.data()!;

  // Validate the vendor exists at /vendors/{vendorUid}. The
  // vendor directory is publicly readable so this is a cheap
  // existence check.
  const vendorRef = db.collection('vendors').doc(vendorUid);
  const vendorSnap = await vendorRef.get();
  if (!vendorSnap.exists) {
    throw new HttpsError('not-found', `Vendor ${vendorUid} not found in directory.`);
  }
  const vendorData = vendorSnap.data()!;

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldLink: {
        contactId,
        vendorUid,
        vendorName: vendorData.name || vendorUid,
        vendorCategory: vendorData.category || '',
        currentLinkedVendorUid: contactData.linkedVendorUid || null,
      },
    };
  }

  await contactRef.update({
    linkedVendorUid: vendorUid,
    invitationAccepted: true,
    linkedAt: FieldValue.serverTimestamp(),
    linkSource: 'manual-relink',
    // 2026-08-15 — also stamp vendorName from the directory
    // doc so the contact card shows the canonical name (in
    // case the contact's local vendorName had been hand-edited
    // or stale). Don't overwrite the contact's own notes.
    vendorName: vendorData.name || contactData.vendorName || vendorUid,
  });

  return {
    ok: true,
    linked: {
      contactId,
      vendorUid,
      vendorName: vendorData.name || vendorUid,
      vendorCategory: vendorData.category || '',
    },
  };
});

/**
 * searchVendorsByName — signed-in directory lookup for the
 * "重新連結商戶" picker.
 *
 * Auth: any non-anonymous signed-in caller. /vendors is already
 * world-readable, so this is not an owner-data boundary. The
 * owner check lives on linkVendorContact, which only updates
 * vendorContacts under the caller's own uid. Anonymous guest
 * sessions are rejected.
 *
 * Name match is a case-insensitive substring. Firestore cannot
 * express that, so we page by document id until `cap` hits are
 * filled or VENDOR_SEARCH_MAX_SCAN docs have been read. Category
 * is filtered in the same pass (no composite index required).
 */
export const searchVendorsByName = onCall({ cors: true, region: "us-central1" }, async (req) => {
  const denial = vendorSearchDenial(req.auth);
  if (denial === 'unauthenticated') throw new HttpsError('unauthenticated', 'Sign in first.');
  if (denial === 'permission-denied') {
    throw new HttpsError('permission-denied', 'Sign in with a couple account to search vendors.');
  }

  const { name, category, limit } = req.data as {
    name?: string;
    category?: string;
    limit?: number;
  };

  const cap = normalizeVendorSearchCap(limit);
  const needle = String(name || '');
  const hits = await collectVendorNameHits({
    cap,
    needle,
    category: typeof category === 'string' ? category : '',
    maxScan: VENDOR_SEARCH_MAX_SCAN,
    pageSize: VENDOR_SEARCH_PAGE_SIZE,
    fetchPage: async (cursor, pageSize) => {
      let q = db.collection('vendors').orderBy(FieldPath.documentId()).limit(pageSize);
      if (cursor) q = q.startAfter(cursor);
      const snap = await q.get();
      return {
        rows: snap.docs.map((d) => ({
          id: d.id,
          name: d.get('name'),
          category: d.get('category'),
          serviceAreaCity: d.get('serviceAreaCity'),
          status: d.get('status'),
          cursor: d,
        })),
        exhausted: snap.size < pageSize,
      };
    },
  });

  return { ok: true, hits };
});
// ─── Admin Bootstrap ─────────────────────────────────────────────────────
//
// selfPromoteAdmin is NOT open to every signed-in user. It requires:
//   - a non-anonymous account
//   - a verified email
//   - that email on the ADMIN_BOOTSTRAP_EMAILS secret (comma-separated)
//   - no admin already present
//   - the one-time Firestore lock at
//     artifacts/{appId}/adminBootstrap/lock
// An empty or unset allowlist rejects every caller (fail closed).
// Set the secret later with:
//   firebase functions:secrets:set ADMIN_BOOTSTRAP_EMAILS
// Value: comma-separated verified emails. Do not commit the value.
//
// grantAdmin promotes or demotes someone else. It refuses to remove
// the last remaining admin, and it refuses anonymous or unverified
// promotion targets. Callers cannot change their own admin flag.
//
// Usage from the browser console while signed in as an admin:
//   const { getFunctions, httpsCallable } = await import('firebase/functions');
//   const fn = httpsCallable(getFunctions(), 'grantAdmin');
//   const r = await fn({ uid: 'TARGET_UID', admin: true });
//   console.log(r.data);

import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import {
  adminMutationLockHeld,
  bootstrapDenial,
  bootstrapLockDecision,
  countAdminsInPage,
  demotionLeavesZeroAdmins,
  grantTargetDenial,
  mergeAdminClaim,
  ownAdminChangeMessage,
  pageHasAdmin,
  parseBootstrapAllowlist,
  type BootstrapDenial,
} from './adminClaims';

const ADMIN_BOOTSTRAP_EMAILS = defineSecret('ADMIN_BOOTSTRAP_EMAILS');
const ADMIN_BOOTSTRAP_LOCK = `artifacts/${appId}/adminBootstrap/lock`;
const ADMIN_MUTATION_LOCK = `artifacts/${appId}/adminBootstrap/mutation`;

// Restore 2026-07-02: re-export sendInvitations (defined in invitations.ts)
export * from './invitations';

// 2026-08-23 — Manus P2a: server-authoritative guestExperience
// callables. See ./guestExperience.ts for the four callables
// (publishGuestExperience, getGuestPortalBootstrap, respondToRsvp,
// saveGuestMessage). Pure helpers live in ./guestExperience.pure.ts
// and are unit-tested in ./test/guestExperience.pure.test.ts.
export {
  publishGuestExperience,
  getGuestPortalBootstrap,
  respondToRsvp,
  saveGuestMessage,
} from './guestExperience';

// 2026-08-23 — Manus P2c: confirmRedPacket callable. PDF §3.3:
// "Do not retain the direct handleGiveRedPacket write: map its
// successful payment confirmation to a new server callable that
// verifies the same guest link and creates a payment/audit record."
// Pure helpers live in ./redPacket.pure.ts (amount validation +
// audit-record shape).
export { confirmRedPacket } from './redPacket';

// Gift amounts live in guestGifts (rules check canViewGiftAmount).
// splitEventGuestGifts backfills legacy guest docs; the trigger
// keeps guestDirectory in sync and strips gift fields on write.
export { splitEventGuestGifts, onGuestGiftFieldsWritten } from './guestGifts';

// Wedding-day reception: undo, walk-in, and private find-seat search.
export { undoCheckIn, addWalkInGuest, findSeat, setReceptionAllergyVisibility } from './reception';
export { requestVendorEmailClaim, confirmVendorEmailClaim } from './vendorEmailClaim';
export { deleteAccount } from './accountDeletion';

// 2026-07-18: helper invite SMTP email (Traditional-Chinese rich HTML).
// The callable lives in ./helpersMail.ts — re-exported here so
// `firebase deploy --only functions` picks it up automatically. The
// front-end calls sendHelperInviteEmail right after inviteHelper when
// pendingEmailRegistration === true, falling back to the client-side
// sendSignInLinkToEmail path if this callable throws.
export * from './helpersMail';

// 2026-07-03: admin-only invitation template editor.
// The callable lives in ./templates.ts (updateTemplate) — re-exported
// here so `firebase deploy --only functions` picks it up automatically.
export * from './templates';

// 2026-07-11: vendor onboarding & self-service (applyAsVendor,
// updateMyVendorProfile, uploadVendorPortfolio). Lives in ./vendors.ts.
export * from './vendors';
// 2026-08-01: per-event owner names (boyName / girlName on
// users/{uid}/events/{eventId}). Recreated from deployed bytecode
// — see functions/src/userProfile.ts. CF also accepts co-owners
// so the partner can edit the couple's display names on shared
// events.
export * from './userProfile';
// 2026-07-17: vendor ratings & reviews (submitRating, deleteMyRating,
// listVendorRatings). Lives in ./ratings.ts.
export * from './ratings';
// 2026-07-20: vendor popularity aggregation trigger + daily
// scheduled sweep. Maintains /vendors/{uid}.popularity.{24h,7d,30d,
// total} counters so couples can browse the 商戶指南 without
// loading every /vendorImageViews row.
export * from './vendorAnalytics';
export * from './vendorStats';
export { onStorageUsageWritten } from './storageUsageAlert';
export { onTaskStatusForCouple, onTaskCommentForCouple } from './taskActivityAlert';
export * from './cron/archiveJob';

function throwBootstrapDenial(reason: BootstrapDenial): never {
  switch (reason) {
    case 'unauthenticated':
      throw new HttpsError('unauthenticated', 'Sign in first.');
    case 'anonymous':
      throw new HttpsError('permission-denied', 'Anonymous accounts cannot become admin.');
    case 'unverified-email':
      throw new HttpsError('permission-denied', 'A verified email is required to bootstrap admin.');
    case 'allowlist-empty':
      throw new HttpsError(
        'failed-precondition',
        'Admin bootstrap is disabled until ADMIN_BOOTSTRAP_EMAILS is set.',
      );
    case 'not-allowlisted':
      throw new HttpsError('permission-denied', 'This account is not allowed to bootstrap admin.');
    default: {
      const unexpected: never = reason;
      throw new HttpsError('permission-denied', `Admin bootstrap refused (${String(unexpected)}).`);
    }
  }
}

async function projectHasAdmin(auth: ReturnType<typeof getAdminAuth>): Promise<boolean> {
  let pageToken: string | undefined;
  do {
    const list = pageToken
      ? await auth.listUsers(1000, pageToken)
      : await auth.listUsers(1000);
    if (pageHasAdmin(list.users)) return true;
    pageToken = list.pageToken;
  } while (pageToken);
  return false;
}

async function countAdminUsers(auth: ReturnType<typeof getAdminAuth>): Promise<number> {
  let count = 0;
  let pageToken: string | undefined;
  do {
    const list = pageToken
      ? await auth.listUsers(1000, pageToken)
      : await auth.listUsers(1000);
    count += countAdminsInPage(list.users);
    pageToken = list.pageToken;
  } while (pageToken);
  return count;
}

/**
 * Serializes grant/demote so two concurrent demotions cannot both
 * observe "more than one admin" and remove the last two.
 */
async function withAdminMutationLock<T>(holderUid: string, fn: () => Promise<T>): Promise<T> {
  const lockRef = db.doc(ADMIN_MUTATION_LOCK);
  const nowMs = Date.now();
  const acquired = await db.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const existing = snap.exists ? (snap.data() as { heldAtMs?: unknown }) : null;
    if (adminMutationLockHeld(existing, nowMs)) return false;
    tx.set(lockRef, { heldAtMs: nowMs, holderUid });
    return true;
  });
  if (!acquired) {
    throw new HttpsError('aborted', 'Another admin change is in progress. Retry shortly.');
  }
  try {
    return await fn();
  } finally {
    await lockRef.delete().catch((err) => {
      console.error('admin mutation lock release failed', err);
    });
  }
}

export const grantAdmin = onCall({ cors: true, region: "us-central1", timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const { uid, admin } = req.data as { uid?: string; admin?: boolean };
  if (!uid || typeof admin !== 'boolean') {
    throw new HttpsError('invalid-argument', 'uid (string) and admin (bool) required.');
  }

  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (uid === req.auth.uid) {
    throw new HttpsError('invalid-argument', ownAdminChangeMessage(callerClaims.admin === true));
  }

  // Authorization: caller must already be admin.
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Only existing admins can grant admin.');
  }

  const auth = getAdminAuth();
  return withAdminMutationLock(req.auth.uid, async () => {
    const target = await auth.getUser(uid);
    const providerIds = (target.providerData || []).map((provider) => provider.providerId);
    const targetDenial = grantTargetDenial(
      {
        email: target.email,
        emailVerified: target.emailVerified,
        providerIds,
      },
      admin,
    );
    if (targetDenial === 'anonymous') {
      throw new HttpsError('permission-denied', 'Anonymous accounts cannot become admin.');
    }
    if (targetDenial === 'unverified-email') {
      throw new HttpsError('permission-denied', 'Admin grants require a verified email.');
    }
    const targetIsAdmin = target.customClaims?.admin === true;
    if (demotionLeavesZeroAdmins({
      adminCount: admin === false && targetIsAdmin ? await countAdminUsers(auth) : 2,
      targetIsAdmin,
      settingAdmin: admin,
    })) {
      throw new HttpsError('failed-precondition', 'Cannot remove the last remaining admin.');
    }
    await auth.setCustomUserClaims(uid, mergeAdminClaim(target.customClaims, admin));
    await auth.revokeRefreshTokens(uid);
    return { ok: true, uid, admin };
  });
});

// selfPromoteAdmin — one-time bootstrap when NO admin exists yet.
// Fail closed unless ADMIN_BOOTSTRAP_EMAILS lists the caller's
// verified email. Concurrent calls share one Firestore lock.
export const selfPromoteAdmin = onCall(
  { cors: true, region: "us-central1", timeoutSeconds: 300, secrets: [ADMIN_BOOTSTRAP_EMAILS] },
  async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }

  const token = req.auth.token as {
    email?: string;
    email_verified?: boolean;
    firebase?: { sign_in_provider?: string };
  };
  let allowlistRaw = '';
  try {
    allowlistRaw = ADMIN_BOOTSTRAP_EMAILS.value() || '';
  } catch {
    allowlistRaw = '';
  }
  const denial = bootstrapDenial(
    {
      uid: req.auth.uid,
      email: token.email,
      emailVerified: token.email_verified === true,
      signInProvider: token.firebase?.sign_in_provider || null,
    },
    parseBootstrapAllowlist(allowlistRaw),
  );
  if (denial) throwBootstrapDenial(denial);

  const auth = getAdminAuth();
  if (await projectHasAdmin(auth)) {
    throw new HttpsError('already-exists', 'An admin already exists. Ask them to grant you admin via grantAdmin.');
  }

  const lockRef = db.doc(ADMIN_BOOTSTRAP_LOCK);
  const callerUid = req.auth.uid;
  const callerEmail = (token.email || '').trim().toLowerCase();
  const nowMs = Date.now();
  const lockOutcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const existing = snap.exists
      ? (snap.data() as { uid?: unknown; status?: unknown; heldAtMs?: unknown })
      : null;
    const decision = bootstrapLockDecision(existing, callerUid, nowMs);
    if (decision === 'taken') return 'taken' as const;
    if (decision === 'claim') {
      tx.set(lockRef, {
        uid: callerUid,
        email: callerEmail,
        status: 'pending',
        heldAtMs: nowMs,
      });
    }
    return decision;
  });
  if (lockOutcome === 'taken') {
    throw new HttpsError('already-exists', 'Admin bootstrap is already claimed. Ask an admin to use grantAdmin.');
  }

  if (await projectHasAdmin(auth)) {
    throw new HttpsError('already-exists', 'An admin already exists. Ask them to grant you admin via grantAdmin.');
  }

  const caller = await auth.getUser(callerUid);
  await auth.setCustomUserClaims(callerUid, mergeAdminClaim(caller.customClaims, true));
  await auth.revokeRefreshTokens(callerUid);
  await lockRef.set({
    uid: callerUid,
    email: callerEmail,
    status: 'complete',
    heldAtMs: nowMs,
    completedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  return { ok: true, uid: callerUid, bootstrapped: true };
});

// admin_listUsers — admin-only list of all Firebase Auth users with their
// custom claims. Used by the Admin Users panel to show a master list and
// toggle admin/disabled state. Paginated via `pageToken` (Firestore
// listUsers returns up to 1000 per page; default 50 for snappy UI).
export const admin_listUsers = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }
  const { pageToken, pageSize = 50 } = req.data as { pageToken?: string; pageSize?: number };
  const auth = getAdminAuth();
  // firebase-admin's listUsers() rejects undefined as pageToken with
  // "The page token must be a valid non-empty string." — pass undefined only
  // when the caller is paging past page 1.
  const result = pageToken
    ? await auth.listUsers(Math.min(Math.max(pageSize, 1), 1000), pageToken)
    : await auth.listUsers(Math.min(Math.max(pageSize, 1), 1000));

  const users = result.users.map((u) => ({
    uid: u.uid,
    email: u.email || null,
    emailVerified: u.emailVerified || false,
    disabled: u.disabled || false,
    displayName: u.displayName || null,
    photoURL: u.photoURL || null,
    providerData: (u.providerData || []).map((p) => ({
      providerId: p.providerId,
      email: p.email || null,
      displayName: p.displayName || null,
    })),
    customClaims: u.customClaims || null,
    creationTime: u.metadata.creationTime,
    lastSignInTime: u.metadata.lastSignInTime,
  }));

  return {
    users,
    nextPageToken: result.pageToken || null,
  };
});

// admin_setDisabled — admin-only enable/disable toggle for a user account.
// Mirrors `auth.updateUser(uid, { disabled })`. Does not delete the account.
export const admin_setDisabled = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }
  const { uid, disabled } = req.data as { uid?: string; disabled?: boolean };
  if (!uid || typeof disabled !== 'boolean') {
    throw new HttpsError('invalid-argument', 'uid (string) and disabled (bool) required.');
  }
  if (uid === req.auth.uid) {
    throw new HttpsError('failed-precondition', 'Cannot disable your own admin account here.');
  }
  const auth = getAdminAuth();
  await auth.updateUser(uid, { disabled });
  return { ok: true, uid, disabled };
});

// =============================================================================
// Admin Vendor Console — read / update / delete vendor docs in /vendors/{uid}.
// =============================================================================
//
// Vendor profiles live at /artifacts/{appId}/public/data/vendors/{vendorUid}
// (per the existing firestore.rules match). Each vendor doc is owned by the
// user whose uid is the doc id. Admins get read + update + delete via these
// three callables so the 🛍️ 商戶控制台 screen can manage the marketplace.
//
// IMPORTANT: the current vendor UI is fed from a hardcoded DEFAULT_VENDORS
// array in src/lib/config.ts — vendors shown to couples are NOT yet wired to
// Firestore. These functions still work against any vendor docs that exist
// (e.g. ones vendors self-create once they sign up), and they're ready for
// when the frontend gets migrated to read from Firestore.
//
// Auth model: all three endpoints require the caller to have the `admin`
// custom claim. We do NOT soft-delete — admin_deleteVendor is hard delete
// (the vendor's Firebase Auth account is left alone; use admin_setDisabled
// for that).

// Allowed edit keys on a vendor doc. Anything else is rejected so we don't
// leak through arbitrary fields (e.g. internal flags added later).
const VENDOR_EDITABLE_KEYS = [
  'name',
  'category',
  'subcategory',
  'rating',
  'price',
  'tags',
  'description',
  'portfolio',
  // 2026-07-11 — vendor onboarding (applyAsVendor) added these.
  // Admin can edit them on existing vendors too (e.g. to approve a
  // pending application by setting status: 'approved').
  'status',
  'yearsInBusiness',
  'serviceArea',
  'priceMin',
  'priceMax',
  'currency',
  'openEnded',
] as const;

function validateVendorEditable(payload: Record<string, unknown>): void {
  for (const key of Object.keys(payload)) {
    if (!(VENDOR_EDITABLE_KEYS as readonly string[]).includes(key)) {
      throw new HttpsError('invalid-argument', `Unknown vendor field: ${key}`);
    }
  }
  if ('rating' in payload) {
    const r = payload.rating;
    if (typeof r !== 'number' || r < 0 || r > 5) {
      throw new HttpsError('invalid-argument', 'rating must be a number 0..5.');
    }
  }
  if ('name' in payload && typeof payload.name !== 'string') {
    throw new HttpsError('invalid-argument', 'name must be a string.');
  }
  if ('category' in payload && typeof payload.category !== 'string') {
    throw new HttpsError('invalid-argument', 'category must be a string.');
  }
  if (
    'subcategory' in payload &&
    payload.subcategory !== null &&
    typeof payload.subcategory !== 'string'
  ) {
    // Allow string or null; admin may clear sub by setting null.
    throw new HttpsError('invalid-argument', 'subcategory must be a string or null.');
  }
  if ('status' in payload) {
    const validStatuses = ['pending', 'approved', 'rejected', 'suspended'];
    if (typeof payload.status !== 'string' || !validStatuses.includes(payload.status)) {
      throw new HttpsError(
        'invalid-argument',
        `status must be one of: ${validStatuses.join(', ')}.`,
      );
    }
  }
  if ('price' in payload && typeof payload.price !== 'string') {
    throw new HttpsError('invalid-argument', 'price must be a string.');
  }
  if ('description' in payload && typeof payload.description !== 'string') {
    throw new HttpsError('invalid-argument', 'description must be a string.');
  }
  for (const arrKey of ['tags', 'portfolio'] as const) {
    if (arrKey in payload) {
      const v = payload[arrKey];
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) {
        throw new HttpsError('invalid-argument', `${arrKey} must be string[].`);
      }
    }
  }
}

/**
 * admin_listVendors — paginated list of vendor profiles (admin only).
 * Mirrors admin_listUsers' pagination shape (pageToken + pageSize).
 * Joins each vendor's email via Firebase Auth when the vendorUid exists
 * as an auth user; returns null otherwise (the vendor may have been
 * deleted from auth while their vendor doc lingers).
 */
export const admin_listVendors = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }

  const { pageSize = 50, pageToken } = req.data as {
    pageSize?: number;
    pageToken?: string;
  };

  // Vendors are not under artifacts/{appId} — they're flat at /vendors/{uid}
  // per firestore.rules. listDocuments() enumerates WITHOUT reading, so it
  // succeeds on missing collections (unlike .get() which throws).
  let docRefs: FirebaseFirestore.DocumentReference[];
  try {
    docRefs = await db.collection('vendors').listDocuments();
  } catch (err: unknown) {
    // Even listDocuments can theoretically fail (e.g. IAM); surface cleanly.
    throw new HttpsError('internal', `Vendor enumerate failed: ${(err as Error).message}`);
  }

  // Sort for deterministic pagination, then fetch snapshots in parallel.
  docRefs.sort((a, b) => a.id.localeCompare(b.id));
  const start = pageToken ? Math.max(0, docRefs.findIndex((d) => d.id === pageToken) + 1) : 0;
  const end = Math.min(docRefs.length, start + Math.min(Math.max(pageSize, 1), 200));
  const slice = docRefs.slice(start, end);
  const nextPageToken = end < docRefs.length ? docRefs[end - 1].id : null;

  const snaps = await Promise.all(slice.map((d) => d.get()));
  const auth = getAdminAuth();
  const vendors = await Promise.all(
    snaps.map(async (snap) => {
      const data = snap.data() || {};
      let email: string | null = null;
      let disabled = false;
      try {
        const u = await auth.getUser(snap.id);
        email = u.email || null;
        disabled = !!u.disabled;
      } catch {
        // Auth user gone — leave email null, disabled unknown.
      }
      return {
        vendorUid: snap.id,
        name: typeof data.name === 'string' ? data.name : null,
        category: typeof data.category === 'string' ? data.category : null,
        rating: typeof data.rating === 'number' ? data.rating : null,
        price: typeof data.price === 'string' ? data.price : null,
        tags: Array.isArray(data.tags) ? data.tags : [],
        description: typeof data.description === 'string' ? data.description : null,
        portfolio: Array.isArray(data.portfolio) ? data.portfolio : [],
        // 2026-07-11 — vendor onboarding (applyAsVendor) writes these.
        // Pre-onboarding vendor docs don't have status/years/area; treat as
        // null so the UI can show a sensible "未提交申請" badge.
        status: typeof data.status === 'string' ? data.status : null,
        yearsInBusiness: typeof data.yearsInBusiness === 'number' ? data.yearsInBusiness : null,
        serviceArea: typeof data.serviceArea === 'string' ? data.serviceArea : null,
        // 2026-07-20 — vendor activation flow: surfaced to admin UI so
        // each row can render a status pill + activation buttons.
        signupStatus: typeof data.signupStatus === 'string' ? data.signupStatus : 'uninvited',
        invitationExpiresAt: data.invitationExpiresAt || null,
        claimedByUid: typeof data.claimedByUid === 'string' ? data.claimedByUid : null,
        claimedAt: data.claimedAt || null,
        email,
        authDisabled: disabled,
        updatedAt: data.updatedAt || null,
        createdAt: data.createdAt || null,
      };
    }),
  );

  return { vendors, nextPageToken, total: docRefs.length };
});

/**
 * adminUpdateVendor — admin-only. Patches whitelisted fields on a vendor doc.
 * Rejects unknown keys so the frontend can't widen the surface.
 *
 * 2026-07-17 — Renamed from `admin_updateVendor` because the original
 * Cloud Functions gen2 function entry got stuck in a stale Cloud Run
 * service that wouldn't pick up the cors: true option we added. The
 * fresh name avoids every cached binding. The front-end now calls
 * `adminUpdateVendor` (camelCase). The old function name continues
 * to exist in the cloud (until we delete it cleanly) but is no
 * longer referenced from code.
 */
export const adminUpdateVendor = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }

  const { vendorUid, updates } = req.data as {
    vendorUid?: string;
    updates?: Record<string, unknown>;
  };
  if (!vendorUid || !updates) {
    throw new HttpsError('invalid-argument', 'vendorUid and updates required.');
  }
  validateVendorEditable(updates);

  const ref = db.collection('vendors').doc(vendorUid);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Vendor not found.');
  }

  await ref.update({
    ...updates,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: req.auth.uid,
  });

  return { ok: true, vendorUid };
});

/**
 * admin_deleteVendor — admin-only. Hard-deletes a vendor doc.
 * The vendor's Firebase Auth account is NOT touched (use admin_setDisabled
 * to also kill their login ability — a separate action by design).
 */
export const admin_deleteVendor = onCall({ cors: true, region: "us-central1" }, async (req) => {
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const callerClaims = (req.auth.token as { admin?: boolean }) || {};
  if (!callerClaims.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }

  const { vendorUid } = req.data as { vendorUid?: string };
  if (!vendorUid) {
    throw new HttpsError('invalid-argument', 'vendorUid required.');
  }

  const ref = db.collection('vendors').doc(vendorUid);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Vendor not found.');
  }

  await ref.delete();
  return { ok: true, vendorUid };
});

// 2026-07-20 — vendor activation flow: admin-only invitation tokens,
// public claim-on-signup path, and invite-email sender. See
// functions/src/vendorActivation.ts for the module header.

export {
  activateSeededVendor,
  claimSeededVendor,
  claimAndApplyAsVendor,
  sendVendorInviteEmail,
  bulkActivateSeededVendors,
} from './vendorActivation';

// 2026-07-21 — Couple-initiated vendor invite flow. When a couple
// submits an email for a not-onboarded vendor via
// NotOnboardedEmailModal, we write /vendors/{slug}/pendingInvites
// and these triggers fire automatically — no couple-side Cloud
// Function call needed. Couples get the email experience they
// expect (just submit and forget) while admin gets full audit
// trail + manual retry via adminRetryVendorInvite.
export {
  onPendingInviteCreated,
  onPendingInviteUpdated,
  adminRetryVendorInvite,
} from './vendorInviteTrigger';
export {
  submitSocialProof,
  adminVerifySocialProof,
  claimReferral,
  adminVerifyReferral,
  submitPaymentReceipt,
  adminVerifyPayment,
  grantUnlock,
  revokeUnlock,
  UNLOCK_PRICING,
  UNLOCK_TYPES,
} from './unlocks';

// 2026-07-23 — public job board callable. Couples post 徵求報價
// requests through here because the direct Firestore path is
// blocked by the catch-all deny (see functions/src/jobBoard.ts
// for the full rationale).
//
// 2026-08-08 — added submitProposal (vendors reply to a job) and
// _listProposalsForJob (couple-side read; future-proofing). See
// functions/src/jobBoard.ts for the full rationale on why these
// go through a CF instead of direct Firestore.
export { postJobRequest, submitProposal, listProposalsForJob } from './jobBoard';

// 2026-07-26 — Co-owners (couples / partners). The sendPartnerInviteV2
// callable sends a magic-link email to a partner; redeemPartnerInviteV2
// is what they call after signing in to finalize the join. removePartnerV2
// revokes a co-owner's access (owner-only). V2 suffix bypasses a
// stuck Cloud Run 409 on the original names; see partnerInvite.ts.
//
// 2026-07-27 — listPartnerInvites returns the invite history
// (which emails were sent, per-event, with derived accept status:
// pending / accepted / expired). Owner-only. Used by the
// InvitePartnerModal and the dashboard card.
export {
  sendPartnerInviteV2,
  redeemPartnerInviteV2,
  previewPartnerInvite,
  removePartnerV2,
  listPartnerInvites,
} from './partnerInvite';

// 2026-07-27 — Server-side QR upload + delete for 電子人情. See
// ./redPackets.ts for why client-side Storage rules + firestore.exists()
// turned out to be unreliable for coOwner writes. These functions verify
// the caller via the Admin SDK and use Admin SDK writes that bypass
// storage.rules + firestore.rules entirely.
export {
  uploadRedPacketV2,
  deleteRedPacketV2,
} from './redPackets';

// 2026-07-29 — Referral code plumbing. onUserCreate auto-mints a
// referralCode on every new Firebase Auth user. applyReferralAttribution
// is called from the front-end during signup when the user landed on
// `?ref=STD-XXXXX`. getMyReferralInfo powers the share UI in
// ReferralModal.tsx (Phase 2). requestReferralClaim is the
// auto-grant path — the referrer provides a friend's email and we
// grant the storage-500mb unlock without admin involvement.
export {
  // 2026-08-15 — onUserCreate removed. It used a blocking auth
  // trigger which can't deploy on standard Firebase projects.
  // The same code-minting logic lives as a fallback in
  // getMyReferralInfo.
  applyReferralAttribution,
  getMyReferralInfo,
  requestReferralClaim,
  // Firestore trigger that auto-qualifies the referrer the
  // moment a referred user creates their first event.
  onEventCreated,
} from './referralCodes';

// 2026-07-29 — listSocialProofs for SocialProofModal history tab.
// Pure read of /users/{uid}/socialProofs for the owner; no unlock
// side effects so it stays co-located with the social-proof callables.
export { listSocialProofs } from './unlocks';

// 2026-07-31 — Branded Auth verification email. Firebase Auth's
// default English template is functional but off-brand for our
// bilingual (HK Cantonese primary) audience. This callable builds
// the verification link via the Admin SDK, then ships a branded HTML
// email through SendGrid. Front-end calls this instead of
// user.sendEmailVerification(). The Firebase-side default template
// stays as a fallback for anyone using the SDK directly.
export { sendBrandedVerificationV2 } from './brandedEmail';

// 2026-08-02 — Owner upload-preferences token. The owner calls
// this from their session to mint a short-lived HMAC-signed token
// that says "my wedding should NOT be watermarked" (when they
// have the `watermark-removed` unlock). The token is sent with
// every photo upload (owner's + guests') and verified by the
// Vercel /api/photo-upload proxy, which forwards the
// watermark-disabled signal to the NAS photo_upload_server.py.
// This is what makes the RewardsBanner's "+500MB + 移除浮水印"
// promise actually true end-to-end — the watermark is applied
// on the NAS during the upload itself, not in Firebase.
export {
  getUploadPreferencesToken,
  recordUploadBytesUsed,
} from './uploadPreferencesToken';

// 2026-08-05 — Photo-delete authorization token. Mirrors the
// getUploadPreferencesToken shape: the client calls this CF,
// the CF verifies the caller is allowed to delete the photo
// (owner / co-owner / uploader), and returns an HMAC-signed
// token bound to that specific photo. The Vercel
// /api/photo-delete proxy verifies the token (using the
// mirrored HMAC_KEY env) and forwards a signed DELETE to the
// NAS, which deletes the file. See functions/src/photoDeleteToken.ts
// for the auth rules; see deploy/photo_upload_server.py
// _handle_delete_path for the NAS receiver.
export { mintPhotoDeleteToken } from './photoDeleteToken';

// 2026-08-12 — Vendor-side comment write via Cloud Function.
// Vendor/helper chat writes have been silently failing on the
// vendor's Incognito tab despite the live rules verifying OK on
// REST probes. Rather than chase the rules-engine quirk
// further, this gives the browser a server-side path that
// verifies caller authorization via Admin SDK and writes the
// comment via Admin SDK (rules always allow admin writes). The
// vendor's existing onSnapshot subscribe picks up the new doc
// on the next tick, no UI changes required. See
// functions/src/vendorComment.ts for the auth + write shape.
export { vendorPostComment, vendorPostCommentHelper } from './vendorComment';
export { listMyHelperAssignments } from './helperAccess';
export { onBigDayCommentCreated } from './commentAlertTrigger';
// 2026-08-31 — Manus P11: helper-assignment and task-status
// alert triggers. See functions/src/helperAssignmentTrigger.ts
// and functions/src/taskStatusTrigger.ts for the full design
// notes. Both triggers fan out private inbox notifications to
// the assigned helper on writes to the relevant event-scoped
// collections.
export {
  onRundownAssignedItemWritten,
  onResourcesAssignedItemWritten,
} from './helperAssignmentTrigger';
export { onTaskStatusWritten } from './taskStatusTrigger';

// 2026-09-11 — Manus P12.1: vendor-side delay reporting.
// Assigned vendors self-report delays via `reportVendorDelay`;
// the owner (or a co-owner) approves or rejects via
// `approveVendorDelay`. Both callables verify authorization
// server-side (no client-supplied vendorUid) and write the
// `vendorDelayReports/{reportId}` subcollection on the
// rundown / resource entry. See functions/src/vendorDelayReport.ts
// for the full design notes (projection merge, idempotency,
// owner/co-owner check).
export {
  reportVendorDelay,
  approveVendorDelay,
} from './vendorDelayReport';

// 2026-08-13 — H-03 audit follow-up. Backfills the `vendor: true`
// custom claim for every existing /vendors/{authUid} doc whose
// user lacks it. The H-03 root-cause fix (commit before) routes
// new vendors through `setVendorClaim`, but vendors created
// before that fix have docs but no claim — this CF repairs them.
//
// Caller must have the `admin` custom claim. Accepts:
//   { dryRun?: boolean, limit?: number, startAfter?: string }
// Returns:
//   { scanned, flipped, skipped, errors, dryRun, nextStartAfter }
//
// Idempotent by design — re-running is safe. The chokepoint
// (vendors.ts#setVendorClaim) preserves existing claims
// (admin, helper, etc.), so a user who already has the claim
// is reported as `skipped` with no writes.
export const admin_backfillVendorClaims = onCall(
  { cors: true, region: 'us-central1', timeoutSeconds: 540, memory: '512MiB' },
  async (req) => {
    if (!req.auth) {
      throw new HttpsError('unauthenticated', 'Sign in first.');
    }
    const callerClaims = (req.auth.token as { admin?: boolean }) || {};
    if (!callerClaims.admin) {
      throw new HttpsError('permission-denied', 'Admin only.');
    }
    const data = (req.data || {}) as {
      dryRun?: boolean;
      limit?: number;
      startAfter?: string;
    };
    const dryRun = data.dryRun !== false; // default true
    const limit = Math.min(Math.max(data.limit ?? 200, 1), 1000);

    const db = getFirestore();
    const auth = getAdminAuth();
    const { setVendorClaim } = await import('./vendors');

    let query = db.collection('vendors').orderBy('__name__').limit(limit);
    if (data.startAfter) {
      query = query.startAfter(data.startAfter);
    }
    const snap = await query.get();

    let scanned = 0;
    let flipped = 0;
    let skipped = 0;
    const errors: Array<{ slug: string; error: string }> = [];

    for (const doc of snap.docs) {
      scanned += 1;
      const slug = doc.id;
      const data = doc.data() as {
        vendorUid?: string;
        ownerUid?: string;
        signupStatus?: string;
      };

      // Only backfill claimants — seeded but unclaimed entries
      // have no auth uid to grant the claim to.
      const authUid = data.vendorUid || data.ownerUid;
      if (!authUid || data.signupStatus !== 'claimed') {
        skipped += 1;
        continue;
      }

      try {
        const user = await auth.getUser(authUid);
        const claims = (user.customClaims || {}) as { vendor?: boolean };
        if (claims.vendor === true) {
          skipped += 1;
          continue;
        }

        if (dryRun) {
          // Pretend we flipped it for the counter, but make no writes.
          flipped += 1;
        } else {
          await setVendorClaim(authUid, true);
          flipped += 1;
        }
      } catch (e) {
        const msg = (e as Error)?.message || String(e);
        errors.push({ slug, error: msg });
      }
    }

    const nextStartAfter =
      snap.docs.length === limit ? snap.docs[snap.docs.length - 1].id : null;

    return {
      scanned,
      flipped,
      skipped,
      errors,
      dryRun,
      nextStartAfter,
    };
  },
);

// 2026-08-19 — Manus P1.2: single canonical event-scoped
// entitlement resolver. Replaces the tier-flag / unlocks.* mix
// with one server-authored object that the client, invitation
// editor, upload token issuer, and (future) archive job all
// consume. See functions/src/entitlementResolver.ts for the
// data contract.
//
// Also bundles listPaymentReceipts so the customer payment-
// status view (P1.1) has a single fetch.
export {
  getEventEntitlement,
  listPaymentReceipts,
  computeEntitlement,
} from './entitlementResolver';

// Mailgun catch-all for *@savetheday.io. Writes inbound_threads and
// inbound_messages with the Admin SDK. Clients cannot read those
// collections; see firestore.rules.
export { inboundEmail } from './inboundEmail';
