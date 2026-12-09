import { describe, expect, it } from 'vitest';
import { publicVendorDirectoryFields } from '../src/vendorDirectoryFields';

describe('publicVendorDirectoryFields', () => {
  it('keeps directory fields and drops private keys', () => {
    expect(publicVendorDirectoryFields({
      name: '光影工作室',
      category: 'photography',
      status: 'approved',
      rating: 4.8,
      email: 'v1@studio.hk',
      phone: '+85290001111',
      plan: 'paid',
      adminNotes: 'do not feature',
      referralCode: 'REF-1',
      invitationToken: 'secret',
    })).toEqual({
      name: '光影工作室',
      category: 'photography',
      status: 'approved',
      rating: 4.8,
    });
  });
});
