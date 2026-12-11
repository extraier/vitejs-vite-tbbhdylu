/**
 * storageUsageAlert — tells the couple when their photo album is at 80%
 * and when it is full (an upload was refused), so guests are not
 * silently blocked. Sends one bell notification (type 'storage-alert')
 * and one email per level per storage limit. Buying more storage raises
 * limitBytes, which re-arms both alerts.
 *
 * Source doc (server-only, written by api/photo-upload.js):
 *   artifacts/{appId}/users/{ownerUid}/events/{eventId}/privateUsage/storage
 */
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { sendViaSendgrid } from './sendgridMailer';
import { storageAlertCopy, storageAlertToSend, StorageUsageDoc } from './storageAlert.pure';

const SMTP_URL = defineSecret('SMTP_URL');
const SMTP_FROM = defineSecret('SMTP_FROM');
const APP_BASE_URL = defineSecret('APP_BASE_URL');

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const onStorageUsageWritten = onDocumentWritten(
  {
    document: 'artifacts/{appId}/users/{ownerUid}/events/{eventId}/privateUsage/storage',
    region: 'us-central1',
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [SMTP_URL, SMTP_FROM, APP_BASE_URL],
  },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    if (storageAlertToSend(after.data() as StorageUsageDoc) === null) return;

    const { appId, ownerUid, eventId } = event.params;
    const db = getFirestore();
    const ref = after.ref;

    // Claim the alert in a transaction so concurrent writes send it once.
    const claimed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = (snap.data() || {}) as StorageUsageDoc & { usedBytes?: number; limitBytes?: number };
      const level = storageAlertToSend(data);
      if (level === null) return null;
      tx.set(ref, {
        alertedLevel: level,
        alertedLimitBytes: data.limitBytes,
        alertedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return {
        level: level as 80 | 100,
        usedBytes: Number(data.usedBytes) || 0,
        limitBytes: Number(data.limitBytes) || 0,
      };
    });
    if (!claimed) return;

    const eventSnap = await db
      .collection('artifacts').doc(appId)
      .collection('users').doc(ownerUid)
      .collection('events').doc(eventId)
      .get();
    const eventName = String(eventSnap.data()?.name || '你的婚禮');
    const copy = storageAlertCopy(claimed.level, eventName, claimed.usedBytes, claimed.limitBytes);

    await db
      .collection('artifacts').doc(appId)
      .collection('users').doc(ownerUid)
      .collection('notifications')
      .doc(`storage-alert_${eventId}_${claimed.limitBytes}_${claimed.level}`)
      .set({
        type: 'storage-alert',
        notificationVersion: 1,
        recipientUid: ownerUid,
        ownerUid,
        eventId,
        level: claimed.level,
        title: copy.title,
        text: copy.text,
        createdAt: FieldValue.serverTimestamp(),
        source: 'trigger:storageUsageAlert',
      }, { merge: true });

    let email: string | undefined;
    try {
      email = (await getAuth().getUser(ownerUid)).email || undefined;
    } catch (err) {
      console.warn('[storageUsageAlert] owner lookup failed', ownerUid, (err as Error).message);
    }
    if (!email) return;

    const rawBase = (APP_BASE_URL.value() || '').trim();
    const base = /^https?:\/\//.test(rawBase) ? rawBase.replace(/\/$/, '') : 'https://savetheday.io';
    const buyUrl = `${base}/?upgrade=1`;
    const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1e293b;">
  <h2 style="margin:0 0 12px;">${escapeHtml(copy.title)}</h2>
  <p style="line-height:1.6;">${escapeHtml(copy.text)}</p>
  <p style="margin:24px 0;"><a href="${buyUrl}" style="display:inline-block;padding:12px 24px;background:#e11d48;color:#fff;text-decoration:none;border-radius:10px;font-weight:700;">加購相簿空間</a></p>
  <p style="font-size:12px;color:#64748b;">Save The Day · savetheday.io</p>
</div>`;
    const result = await sendViaSendgrid({
      smtpUrl: SMTP_URL.value(),
      from: (SMTP_FROM.value() || 'no-reply@savetheday.io'),
      fromName: 'Save The Day',
      to: email,
      subject: copy.subject,
      html,
    });
    if (!result.ok) {
      console.error('[storageUsageAlert] email failed', { ownerUid, eventId, level: claimed.level, error: result.error });
    }
  },
);
