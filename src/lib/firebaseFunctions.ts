import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';
import { app } from './firebaseApp';
import { firebaseEmulatorEnabled } from './firebaseEmulator';

export const functions: Functions = getFunctions(app, 'us-central1');

const emuGuard = globalThis as { __stdFunctionsEmulator?: boolean };
if (firebaseEmulatorEnabled() && !emuGuard.__stdFunctionsEmulator) {
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  emuGuard.__stdFunctionsEmulator = true;
}
