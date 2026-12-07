// Firebase app singleton. Auth, Firestore, Storage, and Functions
// each live in their own module so the public landing page can
// load Auth without downloading the rest of the SDK.
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyA-HGRqFqNRp3t4xKjXgnjSZoqUoWZmEXs',
  authDomain: 'savetheday-2377a.firebaseapp.com',
  projectId: 'savetheday-2377a',
  storageBucket: 'savetheday-2377a.firebasestorage.app',
  messagingSenderId: '1076306848030',
  appId: '1:1076306848030:web:067794edd31cb2cdb3410f',
  measurementId: 'G-LH4S4CEBK1',
};

function resolveFirebaseConfig() {
  try {
    const injected = (globalThis as { __firebase_config?: string }).__firebase_config;
    if (injected) {
      const parsed = JSON.parse(injected);
      if (parsed && Object.keys(parsed).length > 0) return parsed;
    }
  } catch (err) {
    console.warn('Using default firebase config due to Canvas environment override.', err);
  }
  return DEFAULT_FIREBASE_CONFIG;
}

function resolveAppId(): string {
  const injected = (globalThis as { __app_id?: string }).__app_id;
  return injected || 'savetheday-production';
}

const app: FirebaseApp = getApps().length === 0 ? initializeApp(resolveFirebaseConfig()) : getApp();
export { app };

export const appId: string = resolveAppId();
