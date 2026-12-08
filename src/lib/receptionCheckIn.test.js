import { describe, expect, it } from 'vitest';
import {
  alreadyCheckedInCopy,
  canUndoCheckIn,
  findSeatQueryError,
  liveTableLabel,
  maskGuestName,
  planCheckIn,
  presentFindSeatMatches,
  validateWalkIn,
} from './receptionCheckIn';

const AT = Date.parse('2026-12-09T11:02:00Z');

describe('reception check-in', () => {
  it('checks in when there is no scan log', () => {
    expect(planCheckIn({ log: { exists: false } }).action).toBe('check-in');
  });

  it('returns who and when from the existing log', () => {
    const plan = planCheckIn({
      log: {
        exists: true,
        data: { helperName: '接待一', helperUid: 'h1', scannedAt: AT, guestDocId: 'g1' },
      },
    });
    expect(plan.action).toBe('already');
    expect(alreadyCheckedInCopy(plan)).toBe('已報到 ✓ 由 接待一 於 19:02 簽到');
  });

  it('lets the owner undo any time and a helper only their own scan within 10 minutes', () => {
    expect(canUndoCheckIn({
      isOwner: true, actorUid: 'owner', scannedBy: 'h1', scannedAt: AT, now: AT + 60 * 60_000,
    }).ok).toBe(true);
    expect(canUndoCheckIn({
      isOwner: false, actorUid: 'h1', scannedBy: 'h1', scannedAt: AT, now: AT + 9 * 60_000,
    }).ok).toBe(true);
    expect(canUndoCheckIn({
      isOwner: false, actorUid: 'h2', scannedBy: 'h1', scannedAt: AT, now: AT + 1000,
    }).reason).toBe('not-yours');
    expect(canUndoCheckIn({
      isOwner: false, actorUid: 'h1', scannedBy: 'h1', scannedAt: AT, now: AT + 11 * 60_000,
    }).reason).toBe('too-late');
  });

  it('validates a walk-in', () => {
    expect(validateWalkIn({ name: '陳大文' })).toMatchObject({
      ok: true, name: '陳大文', partySize: 1, tableNumber: '未分配',
    });
    expect(validateWalkIn({ name: '  ', partySize: 1 }).ok).toBe(false);
    expect(validateWalkIn({ name: '陳大文', partySize: 0 }).ok).toBe(false);
  });

  it('masks find-seat names only when several people match', () => {
    expect(findSeatQueryError('陳')).toBe('short');
    expect(findSeatQueryError('陳小')).toBeNull();
    expect(findSeatQueryError('Em')).toBe('short');
    expect(findSeatQueryError('Emi')).toBeNull();
    expect(maskGuestName('陳小明')).toBe('陳*明');
    const one = presentFindSeatMatches([{ name: '陳小明', tableLabel: 'T30' }]);
    expect(one[0].name).toBe('陳小明');
    const many = presentFindSeatMatches([
      { name: '陳小明', tableLabel: '主家1' },
      { name: '陳大明', tableLabel: 'T07' },
    ]);
    expect(many.map((row) => row.name)).toEqual(['陳*明', '陳*明']);
  });

  it('reads the live table label after a move', () => {
    expect(liveTableLabel({
      assignmentTableId: 'table-30',
      tables: [{ id: 'table-30', label: 'T30' }],
      guestTableNumber: 'T04',
    })).toBe('T30');
  });
});
