/**
 * Bell alerts to the couple (owner + co-owners) for checklist tasks:
 *   - the assigned vendor / helper changed the task status
 *   - the assigned vendor / helper commented on the task
 * Writes artifacts/{appId}/users/{uid}/notifications/{id} with
 * type 'task-activity'. Deterministic ids + merge so retries don't
 * duplicate or wipe readAt. Recipients are always derived server-side.
 */
import { onDocumentWritten, onDocumentCreated } from 'firebase-functions/v2/firestore';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { coupleRecipients, commentAlert, statusChangeAlert, taskTitle } from './taskActivityAlert.pure';
import { statusRevision } from './taskStatusPure';

const APP_ID = 'savetheday-production';

async function fanOut(opts: {
  ownerUid: string;
  eventId: string;
  taskId: string;
  idPrefix: string;
  actorUid: string;
  role: 'vendor' | 'helper';
  activity: 'status' | 'comment';
  title: string;
  text: string;
  extra?: Record<string, unknown>;
}) {
  const db = getFirestore();
  const eventSnap = await db
    .collection('artifacts').doc(APP_ID)
    .collection('users').doc(opts.ownerUid)
    .collection('events').doc(opts.eventId)
    .get();
  const recipients = coupleRecipients(opts.ownerUid, eventSnap.data()?.coOwners, opts.actorUid);
  await Promise.all(recipients.map((uid) =>
    db.collection('artifacts').doc(APP_ID)
      .collection('users').doc(uid)
      .collection('notifications')
      .doc(`${opts.idPrefix}_${uid}`)
      .set({
        type: 'task-activity',
        notificationVersion: 1,
        activity: opts.activity,
        recipientUid: uid,
        ownerUid: opts.ownerUid,
        eventId: opts.eventId,
        taskId: opts.taskId,
        parentTitle: opts.title,
        authorUid: opts.actorUid,
        authorRole: opts.role,
        text: opts.text,
        createdAt: FieldValue.serverTimestamp(),
        source: 'trigger:taskActivityAlert',
        ...(opts.extra || {}),
      }, { merge: true }),
  ));
}

export const onTaskStatusForCouple = onDocumentWritten(
  {
    document: 'artifacts/{appId}/users/{ownerUid}/events/{eventId}/tasks/{taskId}',
    region: 'us-central1',
    timeoutSeconds: 60,
    memory: '256MiB',
    retry: true,
  },
  async (event) => {
    const { appId, ownerUid, eventId, taskId } = event.params;
    if (appId !== APP_ID) return;
    const before = event.data?.before?.exists ? (event.data.before.data() as Record<string, unknown>) : null;
    const after = event.data?.after?.exists ? (event.data.after.data() as Record<string, unknown>) : null;
    const alert = statusChangeAlert(before, after);
    if (!alert) return;
    const rev = statusRevision(after);
    await fanOut({
      ownerUid, eventId, taskId,
      idPrefix: `task-activity_status_${eventId}_${taskId}_${rev}`,
      actorUid: alert.actorUid,
      role: alert.role,
      activity: 'status',
      title: taskTitle(after),
      text: alert.text,
      extra: { fromStatus: before?.status ?? null, toStatus: after?.status ?? null },
    });
  },
);

export const onTaskCommentForCouple = onDocumentCreated(
  {
    document: 'artifacts/{appId}/users/{ownerUid}/events/{eventId}/tasks/{taskId}/comments/{commentId}',
    region: 'us-central1',
    timeoutSeconds: 60,
    memory: '256MiB',
    retry: true,
  },
  async (event) => {
    const { appId, ownerUid, eventId, taskId, commentId } = event.params;
    if (appId !== APP_ID) return;
    const comment = event.data?.exists ? (event.data.data() as Record<string, unknown>) : null;
    if (!comment || (comment.authorRole !== 'vendor' && comment.authorRole !== 'helper')) return;
    const taskSnap = await getFirestore()
      .collection('artifacts').doc(APP_ID)
      .collection('users').doc(ownerUid)
      .collection('events').doc(eventId)
      .collection('tasks').doc(taskId)
      .get();
    const task = taskSnap.exists ? (taskSnap.data() as Record<string, unknown>) : null;
    const alert = commentAlert(task, comment);
    if (!alert) return;
    await fanOut({
      ownerUid, eventId, taskId,
      idPrefix: `task-activity_comment_${commentId}`,
      actorUid: alert.actorUid,
      role: alert.role,
      activity: 'comment',
      title: taskTitle(task),
      text: alert.text,
      extra: { commentId },
    });
  },
);
