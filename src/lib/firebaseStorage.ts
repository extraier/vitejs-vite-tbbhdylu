import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { app } from './firebaseApp';
import { firebaseEmulatorEnabled } from './firebaseEmulator';

export const storage: FirebaseStorage = getStorage(app);

const emuGuard = globalThis as { __stdStorageEmulator?: boolean };
if (firebaseEmulatorEnabled() && !emuGuard.__stdStorageEmulator) {
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  emuGuard.__stdStorageEmulator = true;
}
