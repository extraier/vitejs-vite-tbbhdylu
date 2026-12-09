import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { app } from './firebaseApp';
import { firebaseEmulatorEnabled } from './firebaseEmulator';

export const db: Firestore = getFirestore(app);

const emuGuard = globalThis as { __stdFirestoreEmulator?: boolean };
if (firebaseEmulatorEnabled() && !emuGuard.__stdFirestoreEmulator) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  emuGuard.__stdFirestoreEmulator = true;
}
