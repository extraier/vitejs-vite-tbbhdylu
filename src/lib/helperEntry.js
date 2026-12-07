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
