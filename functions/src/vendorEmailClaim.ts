/**
 * Prove a vendor can read a different inbox before linking invites
 * that were sent to that address. The request reply never says
 * whether an invite exists.
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { sendViaSendgrid } from './sendgridMailer';
import {
  CLAIM_CODE_TTL_MS,
  CLAIM_PUBLIC_REPLY,
  CLAIM_REQUEST_WINDOW_MS,
  applyClaimAttempt,
  claimEmailLooksValid,
  claimRequestAllowed,
  hashClaimCode,
  newClaimCode,
  normalizeClaimEmail,
  publicClaimFailure,
  shouldSkipInviteLink,
} from './vendorEmailClaim.pure';

const db = getFirestore();
const SMTP_URL = defineSecret('SMTP_URL');
const SMTP_FROM = defineSecret('SMTP_FROM');

const SAME_REPLY = { ok: true, message: CLAIM_PUBLIC_REPLY };

export const requestVendorEmailClaim = onCall(
  { cors: true, region: 'us-central1', secrets: [SMTP_URL, SMTP_FROM] },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const email = normalizeClaimEmail(req.data?.email);
    if (!claimEmailLooksValid(email)) {
      throw new HttpsError('invalid-argument', '請輸入一個電郵地址。');
    }
    const uid = req.auth.uid;
    const proofRef = db.collection('vendorEmailProofs').doc(uid);
    const existing = await proofRef.get();
    const now = Date.now();
    const stamps = Array.isArray(existing.get('requestStamps'))
      ? existing.get('requestStamps').map((value: unknown) => Number(value)).filter((value: number) => Number.isFinite(value))
      : [];
    const recent = stamps.filter((ts: number) => now - ts < CLAIM_REQUEST_WINDOW_MS);
    if (!claimRequestAllowed(recent, now)) {
      throw new HttpsError('resource-exhausted', '請稍後再試。');
    }
    const code = newClaimCode();
    await proofRef.set({
      uid,
      email,
      codeHash: hashClaimCode(code),
      expiresAt: now + CLAIM_CODE_TTL_MS,
      attempts: 0,
      requestStamps: [...recent, now].slice(-8),
      updatedAt: now,
    });

    const [invites, contacts] = await Promise.all([
      db.collection('vendorInvites').where('invitedEmail', '==', email).limit(1).get(),
      db.collectionGroup('vendorContacts').where('vendorEmail', '==', email).limit(1).get(),
    ]);
    const hasMatch = !invites.empty || !contacts.empty;
    const smtpUrl = process.env.SMTP_URL;
    const smtpFrom = process.env.SMTP_FROM;
    if (hasMatch && smtpUrl && smtpFrom) {
      await sendViaSendgrid({
        smtpUrl,
        from: smtpFrom,
        to: email,
        subject: 'Save The Day 商戶邀請確認碼',
        text: `你嘅確認碼係 ${code}。15 分鐘內有效。如果你冇要求呢個碼，可以忽略呢封信。`,
      }).catch(() => undefined);
    }
    return SAME_REPLY;
  },
);

export const confirmVendorEmailClaim = onCall(
  { cors: true, region: 'us-central1' },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const email = normalizeClaimEmail(req.data?.email);
    const code = String(req.data?.code || '').trim();
    const uid = req.auth.uid;
    const proofRef = db.collection('vendorEmailProofs').doc(uid);
    const now = Date.now();
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(proofRef);
      const data = snap.data() || {};
      const step = applyClaimAttempt(snap.exists ? {
        uid: String(data.uid || ''),
        email: String(data.email || ''),
        codeHash: String(data.codeHash || ''),
        expiresAt: Number(data.expiresAt || 0),
        attempts: Number(data.attempts || 0),
      } : null, { uid, email, code, now });
      if (step.deleteProof && snap.exists) {
        tx.delete(proofRef);
      } else if (step.reason === 'wrong' && snap.exists) {
        tx.update(proofRef, { attempts: step.attempts, updatedAt: now });
      }
      return step;
    });
    if (outcome.reason !== 'ok') {
      throw new HttpsError('permission-denied', publicClaimFailure(outcome.reason));
    }

    const [invites, contacts] = await Promise.all([
      db.collection('vendorInvites').where('invitedEmail', '==', email).get(),
      db.collectionGroup('vendorContacts').where('vendorEmail', '==', email).get(),
    ]);
    let linkedInvites = 0;
    let linkedContacts = 0;
    let batch = db.batch();
    let ops = 0;
    const flush = async () => {
      if (!ops) return;
      await batch.commit();
      batch = db.batch();
      ops = 0;
    };
    for (const invite of invites.docs) {
      if (shouldSkipInviteLink({
        linkedUid: invite.get('linkedUid'),
        signupStatus: invite.get('signupStatus'),
      }, uid)) continue;
      batch.set(invite.ref, {
        linkedUid: uid,
        linkedAt: FieldValue.serverTimestamp(),
        signupStatus: 'claimed',
      }, { merge: true });
      linkedInvites += 1;
      ops += 1;
      if (ops >= 400) await flush();
    }
    for (const contact of contacts.docs) {
      if (contact.get('linkedVendorUid')) continue;
      batch.set(contact.ref, {
        linkedVendorUid: uid,
        invitationAccepted: true,
        linkedAt: FieldValue.serverTimestamp(),
        linkSource: 'email-proof',
      }, { merge: true });
      linkedContacts += 1;
      ops += 1;
      if (ops >= 400) await flush();
    }
    const logRef = db.collection('vendorEmailClaimLogs').doc();
    batch.set(logRef, {
      uid,
      email,
      linkedInvites,
      linkedContacts,
      at: FieldValue.serverTimestamp(),
    });
    ops += 1;
    batch.delete(proofRef);
    await flush();
    return { ok: true, linkedInvites, linkedContacts };
  },
);
