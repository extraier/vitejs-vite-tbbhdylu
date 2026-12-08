// Local wedding-day simulation only. Production builds do not set
// VITE_FIREBASE_EMULATOR, so Auth, Firestore, Storage, and Functions
// keep talking to the hosted project. When the flag is on, the app
// uses a demo project id and the emulator ports below — never
// savetheday-2377a.

export const FIREBASE_EMULATOR_PROJECT_ID = 'demo-savetheday-wedding';

export function firebaseEmulatorEnabled(): boolean {
  return import.meta.env.VITE_FIREBASE_EMULATOR === '1';
}
