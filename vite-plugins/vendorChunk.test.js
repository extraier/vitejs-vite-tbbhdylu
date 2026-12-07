import { describe, expect, it } from 'vitest';
import { vendorChunk } from './vendorChunk.js';

describe('vendorChunk', () => {
  it('keeps Firestore, Functions, and Storage out of the Auth chunk', () => {
    expect(vendorChunk('/app/node_modules/firebase/auth/dist/index.mjs')).toBe('firebase-auth');
    expect(vendorChunk('/app/node_modules/@firebase/auth/dist/esm/index.js')).toBe('firebase-auth');
    expect(vendorChunk('/app/node_modules/firebase/firestore/dist/index.mjs')).toBe('firebase-firestore');
    expect(vendorChunk('/app/node_modules/@firebase/firestore/dist/index.esm.js')).toBe('firebase-firestore');
    expect(vendorChunk('/app/node_modules/firebase/functions/dist/index.mjs')).toBe('firebase-functions');
    expect(vendorChunk('/app/node_modules/@firebase/functions/dist/esm/index.js')).toBe('firebase-functions');
    expect(vendorChunk('/app/node_modules/firebase/storage/dist/index.mjs')).toBe('firebase-storage');
    expect(vendorChunk('/app/node_modules/@firebase/storage/dist/index.js')).toBe('firebase-storage');
    expect(vendorChunk('/app/node_modules/@firebase/app/dist/esm/index.js')).toBeUndefined();
    expect(vendorChunk('/app/node_modules/@firebase/webchannel-wrapper/dist/index.js')).toBeUndefined();
    expect(vendorChunk('/app/node_modules/firebase/app/dist/index.mjs')).toBeUndefined();
  });

  it('leaves application source in the normal graph', () => {
    expect(vendorChunk('/app/src/App.jsx')).toBeUndefined();
  });
});
