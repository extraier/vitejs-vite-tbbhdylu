import { describe, expect, it } from 'vitest';
import {
  CLAIM_PUBLIC_FAILURE,
  claimConfirmReason,
  claimRequestAllowed,
  hashClaimCode,
  publicClaimFailure,
} from '../src/vendorEmailClaim.pure';

const proof = {
  uid: 'vendor-a',
  email: 'invite@studio.hk',
  codeHash: hashClaimCode('123456'),
  expiresAt: 2_000,
};

describe('vendor email claim proof', () => {
  it('rejects a wrong code', () => {
    expect(claimConfirmReason(proof, {
      uid: 'vendor-a',
      email: 'invite@studio.hk',
      code: '000000',
      now: 1_000,
    })).toBe('wrong');
  });

  it('rejects an expired code', () => {
    expect(claimConfirmReason(proof, {
      uid: 'vendor-a',
      email: 'invite@studio.hk',
      code: '123456',
      now: 2_000,
    })).toBe('expired');
  });

  it('rejects someone else using the code for this address', () => {
    expect(claimConfirmReason(proof, {
      uid: 'vendor-b',
      email: 'invite@studio.hk',
      code: '123456',
      now: 1_000,
    })).toBe('invalid');
  });

  it('accepts the vendor who requested the code', () => {
    expect(claimConfirmReason(proof, {
      uid: 'vendor-a',
      email: 'invite@studio.hk',
      code: '123456',
      now: 1_000,
    })).toBe('ok');
  });

  it('uses one public failure for wrong, expired, and someone else', () => {
    expect(publicClaimFailure('wrong')).toBe(CLAIM_PUBLIC_FAILURE);
    expect(publicClaimFailure('expired')).toBe(CLAIM_PUBLIC_FAILURE);
    expect(publicClaimFailure('invalid')).toBe(CLAIM_PUBLIC_FAILURE);
  });

  it('blocks a sixth request inside the hour', () => {
    const now = 10_000_000;
    const recent = [now - 1000, now - 2000, now - 3000, now - 4000, now - 5000];
    expect(claimRequestAllowed(recent, now)).toBe(false);
    expect(claimRequestAllowed(recent.slice(0, 4), now)).toBe(true);
  });
});
