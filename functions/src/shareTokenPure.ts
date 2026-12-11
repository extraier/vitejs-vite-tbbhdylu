/**
 * Device limit for verifyShareToken (email invitation link / QR).
 *
 * One invitation link may be opened on up to MAX_SHARE_TOKEN_DEVICES
 * auth uids (phone camera, Gmail in-app browser, Safari, a partner's
 * phone...). Each device gets its own guestLinks/{uid} doc. The same uid
 * may always re-open. A revoked link for this guest blocks new devices.
 */
export const MAX_SHARE_TOKEN_DEVICES = 10;

export function shareTokenReuse(docs: Array<{
  id: string;
  redeemedByUid?: unknown;
  revoked?: unknown;
}>, authUid: string, maxDevices: number = MAX_SHARE_TOKEN_DEVICES): 'taken' | null {
  const others = new Set<string>();
  for (const doc of docs) {
    if (doc.id === authUid) continue;
    if (doc.revoked === true) return 'taken';
    if (typeof doc.redeemedByUid === 'string' && doc.redeemedByUid.length > 0) {
      others.add(doc.redeemedByUid);
    }
  }
  return others.size >= maxDevices ? 'taken' : null;
}
