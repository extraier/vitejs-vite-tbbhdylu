import { describe, expect, it } from 'vitest';
import { MAX_SHARE_TOKEN_DEVICES, shareTokenReuse } from '../src/shareTokenPure';

const redeemed = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `uid-${i}`, redeemedByUid: `uid-${i}` }));

describe('shareTokenReuse', () => {
  it('allows the first redemption', () => {
    expect(shareTokenReuse([], 'guest-a')).toBeNull();
  });

  it('allows the same uid to redeem again', () => {
    expect(shareTokenReuse([{ id: 'guest-a', redeemedByUid: 'guest-a' }], 'guest-a')).toBeNull();
  });

  it('allows a second device (e.g. Gmail browser then Safari)', () => {
    expect(shareTokenReuse([{ id: 'guest-a', redeemedByUid: 'guest-a' }], 'guest-b')).toBeNull();
  });

  it('allows up to 10 devices and rejects the 11th', () => {
    expect(MAX_SHARE_TOKEN_DEVICES).toBe(10);
    expect(shareTokenReuse(redeemed(9), 'new')).toBeNull();
    expect(shareTokenReuse(redeemed(10), 'new')).toBe('taken');
  });

  it('lets an already-bound device back in even when the limit is reached', () => {
    expect(shareTokenReuse(redeemed(10), 'uid-3')).toBeNull();
  });

  it('rejects new devices once a link for this guest was revoked', () => {
    expect(shareTokenReuse([{ id: 'guest-a', redeemedByUid: 'guest-a', revoked: true }], 'guest-b')).toBe('taken');
  });
});
