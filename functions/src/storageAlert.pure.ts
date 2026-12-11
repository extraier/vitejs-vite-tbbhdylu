/**
 * Pure decision logic for the photo-album storage alert sent to the
 * couple (bell notification + email) at 80% and 100% of their limit.
 *
 * Inputs come from the server-only usage doc written by the Vercel
 * photo-upload proxy:
 *   artifacts/{appId}/users/{ownerUid}/events/{eventId}/privateUsage/storage
 *     usedBytes, reservedBytes, limitBytes,
 *     lastBlockedLimitBytes   — set when an upload was refused as full
 *     alertedLevel, alertedLimitBytes — written by the alert function
 */
export type StorageAlertLevel = 0 | 80 | 100;

export interface StorageUsageDoc {
  usedBytes?: unknown;
  limitBytes?: unknown;
  lastBlockedLimitBytes?: unknown;
  alertedLevel?: unknown;
  alertedLimitBytes?: unknown;
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function storageAlertLevel(doc: StorageUsageDoc): StorageAlertLevel {
  const limit = num(doc.limitBytes);
  if (!limit || limit <= 0) return 0;
  if (num(doc.lastBlockedLimitBytes) === limit) return 100;
  const used = num(doc.usedBytes) ?? 0;
  if (used >= limit) return 100;
  if (used >= limit * 0.8) return 80;
  return 0;
}

/**
 * Returns the level to alert now, or null. Each level is sent once per
 * limit: buying more storage (a new limitBytes) re-arms both alerts.
 */
export function storageAlertToSend(doc: StorageUsageDoc): StorageAlertLevel | null {
  const limit = num(doc.limitBytes);
  if (!limit) return null;
  const level = storageAlertLevel(doc);
  if (level === 0) return null;
  const sameLimit = num(doc.alertedLimitBytes) === limit;
  const already = sameLimit ? (num(doc.alertedLevel) ?? 0) : 0;
  return level > already ? level : null;
}

export function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function storageAlertCopy(level: 80 | 100, eventName: string, usedBytes: number, limitBytes: number) {
  const used = formatMb(usedBytes);
  const limit = formatMb(limitBytes);
  if (level === 100) {
    return {
      title: '相簿空間已滿',
      text: `「${eventName}」相簿已用 ${used} / ${limit}，嘉賓暫時無法再上載相片。加購 +500MB 或升級 Premium 即可繼續收集相片。`,
      subject: `【Save The Day】「${eventName}」相簿空間已滿，嘉賓無法再上載相片`,
    };
  }
  return {
    title: '相簿空間即將用完',
    text: `「${eventName}」相簿已用 ${used} / ${limit}（80%）。用完後嘉賓將無法上載相片，建議預先加購 +500MB 或升級 Premium。`,
    subject: `【Save The Day】「${eventName}」相簿空間已用 80%`,
  };
}
