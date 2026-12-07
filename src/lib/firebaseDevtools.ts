// Dev-only console helpers. Production builds never import this module.
import { app, appId } from './firebaseApp';
import { auth } from './firebaseAuth';
import { db } from './firebaseDb';
import { storage } from './firebaseStorage';

void Promise.all([
  import('firebase/functions'),
  import('firebase/app'),
  import('firebase/firestore'),
]).then(([{ httpsCallable, getFunctions }, { getApp }, { disableNetwork, enableNetwork, clearIndexedDbPersistence }]) => {
  (globalThis as unknown as { __fb: unknown }).__fb = {
    app,
    getApp,
    auth,
    db,
    storage,
    appId,
    functions: getFunctions(app),
    httpsCallable,
    disableNetwork: () => disableNetwork(db),
    enableNetwork: () => enableNetwork(db),
    clearPersistence: () => clearIndexedDbPersistence(db).then(() => location.reload()),
  };
  // eslint-disable-next-line no-console
  console.info('[firebase] DevTools helpers attached: window.__fb');
});
