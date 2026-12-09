import { describe, expect, it } from 'vitest';
import {
  CO_OWNER_BLOCK_MESSAGE,
  coOwnerDocIsActive,
  confirmTextAccepted,
  deletedStoragePrefixes,
  eventDeletionDecision,
  isVendorProjectionPath,
  keptStoragePrefixes,
  otherCoOwnerUids,
  ownedAccountHasActiveCoOwner,
  parseUserEventPath,
  retainedPaymentRecord,
  shouldDeleteInquiry,
  userSubcollectionAction,
} from '../src/accountDeletion.pure';

describe('account deletion policy', () => {
  it('accepts only the typed confirm 刪除', () => {
    expect(confirmTextAccepted('刪除')).toBe(true);
    expect(confirmTextAccepted('删除')).toBe(false);
    expect(confirmTextAccepted('DELETE')).toBe(false);
    expect(confirmTextAccepted(' 刪除')).toBe(false);
  });

  it('keeps payment receipts and deletes every other user subcollection', () => {
    expect(userSubcollectionAction('paymentReceipts')).toBe('keep');
    expect(userSubcollectionAction('events')).toBe('delete');
    expect(userSubcollectionAction('helpers')).toBe('delete');
    expect(userSubcollectionAction('unlocks')).toBe('delete');
  });

  it('deletes a wedding this uid owns', () => {
    expect(eventDeletionDecision({
      path: 'artifacts/savetheday-production/users/uid-b/events/wedding-b',
      ownerUid: 'uid-b',
      eventId: 'wedding-b',
      coOwners: ['uid-b', 'uid-a'],
    }, 'uid-b')).toBe('delete-owned');
  });

  it('removes a co-owner without deleting the other wedding', () => {
    expect(eventDeletionDecision({
      path: 'artifacts/savetheday-production/users/owner-a/events/wedding-a',
      ownerUid: 'owner-a',
      eventId: 'wedding-a',
      coOwners: ['owner-a', 'uid-b'],
    }, 'uid-b')).toBe('remove-co-owner');
  });

  it('leaves an unrelated wedding alone', () => {
    expect(eventDeletionDecision({
      path: 'artifacts/savetheday-production/users/owner-a/events/wedding-a',
      ownerUid: 'owner-a',
      eventId: 'wedding-a',
      coOwners: ['owner-a'],
    }, 'uid-b')).toBe('leave');
  });

  it('keeps accounting amounts and drops guest names', () => {
    expect(retainedPaymentRecord({
      paymentId: 'p1',
      amount: 500,
      guestName: '嘉賓',
      kind: 'red-packet-self-report',
      notes: 'private',
    })).toEqual({
      paymentId: 'p1',
      amount: 500,
      kind: 'red-packet-self-report',
    });
  });

  it('deletes portfolio storage and keeps payment screenshots', () => {
    expect(deletedStoragePrefixes('uid-b')).toContain('vendors/uid-b/portfolio/');
    expect(deletedStoragePrefixes('uid-b')).not.toContain('payment-receipts/uid-b/');
    expect(keptStoragePrefixes('uid-b')).toEqual(['payment-receipts/uid-b/']);
  });

  it('parses an event path and recognises a vendor projection', () => {
    const path = 'artifacts/savetheday-production/users/owner-a/events/wedding-a/vendorViews/uid-b/rundown/slot';
    expect(parseUserEventPath(path)).toEqual({ ownerUid: 'owner-a', eventId: 'wedding-a' });
    expect(isVendorProjectionPath(path)).toBe(true);
    expect(isVendorProjectionPath('artifacts/savetheday-production/users/owner-a/events/wedding-a/rundown/slot')).toBe(false);
  });

  it('blocks deletion when an owned event still lists another co-owner', () => {
    expect(otherCoOwnerUids(['owner-a', 'partner-b'], 'owner-a')).toEqual(['partner-b']);
    expect(otherCoOwnerUids(['owner-a'], 'owner-a')).toEqual([]);
    expect(ownedAccountHasActiveCoOwner({
      ownerUid: 'owner-a',
      events: [{ coOwners: ['owner-a', 'partner-b'] }],
      coOwnerDocs: [],
    })).toBe(true);
  });

  it('blocks when the coOwners doc is active even if the event array is stale', () => {
    expect(coOwnerDocIsActive({
      id: 'partner-b',
      status: 'active',
      coOwnerUid: 'partner-b',
    }, 'owner-a')).toBe(true);
    expect(ownedAccountHasActiveCoOwner({
      ownerUid: 'owner-a',
      events: [{ coOwners: ['owner-a'] }],
      coOwnerDocs: [{ id: 'partner-b', status: 'active', coOwnerUid: 'partner-b' }],
    })).toBe(true);
    expect(CO_OWNER_BLOCK_MESSAGE).toBe(
      '你嘅婚禮仲有另一半共同管理。請先喺婚禮設定移除對方，或者聯絡我哋轉移婚禮，之後再刪除帳戶。',
    );
  });

  it('allows deletion after the partner is revoked and removed from the array', () => {
    expect(coOwnerDocIsActive({
      id: 'partner-b',
      status: 'revoked',
      coOwnerUid: 'partner-b',
    }, 'owner-a')).toBe(false);
    expect(coOwnerDocIsActive({
      id: 'partner-b',
      status: 'pending',
      coOwnerUid: 'partner-b',
    }, 'owner-a')).toBe(false);
    expect(ownedAccountHasActiveCoOwner({
      ownerUid: 'owner-a',
      events: [{ coOwners: ['owner-a'] }],
      coOwnerDocs: [{ id: 'partner-b', status: 'revoked', coOwnerUid: 'partner-b' }],
    })).toBe(false);
  });

  it('still blocks if the array keeps the partner after the doc was revoked', () => {
    expect(ownedAccountHasActiveCoOwner({
      ownerUid: 'owner-a',
      events: [{ coOwners: ['owner-a', 'partner-b'] }],
      coOwnerDocs: [{ id: 'partner-b', status: 'revoked', coOwnerUid: 'partner-b' }],
    })).toBe(true);
  });

  it('deletes inquiries this uid sent or received', () => {
    expect(shouldDeleteInquiry({ vendorUid: 'uid-b', coupleUid: 'owner-a' }, 'uid-b')).toBe(true);
    expect(shouldDeleteInquiry({ coupleUid: 'uid-b', vendorUid: 'other' }, 'uid-b')).toBe(true);
    expect(shouldDeleteInquiry({ vendorUid: 'other', coupleUid: 'owner-a' }, 'uid-b')).toBe(false);
  });
});
