import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shouldHoldForHelperEntry, shouldShowHelperWaitingScreen } from './helperEntry';

const signedIn = {
  isGuestMode: false,
  hasUser: true,
  isAnonymous: false,
  hasEmail: true,
  helperLoading: false,
  eventsLoading: false,
  isActiveHelper: false,
  assignmentCount: 0,
  isAdmin: false,
  isVendor: false,
  userRole: 'owner',
  eventCount: 0,
  currentEvent: false,
  currentView: 'events-dashboard',
  postLoginIntent: null,
  partnerInvitePending: false,
  choseCoupleLobby: false,
};

describe('shouldShowHelperWaitingScreen', () => {
  it('shows the waiting screen for a signed-in user with no wedding and no invite', () => {
    expect(shouldShowHelperWaitingScreen(signedIn)).toBe(true);
  });

  it('does not treat the default owner role as couple ownership', () => {
    expect(shouldShowHelperWaitingScreen({ ...signedIn, userRole: 'owner' })).toBe(true);
  });

  it('keeps couples who already have a project on the lobby', () => {
    expect(shouldShowHelperWaitingScreen({ ...signedIn, eventCount: 1 })).toBe(false);
  });

  it('lets a new couple open the lobby on purpose', () => {
    expect(shouldShowHelperWaitingScreen({ ...signedIn, choseCoupleLobby: true })).toBe(false);
  });

  it('still shows a pending invite after they opened the couple lobby', () => {
    expect(shouldShowHelperWaitingScreen({
      ...signedIn,
      choseCoupleLobby: true,
      assignmentCount: 1,
    })).toBe(true);
  });

  it('skips vendors, admins, active helpers, and reception preview', () => {
    expect(shouldShowHelperWaitingScreen({ ...signedIn, isVendor: true })).toBe(false);
    expect(shouldShowHelperWaitingScreen({ ...signedIn, isAdmin: true })).toBe(false);
    expect(shouldShowHelperWaitingScreen({ ...signedIn, isActiveHelper: true })).toBe(false);
    expect(shouldShowHelperWaitingScreen({ ...signedIn, userRole: 'reception' })).toBe(false);
    expect(shouldShowHelperWaitingScreen({ ...signedIn, userRole: 'vendor' })).toBe(false);
  });

  it('does not flash the screen while invites or projects are still loading', () => {
    expect(shouldShowHelperWaitingScreen({ ...signedIn, helperLoading: true })).toBe(false);
    expect(shouldShowHelperWaitingScreen({ ...signedIn, eventsLoading: true })).toBe(false);
  });

  it('does not trap vendor onboarding or a partner invite', () => {
    expect(shouldShowHelperWaitingScreen({
      ...signedIn,
      postLoginIntent: 'vendor-onboarding',
    })).toBe(false);
    expect(shouldShowHelperWaitingScreen({
      ...signedIn,
      currentView: 'vendor-onboarding',
    })).toBe(false);
    expect(shouldShowHelperWaitingScreen({
      ...signedIn,
      partnerInvitePending: true,
    })).toBe(false);
  });
});

describe('shouldHoldForHelperEntry', () => {
  it('holds the couple lobby until we know whether this account has a project', () => {
    expect(shouldHoldForHelperEntry({ ...signedIn, eventsLoading: true })).toBe(true);
    expect(shouldHoldForHelperEntry({ ...signedIn, helperLoading: true })).toBe(true);
    expect(shouldHoldForHelperEntry(signedIn)).toBe(false);
  });

  it('does not hold a couple who already chose the lobby', () => {
    expect(shouldHoldForHelperEntry({
      ...signedIn,
      eventsLoading: true,
      choseCoupleLobby: true,
    })).toBe(false);
  });

  it('is what App.jsx uses for the signed-in gate', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    expect(src).toContain('shouldShowHelperWaitingScreen(helperEntry)');
    expect(src).not.toContain("userRole !== 'owner' &&\n    userRole !== 'vendor'");
  });

  it('does not hold vendors', () => {
    expect(shouldHoldForHelperEntry({
      ...signedIn,
      isVendor: true,
      eventsLoading: true,
    })).toBe(false);
  });
});
