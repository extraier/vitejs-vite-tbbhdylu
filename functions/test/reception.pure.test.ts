import { describe, expect, it } from 'vitest';
import {
  canUndoCheckIn,
  findSeatQueryError,
  maskGuestName,
  matchLiveGuests,
  presentFindSeatMatches,
  findSeatAdmission,
  FIND_SEAT_IP_LIMIT,
  FIND_SEAT_TOKEN_LIMIT,
  validateWalkIn,
} from '../src/reception.pure';

describe('reception callables', () => {
  it('masks a crowded find-seat result and keeps a single match readable', () => {
    expect(findSeatQueryError('陳')).toBe('short');
    expect(maskGuestName('陳小明')).toBe('陳*明');
    const live = matchLiveGuests(
      [
        { id: 'g1', name: '蔡美玲', tableNumber: 'T04' },
        { id: 'g2', name: '陳小明', tableNumber: '主家1' },
        { id: 'g3', name: '陳大明', tableNumber: 'T07' },
      ],
      [
        { guestId: 'g1', tableId: 'table-30', assignedAt: 1_700_000_000_000 },
      ],
      [{ id: 'table-30', label: 'T30' }],
      '陳',
    );
    expect(live.matches.map((row) => row.name)).toEqual(['陳*明', '陳*明']);
    expect(live.matches.every((row) => row.tableLabel)).toBe(true);
    const moved = matchLiveGuests(
      [{ id: 'g1', name: '蔡美玲', tableNumber: 'T30' }],
      [{ guestId: 'g1', tableId: 'table-30', assignedAt: 1_700_000_000_000 }],
      [{ id: 'table-30', label: 'T30' }],
      '蔡美玲',
    );
    expect(moved.matches).toEqual([
      { guestDocId: 'g1', name: '蔡美玲', tableLabel: 'T30', tableId: 'table-30' },
    ]);
    expect(presentFindSeatMatches(moved.matches)[0].name).toBe('蔡美玲');
  });

  it('allows 200 searches from one IP within a minute for one wedding', () => {
    for (let n = 1; n <= 200; n += 1) {
      expect(findSeatAdmission({ tokenCount: n, ipCount: n })).toBe('allow');
    }
    expect(findSeatAdmission({
      tokenCount: FIND_SEAT_TOKEN_LIMIT,
      ipCount: 1,
    })).toBe('allow');
    expect(findSeatAdmission({
      tokenCount: FIND_SEAT_TOKEN_LIMIT + 1,
      ipCount: 1,
    })).toBe('block');
    expect(findSeatAdmission({
      tokenCount: 1,
      ipCount: FIND_SEAT_IP_LIMIT + 1,
    })).toBe('block');
  });

  it('checks undo and walk-in input', () => {
    const at = 1_000_000;
    expect(canUndoCheckIn({
      isOwner: false, actorUid: 'h1', scannedBy: 'h1', scannedAt: at, now: at + 9 * 60_000,
    }).ok).toBe(true);
    expect(canUndoCheckIn({
      isOwner: false, actorUid: 'h1', scannedBy: 'h1', scannedAt: at, now: at + 11 * 60_000,
    })).toEqual({ ok: false, reason: 'too-late' });
    expect(validateWalkIn({ name: '即場陳', partySize: 2, tableNumber: 'T12', note: '朋友' })).toMatchObject({
      ok: true, partySize: 2, tableNumber: 'T12',
    });
  });
});
