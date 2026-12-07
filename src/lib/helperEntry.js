// Whether a signed-in account should see HelperWaitingScreen
// (「尚未收到邀請」) instead of the couple lobby (總大堂).
//
// userRole starts as 'owner' for every non-guest session, so that
// default is not proof the person owns a wedding. A couple is
// someone who already has a project, or who explicitly opens the
// lobby to create one. An account with no project, no vendor claim,
// and no active helper assignment is the uninvited-helper case.

export function shouldHoldForHelperEntry(input) {
  if (!isHelperEntryCandidate(input)) return false;
  if (input.currentEvent) return false;
  if (input.choseCoupleLobby && !input.assignmentCount) return false;
  return Boolean(input.helperLoading || input.eventsLoading);
}

export function shouldShowHelperWaitingScreen(input) {
  if (!isHelperEntryCandidate(input)) return false;
  if (input.helperLoading || input.eventsLoading) return false;
  if (input.isActiveHelper) return false;
  if (input.eventCount > 0) return false;
  if (input.currentEvent) return false;
  if (input.choseCoupleLobby && !input.assignmentCount) return false;
  return true;
}

function isHelperEntryCandidate(input) {
  if (!input || input.isGuestMode) return false;
  if (!input.hasUser || input.isAnonymous || !input.hasEmail) return false;
  if (input.isAdmin || input.isVendor) return false;
  if (
    input.userRole === 'vendor' ||
    input.userRole === 'reception' ||
    input.userRole === 'guest_portal'
  ) {
    return false;
  }
  if (input.postLoginIntent === 'vendor-onboarding') return false;
  if (input.partnerInvitePending) return false;
  const view = input.currentView || '';
  if (
    view === 'vendor-onboarding' ||
    view === 'vendor-dashboard' ||
    view === 'vendor-profile'
  ) {
    return false;
  }
  return true;
}

// 2026-12-07 — A couple who signs up from the landing page (新人 /
// #signup) has no wedding yet. Without a marker they would land on
// 「尚未收到邀請」. LoginScreen sets a session marker before sign-up;
// App moves it to a per-uid localStorage flag once the uid is known,
// so the choice also survives later visits.
const COUPLE_SIGNUP_KEY = 'std-couple-signup';
const coupleLobbyKey = (uid) => `std-couple-lobby:${uid}`;

export function markCoupleSignup(storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(COUPLE_SIGNUP_KEY, '1');
  } catch {
    // storage unavailable (private mode); the waiting screen still has a button
  }
}

export function clearCoupleSignup(storage = globalThis.sessionStorage) {
  try {
    storage?.removeItem(COUPLE_SIGNUP_KEY);
  } catch {
    // ignore
  }
}

export function rememberCoupleLobby(
  uid,
  local = globalThis.localStorage,
) {
  if (!uid) return;
  try {
    local?.setItem(coupleLobbyKey(uid), '1');
  } catch {
    // ignore
  }
}

// Returns true when this uid has chosen (or signed up for) the couple
// lobby. A pending sign-up marker is moved onto the uid.
export function readCoupleLobbyChoice(
  uid,
  session = globalThis.sessionStorage,
  local = globalThis.localStorage,
) {
  if (!uid) return false;
  try {
    if (session?.getItem(COUPLE_SIGNUP_KEY) === '1') {
      session.removeItem(COUPLE_SIGNUP_KEY);
      rememberCoupleLobby(uid, local);
      return true;
    }
    return local?.getItem(coupleLobbyKey(uid)) === '1';
  } catch {
    return false;
  }
}
