/**
 * Pure policy for 'task-activity' bell alerts to the couple (owner +
 * co-owners) when the assigned vendor or helper changes a checklist
 * task's status or comments on it. taskStatusTrigger only alerts the
 * helper; before this the couple got no alert for vendor activity.
 */
const STATUS_LABEL_ZH: Record<string, string> = {
  pending: '待接',
  accepted: '已接工作',
  in_progress: '進行中',
  'in-progress': '進行中',
  todo: '待辦',
  blocked: '需要新人協助',
  done: '已完成',
};

export function taskStatusLabel(status: unknown): string {
  if (typeof status !== 'string' || !status) return '已更新';
  return STATUS_LABEL_ZH[status] || status;
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** The actor must be the task's assigned vendor or helper, in that role. */
export function isAssignedActor(task: Record<string, unknown> | null, uid: unknown, role: unknown): boolean {
  const u = str(uid);
  if (!task || !u) return false;
  if (role === 'vendor') return str(task.assignedVendorUid) === u;
  if (role === 'helper') return str(task.assignedHelperUid) === u;
  return false;
}

/** Owner + active co-owners, de-duplicated, never the actor. */
export function coupleRecipients(ownerUid: string, coOwners: unknown, actorUid: string | null): string[] {
  const list = [ownerUid, ...(Array.isArray(coOwners) ? coOwners : [])]
    .map(str)
    .filter((u): u is string => !!u);
  return [...new Set(list)].filter((u) => u !== actorUid);
}

export function actorDisplayName(task: Record<string, unknown> | null, role: unknown, name?: unknown): string {
  const fromTask = role === 'vendor' ? str(task?.assignedVendorName) : str(task?.assignedHelperName);
  // Prefer the task's vendor/helper name: comment authorName is often a raw email.
  return fromTask || str(name) || (role === 'vendor' ? '商戶' : '助手');
}

export function taskTitle(task: Record<string, unknown> | null): string {
  const t = str(task?.title) || '任務';
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
}

/** Status changed by the assigned vendor/helper → alert, else null. */
export function statusChangeAlert(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): { actorUid: string; role: 'vendor' | 'helper'; text: string } | null {
  if (!before || !after) return null;
  if (before.status === after.status) return null;
  const role = after.statusUpdatedByRole;
  if (role !== 'vendor' && role !== 'helper') return null;
  const actorUid = str(after.statusUpdatedByUid);
  if (!actorUid || !isAssignedActor(after, actorUid, role)) return null;
  const who = actorDisplayName(after, role);
  const note = str(after.statusNote);
  const text = `${who}將「${taskTitle(after)}」由「${taskStatusLabel(before.status)}」更新為「${taskStatusLabel(after.status)}」${note ? `：${note}` : ''}`;
  return { actorUid, role, text: text.slice(0, 300) };
}

/** Comment by the assigned vendor/helper → alert, else null. */
export function commentAlert(
  task: Record<string, unknown> | null,
  comment: Record<string, unknown> | null,
): { actorUid: string; role: 'vendor' | 'helper'; text: string } | null {
  if (!task || !comment) return null;
  const role = comment.authorRole;
  if (role !== 'vendor' && role !== 'helper') return null;
  const actorUid = str(comment.authorUid);
  if (!actorUid || !isAssignedActor(task, actorUid, role)) return null;
  const who = actorDisplayName(task, role, comment.authorName);
  const body = (str(comment.text) || '').replace(/\s+/g, ' ');
  const preview = body.length > 80 ? `${body.slice(0, 80)}…` : body;
  return { actorUid, role, text: `${who}喺「${taskTitle(task)}」留言：${preview}` };
}
