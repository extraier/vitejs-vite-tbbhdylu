// First paint for the public site.
//
// Logged-out visitors on the marketing / login URLs render here and
// do not download App.jsx. Guest portal, find-seat, partner invite,
// and any signed-in session load the full app on demand.

import { lazy, Suspense, useEffect, useState } from 'react';
import { useAuth } from './hooks/useAuth';
import { LoginScreen } from './screens/LoginScreen';
import { LegalNotice } from './screens/LegalNotice';
import { DeleteAccountPage } from './screens/DeleteAccountPage';
import { captureVendorInvite, pendingInviteRecord } from './lib/vendorInviteLink';
import { landingShellDecision, readPartnerTokenStashed } from './lib/landingShell';

const FullApp = lazy(() => import('./App'));
const WeddingPreview = import.meta.env.DEV
  ? lazy(() => import('./screens/WeddingPreview').then((m) => ({ default: m.WeddingPreview })))
  : null;
const VendorSignupCard = lazy(() =>
  import('./components/VendorSignupCard').then((m) => ({ default: m.VendorSignupCard })),
);

function Connecting() {
  return (
    <div className="min-h-screen flex items-center justify-center text-slate-500">
      系統連接中...
    </div>
  );
}

const VENDOR_INVITE_MEMORY = '__stdVendorInvite';

function readLocation() {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', hash: '' };
  }
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  };
}

// Read a vendor invite once, stash it, and strip the token from the
// URL. A module/window copy survives React StrictMode's remount,
// which would otherwise see the already-stripped URL and drop the card.
function consumeInitialEntry() {
  const loc = readLocation();
  const decision = landingShellDecision({
    ...loc,
    partnerTokenStashed: readPartnerTokenStashed(),
  });
  if (decision.kind === 'app' || decision.kind === 'legal') {
    return { loc, invite: null, signingUpAs: null };
  }
  try {
    const captured = captureVendorInvite({
      search: loc.search,
      hash: loc.hash,
    });
    if (captured.invite?.slug) {
      sessionStorage.setItem(
        'pendingVendorInvite',
        JSON.stringify(pendingInviteRecord(captured.invite)),
      );
      window[VENDOR_INVITE_MEMORY] = captured.invite;
      const nextUrl = `${window.location.pathname}${captured.nextSearch}${captured.nextHash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextUrl !== currentUrl) window.history.replaceState({}, '', nextUrl);
    }
  } catch {
    // Soft path: login still renders if storage is blocked.
  }
  const remembered = window[VENDOR_INVITE_MEMORY];
  const invite = remembered?.slug ? remembered : null;
  const nextLoc = readLocation();
  const nextDecision = landingShellDecision({
    ...nextLoc,
    partnerTokenStashed: readPartnerTokenStashed(),
  });
  const signingUpAs = (invite || nextDecision.kind === 'vendor') ? 'vendor' : null;
  return { loc: nextLoc, invite, signingUpAs };
}

export function Boot() {
  const {
    user,
    authChecked,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendPasswordReset,
    continueAsGuest,
    emailLinkPending,
    completeEmailLinkSignIn,
  } = useAuth();
  const [start] = useState(consumeInitialEntry);
  const [loc, setLoc] = useState(() => start.loc);
  const [signingUpAs, setSigningUpAs] = useState(() => start.signingUpAs);
  const [vendorInvite, setVendorInvite] = useState(() => start.invite);

  useEffect(() => {
    const sync = () => setLoc(readLocation());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const decision = landingShellDecision({
    ...loc,
    partnerTokenStashed: readPartnerTokenStashed(),
    signingUpAs,
  });

  if (WeddingPreview && new URLSearchParams(loc.search).has('wedding-preview')) {
    return (
      <Suspense fallback={<Connecting />}>
        <WeddingPreview />
      </Suspense>
    );
  }

  if (decision.kind === 'delete-account') {
    return <DeleteAccountPage />;
  }

  if (decision.kind === 'legal') {
    return <LegalNotice page={decision.page} />;
  }

  if (decision.kind === 'app' || (authChecked && user)) {
    return (
      <Suspense fallback={<Connecting />}>
        <FullApp />
      </Suspense>
    );
  }

  if (!authChecked) return <Connecting />;

  if (decision.kind === 'vendor') {
    return (
      <Suspense fallback={<Connecting />}>
        <VendorSignupCard
          inviteSlug={vendorInvite?.slug || decision.inviteSlug || ''}
          onGoogleLogin={loginWithGoogle}
          onEmailRegister={registerWithEmail}
          onBack={() => {
            try {
              sessionStorage.removeItem('postLoginIntent');
              sessionStorage.removeItem('pendingVendorInvite');
              delete window[VENDOR_INVITE_MEMORY];
            } catch {
              /* ignore */
            }
            setVendorInvite(null);
            setSigningUpAs(null);
            const next = window.location.pathname + window.location.search;
            window.history.pushState(null, '', next);
            setLoc(readLocation());
          }}
        />
      </Suspense>
    );
  }

  return (
    <LoginScreen
      onGoogleLogin={loginWithGoogle}
      onEmailLogin={loginWithEmail}
      onEmailRegister={registerWithEmail}
      onPasswordReset={sendPasswordReset}
      onContinueAsGuest={continueAsGuest}
      onVendorSignup={() => setSigningUpAs('vendor')}
      defaultMode={decision.signup ? 'signup' : undefined}
      emailLinkPending={emailLinkPending}
      onCompleteEmailLink={completeEmailLinkSignIn}
    />
  );
}
