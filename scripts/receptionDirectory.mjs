/**
 * Same allowlist as RECEPTION_DIRECTORY_KEYS in
 * functions/src/guestGifts.pure.ts. The Cloud Function is the
 * writer for new guest docs. This copy is for the emulator seed
 * and the one-off backfill, which run as plain Node.
 */

export const RECEPTION_DIRECTORY_KEYS = [
  'guestId',
  'eventId',
  'name',
  'tableNumber',
  'table',
  'hasAttended',
  'headCount',
  'householdId',
  'isHouseholdParent',
  'group',
  'rsvpStatus',
  'rsvpPartySize',
  'lastScannedAt',
  'lastScannedBy',
  'lastScannedByName',
  'source',
];

export function receptionDirectoryProjection(data) {
  const out = {};
  if (!data) return out;
  for (const key of RECEPTION_DIRECTORY_KEYS) {
    if (data[key] === undefined) continue;
    out[key] = data[key];
  }
  return out;
}
