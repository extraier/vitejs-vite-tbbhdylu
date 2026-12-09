import { describe, expect, it } from 'vitest';
import { landingShellDecision, readPartnerTokenStashed } from './landingShell';

describe('landingShellDecision', () => {
  it('keeps a plain landing on the login shell', () => {
    expect(landingShellDecision({ pathname: '/', search: '', hash: '' })).toEqual({
      kind: 'login',
      signup: false,
    });
  });

  it('opens couple signup without the full app', () => {
    expect(landingShellDecision({ hash: '#signup' })).toEqual({
      kind: 'login',
      signup: true,
    });
  });

  it('opens the vendor card for the vendor hash and invite links', () => {
    expect(landingShellDecision({ hash: '#signup-as-vendor' }).kind).toBe('vendor');
    expect(
      landingShellDecision({ search: '?signup=1&venue=grand-ballroom&token=abc' }).kind,
    ).toBe('vendor');
    expect(landingShellDecision({ signingUpAs: 'vendor' }).kind).toBe('vendor');
  });

  it('loads the full app for guest, find-seat, and partner links', () => {
    expect(
      landingShellDecision({ search: '?o=owner&e=event&g=guest&token=t' }).reason,
    ).toBe('guest');
    expect(landingShellDecision({ search: '?find-seat=seat-token' }).reason).toBe('find-seat');
    expect(landingShellDecision({ search: '?t=partner-token' }).reason).toBe('partner');
    expect(landingShellDecision({ partnerTokenStashed: true }).reason).toBe('partner');
  });

  it('does not treat a referral or helper-invite link as the full app', () => {
    expect(landingShellDecision({ search: '?ref=STD-ABCDE' }).kind).toBe('login');
    expect(
      landingShellDecision({ search: '?__heroinvite=1&email=helper@example.com' }).kind,
    ).toBe('login');
  });

  it('serves the public delete-account page without the app', () => {
    expect(landingShellDecision({ pathname: '/delete-account' })).toEqual({
      kind: 'delete-account',
    });
    expect(landingShellDecision({ pathname: '/delete-account/' }).kind).toBe('delete-account');
  });

  it('serves legal paths without the app', () => {
    expect(landingShellDecision({ pathname: '/privacy' })).toEqual({
      kind: 'legal',
      page: 'privacy',
    });
  });

  it('ignores a stale partner token in storage', () => {
    const storage = {
      getItem: () => JSON.stringify({
        token: 'old',
        stashedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
      }),
    };
    expect(readPartnerTokenStashed(storage)).toBe(false);
  });
});
