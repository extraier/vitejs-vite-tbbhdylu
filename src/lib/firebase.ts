// Barrel for callers that already import from `lib/firebase`.
// The landing entry must not import this file: it statically
// re-exports Firestore, Storage, and Functions. Landing code
// imports `lib/firebaseAuth` instead, and pulls Functions only
// from a dynamic import when a signed-in action needs it.
export { app, appId } from './firebaseApp';
export { auth } from './firebaseAuth';
export { db } from './firebaseDb';
export { storage } from './firebaseStorage';
export { functions } from './firebaseFunctions';

if (import.meta.env.DEV) {
  void import('./firebaseDevtools');
}
