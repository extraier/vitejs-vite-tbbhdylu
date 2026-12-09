import { describe, expect, it } from 'vitest';
import {
  confirmTextAccepted,
  deletedStoragePrefixes,
  eventDeletionDecision,
  isVendorProjectionPath,
  keptStoragePrefixes,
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

  it('deletes inquiries this uid sent or received', () => {
    expect(shouldDeleteInquiry({ vendorUid: 'uid-b', coupleUid: 'owner-a' }, 'uid-b')).toBe(true);
    expect(shouldDeleteInquiry({ coupleUid: 'uid-b', vendorUid: 'other' }, 'uid-b')).toBe(true);
    expect(shouldDeleteInquiry({ vendorUid: 'other', coupleUid: 'owner-a' }, 'uid-b')).toBe(false);
  });
});
