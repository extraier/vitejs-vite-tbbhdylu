import { describe, it, expect } from 'vitest';
import { findActiveUnlockId, paymentsAreOpen } from '../src/unlocks';

describe('findActiveUnlockId (re-grant after revoke)', () => {
  const now = 1_800_000_000_000;

  it('returns null when there are no unlocks', () => {
    expect(findActiveUnlockId([], now)).toBeNull();
  });

  it('ignores a revoked unlock so a new payment can grant again', () => {
    const docs = [{ id: 'a', data: { type: 'custom-template', revoked: true, expiresAt: now - 1 } }];
    expect(findActiveUnlockId(docs, now)).toBeNull();
  });

  it('ignores an expired unlock', () => {
    const docs = [{ id: 'a', data: { type: 'custom-template', expiresAt: now - 1000 } }];
    expect(findActiveUnlockId(docs, now)).toBeNull();
  });

  it('returns the active unlock when one exists next to a revoked one', () => {
    const docs = [
      { id: 'old', data: { type: 'custom-template', revoked: true, expiresAt: now - 1 } },
      { id: 'new', data: { type: 'custom-template', expiresAt: null } },
    ];
    expect(findActiveUnlockId(docs, now)).toBe('new');
  });
});

describe('paymentsAreOpen (PayMe / FPS switch)', () => {
  it('is closed when the settings doc is missing', () => {
    expect(paymentsAreOpen(undefined)).toBe(false);
  });

  it('is closed when the field is missing or not exactly true', () => {
    expect(paymentsAreOpen({})).toBe(false);
    expect(paymentsAreOpen({ paymentsOpen: 'true' })).toBe(false);
    expect(paymentsAreOpen({ paymentsOpen: false })).toBe(false);
  });

  it('is open only when paymentsOpen is true', () => {
    expect(paymentsAreOpen({ paymentsOpen: true })).toBe(true);
  });
});
