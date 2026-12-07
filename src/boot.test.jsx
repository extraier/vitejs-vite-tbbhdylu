import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

const authState = vi.hoisted(() => ({
  user: null,
  authChecked: true,
}));

vi.mock('./hooks/useAuth', () => ({
  useAuth: () => ({
    user: authState.user,
    authChecked: authState.authChecked,
    loginWithGoogle: vi.fn(),
    loginWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    sendPasswordReset: vi.fn(),
    continueAsGuest: vi.fn(),
    emailLinkPending: false,
    completeEmailLinkSignIn: vi.fn(),
  }),
}));

vi.mock('./App', () => ({
  default: function AppMock() {
    return <div>FULL_APP</div>;
  },
}));

vi.mock('./components/VendorSignupCard', () => ({
  VendorSignupCard: ({ inviteSlug }) => <div>VENDOR_CARD {inviteSlug}</div>,
}));

import { Boot } from './boot';

beforeEach(() => {
  cleanup();
  authState.user = null;
  authState.authChecked = true;
  window.history.pushState({}, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  delete window.__stdVendorInvite;
});

describe('Boot landing shell', () => {
  it('renders the login screen without loading the full app', async () => {
    render(<Boot />);
    expect(await screen.findByRole('button', { name: /使用 Google 帳號登入/ })).toBeTruthy();
    expect(screen.queryByText('FULL_APP')).toBeNull();
  });

  it('waits for auth before showing the login screen', () => {
    authState.authChecked = false;
    render(<Boot />);
    expect(screen.getByText('系統連接中...')).toBeTruthy();
    expect(screen.queryByText('FULL_APP')).toBeNull();
    expect(screen.queryByRole('button', { name: /使用 Google 帳號登入/ })).toBeNull();
  });

  it('opens couple signup from #signup on the light shell', async () => {
    window.history.pushState({}, '', '/#signup');
    render(<Boot />);
    expect(await screen.findByRole('button', { name: /建立帳號/ })).toBeTruthy();
    expect(screen.queryByText('FULL_APP')).toBeNull();
  });

  it('opens a vendor invite link on the light shell and strips the token', async () => {
    window.history.pushState({}, '', '/?signup=1&venue=grand-ballroom&token=secret');
    render(<Boot />);
    expect(await screen.findByText(/VENDOR_CARD grand-ballroom/)).toBeTruthy();
    expect(window.location.search).not.toContain('token');
    expect(window.location.search).not.toContain('venue');
    expect(sessionStorage.getItem('pendingVendorInvite')).toContain('grand-ballroom');
    expect(screen.queryByText('FULL_APP')).toBeNull();
  });

  it('opens the vendor card from #signup-as-vendor', async () => {
    window.history.pushState({}, '', '/#signup-as-vendor');
    render(<Boot />);
    expect(await screen.findByText(/VENDOR_CARD/)).toBeTruthy();
    expect(screen.queryByText('FULL_APP')).toBeNull();
  });

  it('loads the full app for a guest portal link before auth resolves', async () => {
    authState.authChecked = false;
    window.history.pushState({}, '', '/?o=owner&e=event&g=guest&token=keep');
    render(<Boot />);
    expect(await screen.findByText('FULL_APP')).toBeTruthy();
    expect(window.location.search).toContain('token=keep');
  });

  it('loads the full app for find-seat and a stashed partner invite', async () => {
    window.history.pushState({}, '', '/?find-seat=abc');
    const { unmount } = render(<Boot />);
    expect(await screen.findByText('FULL_APP')).toBeTruthy();
    unmount();
    cleanup();

    localStorage.setItem(
      '__heropartnerinvite_token',
      JSON.stringify({ token: 'live', stashedAt: Date.now() }),
    );
    window.history.pushState({}, '', '/');
    render(<Boot />);
    expect(await screen.findByText('FULL_APP')).toBeTruthy();
  });

  it('loads the full app once a user is signed in', async () => {
    authState.user = { uid: 'user-1' };
    render(<Boot />);
    expect(await screen.findByText('FULL_APP')).toBeTruthy();
  });

  it('renders a legal notice without the app', async () => {
    window.history.pushState({}, '', '/privacy');
    render(<Boot />);
    expect(await screen.findByText(/尚未在應用程式內刊登/)).toBeTruthy();
    expect(screen.queryByText('FULL_APP')).toBeNull();
  });
});

describe('landing entry does not statically import the full app', () => {
  it('keeps App and the Functions SDK off the boot module graph', async () => {
    const boot = readFileSync(join(process.cwd(), 'src/boot.jsx'), 'utf8');
    const auth = readFileSync(join(process.cwd(), 'src/hooks/useAuth.js'), 'utf8');
    expect(boot).toContain("import('./App')");
    expect(boot).not.toMatch(/import\s+App\s+from/);
    expect(boot).not.toContain("from './lib/firebase'");
    expect(auth).toContain("from '../lib/firebaseAuth'");
    expect(auth).not.toMatch(/from\s+['"]firebase\/functions['"]/);
    expect(auth).not.toMatch(/from\s+['"]\.\.\/lib\/firebase['"]/);
    expect(auth).toContain("import('firebase/functions')");
  });
});
