import { describe, expect, it } from 'vitest';
import {
  countRefusalReason,
  parseCountArgs,
  privateVendorFields,
} from './count-vendor-private-fields.mjs';

describe('vendor private-field count', () => {
  it('refuses unless the caller asks for a read-only production count', () => {
    expect(countRefusalReason(parseCountArgs([]))).toMatch(/--read-only/);
    expect(countRefusalReason(parseCountArgs(['--read-only']))).toMatch(/savetheday-2377a/);
    expect(countRefusalReason(parseCountArgs([
      '--project', 'savetheday-2377a', '--read-only',
    ]))).toBeNull();
  });

  it('counts only the private keys and ignores blanks', () => {
    expect(privateVendorFields({
      name: '金龍酒席',
      email: 'a@b.c',
      phone: '  ',
      plan: 'pro',
      adminNotes: 'internal',
      referralCode: 'ABCD',
    })).toEqual(['email', 'plan', 'adminNotes', 'referralCode']);
  });
});
