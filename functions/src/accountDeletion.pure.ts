/**
 * What deleteAccount removes and what it leaves for accounting.
 * The callable does the reads and writes. These functions decide.
 */

export const DELETE_CONFIRM_TEXT = '刪除';
export const APP_ID = 'savetheday-production';

/** Subcollections under users/{uid} that stay after the user doc is gone. */
export const KEPT_USER_SUBCOLLECTIONS = ['paymentReceipts'] as const;

const RETAINED_PAYMENT_KEYS = [
  'paymentId',
  'ownerUid',
  'eventId',
  'amount',
  'previousAmount',
  'status',
  'kind',
  'redeemedByUid',
  'guestDocId',
  'guestId',
] as const;

export function confirmTextAccepted(value: unknown): boolean {
  return value === DELETE_CONFIRM_TEXT;
}

export function userSubcollectionAction(name: string): 'keep' | 'delete' {
  return (KEPT_USER_SUBCOLLECTIONS as readonly string[]).includes(name) ? 'keep' : 'delete';
}

export interface EventRef {
  path: string;
  ownerUid: string;
  eventId: string;
  coOwners?: unknown;
}

/**
 * artifacts/{app}/users/{ownerUid}/events/{eventId}/...
 * Returns null for any other shape.
 */
export function parseUserEventPath(path: string): { ownerUid: string; eventId: string } | null {
  const parts = String(path || '').split('/').filter(Boolean);
  const users = parts.indexOf('users');
  if (users < 0) return null;
  if (parts[users + 2] !== 'events') return null;
  const ownerUid = parts[users + 1];
  const eventId = parts[users + 3];
  if (!ownerUid || !eventId) return null;
  return { ownerUid, eventId };
}

export function isVendorProjectionPath(path: string): boolean {
  return String(path || '').includes('/vendorViews/');
}

/**
 * An event stored under this uid is theirs and is deleted.
 * An event stored under someone else, where this uid is only a
 * co-owner, is kept and this uid is removed from it.
 */
export function eventDeletionDecision(
  event: EventRef,
  uid: string,
): 'delete-owned' | 'remove-co-owner' | 'leave' {
  if (event.ownerUid === uid) return 'delete-owned';
  const coOwners = Array.isArray(event.coOwners) ? event.coOwners : [];
  if (coOwners.includes(uid)) return 'remove-co-owner';
  return 'leave';
}

export function retainedPaymentRecord(data: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const key of RETAINED_PAYMENT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(data, key)) kept[key] = data[key];
  }
  return kept;
}

export function deletedStoragePrefixes(uid: string): string[] {
  return [
    `vendors/${uid}/portfolio/`,
    `social-proofs/${uid}/`,
    `invitation-uploads/${uid}/`,
    `red-packets/${uid}/`,
  ];
}

export function keptStoragePrefixes(uid: string): string[] {
  return [`payment-receipts/${uid}/`];
}

export function shouldDeleteInquiry(
  doc: { vendorUid?: unknown; coupleUid?: unknown; vendorSlug?: unknown; fromUid?: unknown },
  uid: string,
): boolean {
  return doc.vendorUid === uid || doc.coupleUid === uid || doc.vendorSlug === uid || doc.fromUid === uid;
}
