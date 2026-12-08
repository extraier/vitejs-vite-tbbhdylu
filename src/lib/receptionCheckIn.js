import { doc, getDoc, runTransaction, setDoc, updateDoc } from 'firebase/firestore';

export const UNDO_WINDOW_MS = 10 * 60 * 1000;

/** Short guest code. crypto, not Math.random — this value is stored on the scan log. */
export function newGuestCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Firestore id of the one scan-log row for a guest. Create-only. */
export function scanLogIdForGuest(guestDocId) {
  return String(guestDocId || '').trim();
}

export function formatCheckInTime(ms) {
  const when = typeof ms === 'number' ? ms : Date.now();
  return new Intl.DateTimeFormat('zh-HK', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Hong_Kong',
  }).format(new Date(when));
}

export function alreadyCheckedInCopy({ helperName, scannedAt } = {}) {
  const who = String(helperName || '').trim() || '接待';
  return `已報到 ✓ 由 ${who} 於 ${formatCheckInTime(scannedAt)} 簽到`;
}

/**
 * One scan log per guest. The log is the lock: a second transaction
 * sees it and does not write. Each person in a party is their own
 * guest doc, so 3 of 4 then the 4th still checks in.
 */
export function planCheckIn({ log }) {
  if (log?.exists) {
    const data = log.data || {};
    return {
      action: 'already',
      helperName: data.helperName || '',
      helperUid: data.helperUid || '',
      scannedAt: typeof data.scannedAt === 'number' ? data.scannedAt : null,
      guestDocId: data.guestDocId || '',
    };
  }
  return { action: 'check-in' };
}

export function canUndoCheckIn({ isOwner, actorUid, scannedBy, scannedAt, now }) {
  if (isOwner) return { ok: true };
  if (!actorUid || actorUid !== scannedBy) return { ok: false, reason: 'not-yours' };
  if (typeof scannedAt !== 'number') return { ok: false, reason: 'not-yours' };
  if (now - scannedAt > UNDO_WINDOW_MS || now < scannedAt) {
    return { ok: false, reason: 'too-late' };
  }
  return { ok: true };
}

export function validateWalkIn(input = {}) {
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

export function findSeatQueryError(query) {
  const q = String(query || '').trim();
  if (!q) return 'empty';
  const hasCjk = /[\u3400-\u9fff]/.test(q);
  const min = hasCjk ? 2 : 3;
  if ([...q].length < min) return 'short';
  return null;
}

export function maskGuestName(name) {
  const chars = [...String(name || '')];
  if (chars.length <= 1) return String(name || '');
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}*${chars[chars.length - 1]}`;
}

export function presentFindSeatMatches(matches) {
  const rows = (matches || []).slice(0, 5);
  if (rows.length <= 1) return rows;
  return rows.map((row) => ({ ...row, name: maskGuestName(row.name) }));
}

export function liveTableLabel({ assignmentTableId, tables, guestTableNumber }) {
  if (assignmentTableId) {
    const table = (tables || []).find((item) => item.id === assignmentTableId);
    if (table?.label) return String(table.label);
    return String(assignmentTableId);
  }
  const fallback = String(guestTableNumber || '').trim();
  return fallback && fallback !== '未分配' ? fallback : '';
}

/**
 * Idempotent reception check-in. Reads scanLog/{guestDocId} inside
 * the transaction. The rules allow that doc to be created once.
 */
export async function commitReceptionCheckIn(db, {
  appId,
  ownerUid,
  eventId,
  guestDocId,
  guestId,
  guestName,
  helperUid,
  helperName,
  tableLabel,
  tableId,
  scannedAt = Date.now(),
}) {
  const logId = scanLogIdForGuest(guestDocId);
  const guestRef = doc(db, 'artifacts', appId, 'users', ownerUid, 'events', eventId, 'guests', guestDocId);
  const logRef = doc(db, 'artifacts', appId, 'users', ownerUid, 'events', eventId, 'scanLog', logId);
  const checkInRef = doc(db, 'artifacts', appId, 'users', ownerUid, 'events', eventId, 'seatingCheckIns', guestDocId);
  let outcome;
  try {
    outcome = await runTransaction(db, async (tx) => {
    const logSnap = await tx.get(logRef);
    const plan = planCheckIn({
      log: {
        exists: logSnap.exists(),
        data: logSnap.exists() ? logSnap.data() : null,
      },
    });
    if (plan.action === 'already') {
      return {
        ok: true,
        already: true,
        helperName: plan.helperName,
        helperUid: plan.helperUid,
        scannedAt: plan.scannedAt,
        guestDocId,
        message: alreadyCheckedInCopy(plan),
      };
    }
    // The scan log is the lock. A transaction that also updates
    // /guests makes the emulator read that doc, and a scan helper
    // is not allowed to read phone and notes. The guest update is
    // a normal write after this create commits.
    tx.set(logRef, {
      guestId: guestId || guestDocId,
      guestDocId,
      guestName: guestName || '',
      helperUid,
      helperName,
      eventId,
      scannedAt,
      tableLabel: tableLabel || null,
    });
    return { ok: true, already: false, guestDocId, scannedAt };
    });
  } catch (err) {
    const code = String(err?.code || '');
    if (!code.includes('permission-denied')) throw err;
    const snap = await getDoc(logRef);
    if (!snap.exists()) throw err;
    const data = snap.data() || {};
    return {
      ok: true,
      already: true,
      helperName: data.helperName || '',
      helperUid: data.helperUid || '',
      scannedAt: typeof data.scannedAt === 'number' ? data.scannedAt : null,
      guestDocId,
      message: alreadyCheckedInCopy(data),
    };
  }
  if (outcome.already) return outcome;
  await updateDoc(guestRef, {
    hasAttended: true,
    lastScannedBy: helperUid,
    lastScannedByName: helperName,
    lastScannedAt: scannedAt,
  });
  await setDoc(checkInRef, {
    guestId: guestDocId,
    tableId: tableId || null,
    scannedAt,
    helperUid,
  }, { merge: true });
  return { ok: true, already: false, guestDocId, scannedAt };
}
