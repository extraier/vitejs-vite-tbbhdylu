export const UNDO_WINDOW_MS = 10 * 60 * 1000;
// Wedding-wide cap. One published chart can be searched this often
// per minute before we treat it as scraping.
export const FIND_SEAT_TOKEN_LIMIT = 600;
// Same ceiling per source IP. A 120/minute IP cap would still stop a
// banquet: guests share venue Wi-Fi or a carrier NAT, and the
// regression test requires 200 searches from one IP to succeed.
// The counters stay separate so the IP cap can be lowered later.
export const FIND_SEAT_IP_LIMIT = 600;

export function canUndoCheckIn(input: {
  isOwner: boolean;
  actorUid: string;
  scannedBy: string;
  scannedAt: number | null;
  now: number;
}): { ok: true } | { ok: false; reason: 'not-yours' | 'too-late' } {
  if (input.isOwner) return { ok: true };
  if (!input.actorUid || input.actorUid !== input.scannedBy || typeof input.scannedAt !== 'number') {
    return { ok: false, reason: 'not-yours' };
  }
  if (input.now - input.scannedAt > UNDO_WINDOW_MS || input.now < input.scannedAt) {
    return { ok: false, reason: 'too-late' };
  }
  return { ok: true };
}

export function validateWalkIn(input: {
  name?: unknown;
  partySize?: unknown;
  tableNumber?: unknown;
  note?: unknown;
}): { ok: true; name: string; partySize: number; tableNumber: string; note: string } | { ok: false; error: string } {
  const name = String(input.name || '').trim();
  if (!name) return { ok: false, error: '請填姓名' };
  if ([...name].length > 40) return { ok: false, error: '姓名太長' };
  const rawSize = input.partySize == null || input.partySize === '' ? 1 : Number(input.partySize);
  if (!Number.isInteger(rawSize) || rawSize < 1 || rawSize > 20) {
    return { ok: false, error: '人數要係 1 至 20' };
  }
  const tableNumber = String(input.tableNumber || '').trim();
  const note = String(input.note || '').trim().slice(0, 200);
  return {
    ok: true,
    name,
    partySize: rawSize,
    tableNumber: tableNumber || '未分配',
    note,
  };
}

export function findSeatQueryError(query: string): 'empty' | 'short' | null {
  const q = String(query || '').trim();
  if (!q) return 'empty';
  const hasCjk = /[\u3400-\u9fff]/.test(q);
  const min = hasCjk ? 2 : 3;
  if ([...q].length < min) return 'short';
  return null;
}

export function maskGuestName(name: string): string {
  const chars = [...String(name || '')];
  if (chars.length <= 1) return String(name || '');
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}*${chars[chars.length - 1]}`;
}

export interface SeatMatch {
  guestDocId: string;
  name: string;
  tableLabel: string;
  tableId: string;
}

export function presentFindSeatMatches(matches: SeatMatch[]): SeatMatch[] {
  const rows = matches.slice(0, 5);
  if (rows.length <= 1) return rows;
  return rows.map((row) => ({ ...row, name: maskGuestName(row.name) }));
}

export function matchLiveGuests(
  guests: Array<{ id: string; name?: string; tableNumber?: string }>,
  assignments: Array<{ guestId?: string; tableId?: string; assignedAt?: number }>,
  tables: Array<{ id: string; label?: string }>,
  query: string,
): { matches: SeatMatch[]; updatedAt: number | null } {
  const q = query.trim().replace(/\s+/g, ' ').toLowerCase();
  const tableLabel = new Map(tables.map((table) => [table.id, table.label || table.id]));
  const byGuest = new Map<string, { tableId: string; assignedAt: number }>();
  let updatedAt: number | null = null;
  for (const row of assignments) {
    if (!row.guestId || !row.tableId) continue;
    byGuest.set(row.guestId, {
      tableId: row.tableId,
      assignedAt: typeof row.assignedAt === 'number' ? row.assignedAt : 0,
    });
    if (typeof row.assignedAt === 'number' && (updatedAt == null || row.assignedAt > updatedAt)) {
      updatedAt = row.assignedAt;
    }
  }
  const hits: SeatMatch[] = [];
  for (const guest of guests) {
    const name = String(guest.name || '');
    if (!name.replace(/\s+/g, ' ').toLowerCase().includes(q)) continue;
    const live = byGuest.get(guest.id);
    const label = live
      ? (tableLabel.get(live.tableId) || live.tableId)
      : (String(guest.tableNumber || '').trim());
    hits.push({
      guestDocId: guest.id,
      name,
      tableLabel: label && label !== '未分配' ? label : '',
      tableId: live?.tableId || '',
    });
  }
  hits.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name));
  return { matches: presentFindSeatMatches(hits), updatedAt };
}

export function findSeatAdmission(input: {
  tokenCount: number;
  ipCount: number;
}): 'allow' | 'block' {
  if (input.tokenCount > FIND_SEAT_TOKEN_LIMIT) return 'block';
  if (input.ipCount > FIND_SEAT_IP_LIMIT) return 'block';
  return 'allow';
}
