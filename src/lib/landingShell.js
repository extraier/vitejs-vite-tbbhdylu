// Decides what the first paint of a URL is allowed to download.
//
// `login` and `vendor` stay on the small landing shell (LoginScreen
// or the vendor signup card). `app` loads the full application,
// which is what couple, guest, helper, and find-seat routes need.
// `legal` is the short notice page and does not need either bundle.

import { parseGuestParams } from './guestMode';
import { legalNoticeKey } from './legalNotice';
import { authEntryState } from './authEntry';
import { captureVendorInvite } from './vendorInviteLink';

const PARTNER_STORAGE_KEY = '__heropartnerinvite_token';
const PARTNER_STALE_MS = 7 * 24 * 60 * 60 * 1000;

export function readPartnerTokenStashed(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PARTNER_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token) return false;
    if (Date.now() - Number(parsed.stashedAt) > PARTNER_STALE_MS) return false;
    return true;
  } catch {
    return false;
  }
}

export function landingShellDecision({
  pathname = '/',
  search = '',
  hash = '',
  partnerTokenStashed = false,
  signingUpAs = null,
} = {}) {
  const path = String(pathname || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (path === '/delete-account') return { kind: 'delete-account' };

  const legal = legalNoticeKey(pathname);
  if (legal) return { kind: 'legal', page: legal };

  const query = String(search || '');
  const params = new URLSearchParams(query.replace(/^\?/, ''));
  if (params.has('find-seat')) return { kind: 'app', reason: 'find-seat' };
  if (parseGuestParams(query.startsWith('?') || query === '' ? query : `?${query}`).isGuestMode) {
    return { kind: 'app', reason: 'guest' };
  }
  if (params.has('t') || partnerTokenStashed) return { kind: 'app', reason: 'partner' };

  const entry = authEntryState(hash);
  let inviteSlug = '';
  try {
    inviteSlug = captureVendorInvite({ search: query, hash }).invite?.slug || '';
  } catch {
    inviteSlug = '';
  }
  if (signingUpAs === 'vendor' || entry.signingUpAs === 'vendor' || inviteSlug) {
    return { kind: 'vendor', inviteSlug };
  }
  return { kind: 'login', signup: entry.loginMode === 'signup' };
}
