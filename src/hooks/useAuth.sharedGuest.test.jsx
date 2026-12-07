// Boot (landing shell) and App each mount useAuth. A guest session
// accepted in the first instance must also be accepted by the second,
// or 訪客模式 bounces back to the login screen.
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const listeners = new Set();
let current = null;
vi.mock('../lib/firebaseAuth', () => ({ auth: {} }));
vi.mock('firebase/auth', () => {
  const noop = vi.fn();
  return {
    GoogleAuthProvider: vi.fn(),
    EmailAuthProvider: { credential: vi.fn() },
    onAuthStateChanged: (_auth, cb) => {
      listeners.add(cb);
      cb(current);
      return () => listeners.delete(cb);
    },
    signInAnonymously: vi.fn(async () => {
      current = { uid: 'anon-1', isAnonymous: true };
      listeners.forEach((cb) => cb(current));
    }),
    isSignInWithEmailLink: () => false,
    signInWithEmailLink: noop,
    signInWithPopup: noop,
    signInWithRedirect: noop,
    getRedirectResult: vi.fn(async () => null),
    signInWithEmailAndPassword: noop,
    createUserWithEmailAndPassword: noop,
    sendPasswordResetEmail: noop,
    signOut: vi.fn(async () => {
      current = null;
      listeners.forEach((cb) => cb(null));
    }),
    linkWithCredential: noop,
    reauthenticateWithCredential: noop,
    updatePassword: noop,
    signInWithCustomToken: noop,
    setPersistence: vi.fn(async () => {}),
    browserLocalPersistence: {},
  };
});

import { useAuth } from './useAuth';

describe('useAuth shared guest acceptance', () => {
  it('a second instance mounted after continueAsGuest sees the guest user', async () => {
    const shell = renderHook(() => useAuth());
    await act(async () => {
      await shell.result.current.continueAsGuest();
    });
    await waitFor(() => expect(shell.result.current.user?.uid).toBe('anon-1'));

    const app = renderHook(() => useAuth());
    await waitFor(() => expect(app.result.current.authChecked).toBe(true));
    expect(app.result.current.user?.uid).toBe('anon-1');

    await act(async () => {
      await app.result.current.logout();
    });
    const fresh = renderHook(() => useAuth());
    await waitFor(() => expect(fresh.result.current.authChecked).toBe(true));
    expect(fresh.result.current.user).toBe(null);
  });
});
