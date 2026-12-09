// Deep links into the Android app.
//
// The Android shell opens https://savetheday.io links inside the app
// (see AndroidManifest.xml), but the WebView always boots on the app
// root, so the incoming path and query were lost and guests landed on
// the sign-in gate. On the web those URLs are public (find-seat,
// guest portal, helper/partner invites), so the shell must replay the
// same route inside the WebView instead of forcing a login.
//
// Cold start: App.getLaunchUrl() returns the URL the app was opened
// with. Warm start: the 'appUrlOpen' event fires with the new URL.

import { App as CapApp } from '@capacitor/app';
import { isAndroidApp } from './nativeShell';

const APP_HOSTS = new Set(['savetheday.io', 'www.savetheday.io']);

let started = false;
const LAUNCH_KEY = 'std:launchUrlReplayed';

/** Map an incoming https://savetheday.io URL onto an in-app route. */
export function toWebRoute(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl);
    if (!APP_HOSTS.has(url.hostname)) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function navigateTo(rawUrl) {
  const target = toWebRoute(rawUrl);
  if (!target) return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (target === current) return;
  window.location.replace(target);
}

export function startNativeDeepLinks() {
  if (started || typeof window === 'undefined' || !isAndroidApp()) return;
  started = true;
  try {
    CapApp.addListener('appUrlOpen', (event) => navigateTo(event?.url));
  } catch {
    /* plugin unavailable: nothing to replay */
  }
  try {
    // getLaunchUrl() keeps returning the cold-start URL for the whole
    // process, and every window.location.replace() reloads this module.
    // Replay it once per process, or a later warm link (for example
    // /delete-account) bounces back to the cold-start route.
    CapApp.getLaunchUrl()
      .then((res) => {
        const url = res?.url;
        if (!url) return;
        let seen = null;
        try { seen = window.sessionStorage.getItem(LAUNCH_KEY); } catch { /* storage blocked */ }
        if (seen === url) return;
        try { window.sessionStorage.setItem(LAUNCH_KEY, url); } catch { /* storage blocked */ }
        navigateTo(url);
      })
      .catch(() => {});
  } catch {
    /* ignore */
  }
}
