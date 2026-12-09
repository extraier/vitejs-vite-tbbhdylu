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

/**
 * Shown when the path owner still has a partner. redeemPartnerInviteV2
 * writes both signals together; removePartnerV2 clears the array entry
 * and sets the coOwners doc to status "revoked". Either leftover signal
 * means the partner still shares the wedding.
 */
export const CO_OWNER_BLOCK_MESSAGE =
  '你嘅婚禮仲有另一半共同管理。請先喺婚禮設定移除對方，或者聯絡我哋轉移婚禮，之後再刪除帳戶。';

export interface CoOwnerMembership {
  id: string;
  status?: unknown;
  coOwnerUid?: unknown;
}

/** Uids on this event besides the path owner. The owner is often in the array too. */
export function otherCoOwnerUids(coOwners: unknown, ownerUid: string): string[] {
  if (!Array.isArray(coOwners)) return [];
  const seen = new Set<string>();
  for (const entry of coOwners) {
    if (typeof entry !== 'string') continue;
    const partnerUid = entry.trim();
    if (!partnerUid || partnerUid === ownerUid) continue;
    seen.add(partnerUid);
  }
  return [...seen];
}

/**
 * users/{ownerUid}/coOwners/{partnerUid} with status "active".
 * "revoked" and "pending" do not count. Helpers live in a different collection.
 */
export function coOwnerDocIsActive(doc: CoOwnerMembership, ownerUid: string): boolean {
  if (doc.status !== 'active') return false;
  const fromField = typeof doc.coOwnerUid === 'string' ? doc.coOwnerUid.trim() : '';
  const partnerUid = fromField || doc.id;
  return Boolean(partnerUid) && partnerUid !== ownerUid;
}

export function ownedAccountHasActiveCoOwner(args: {
  ownerUid: string;
  events: Array<{ coOwners?: unknown }>;
  coOwnerDocs: CoOwnerMembership[];
}): boolean {
  if (args.events.some((event) => otherCoOwnerUids(event.coOwners, args.ownerUid).length > 0)) {
    return true;
  }
  return args.coOwnerDocs.some((doc) => coOwnerDocIsActive(doc, args.ownerUid));
}
