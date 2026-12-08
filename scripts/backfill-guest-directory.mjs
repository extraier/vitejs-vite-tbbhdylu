#!/usr/bin/env node
/**
 * Rewrite guestDirectory docs to the reception projection.
 *
 * onGuestGiftFieldsWritten only updates a directory doc when the
 * matching guest doc is written. Directories created before phone,
 * email, and notes were stripped keep those fields until this
 * script rewrites them from the guest doc.
 *
 * Emulator only. Refuses unless FIRESTORE_EMULATOR_HOST is a
 * loopback address, and refuses project id savetheday-2377a.
 * Do not point this at production.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   node scripts/backfill-guest-directory.mjs
 *
 * Optional: WEDDING_BACKFILL_PROJECT (default demo-savetheday-wedding).
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { receptionDirectoryProjection } from './receptionDirectory.mjs';

export const DEFAULT_PROJECT_ID = 'demo-savetheday-wedding';
export const PRODUCTION_PROJECT_ID = 'savetheday-2377a';

function emulatorHostname(value) {
  const trimmed = String(value).trim().replace(/^https?:\/\//, '');
  const hostPort = trimmed.split('/')[0];
  if (hostPort.startsWith('[')) {
    const end = hostPort.indexOf(']');
    return end > 1 ? hostPort.slice(1, end) : hostPort;
  }
  return hostPort.split(':')[0];
}

function isLoopback(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/** @returns {string | null} */
export function backfillRefusalReason(env = process.env) {
  const raw = env.FIRESTORE_EMULATOR_HOST;
  if (!raw || !String(raw).trim()) {
    return 'Refusing to backfill: FIRESTORE_EMULATOR_HOST is not set. This script only writes to the Firebase emulator.';
  }
  const host = emulatorHostname(raw);
  if (!isLoopback(host)) {
    return `Refusing to backfill: FIRESTORE_EMULATOR_HOST=${raw} is not a loopback emulator host.`;
  }
  const projectId = String(env.WEDDING_BACKFILL_PROJECT || DEFAULT_PROJECT_ID).trim();
  if (!projectId || projectId === PRODUCTION_PROJECT_ID) {
    return 'Refusing to backfill: project id is the production project savetheday-2377a.';
  }
  return null;
}

export function isEventGuestPath(docPath) {
  const parts = String(docPath).split('/');
  return parts.length === 8
    && parts[0] === 'artifacts'
    && parts[2] === 'users'
    && parts[4] === 'events'
    && parts[6] === 'guests';
}

export function directoryPathForGuest(docPath) {
  return String(docPath).replace(/\/guests\/([^/]+)$/, '/guestDirectory/$1');
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const refusal = backfillRefusalReason();
  if (refusal) {
    console.error(refusal);
    process.exit(2);
  }
  const projectId = String(process.env.WEDDING_BACKFILL_PROJECT || DEFAULT_PROJECT_ID).trim();

  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.FIREBASE_TOKEN;

  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  if (getApps().length === 0) {
    initializeApp({ projectId });
  }
  const db = getFirestore();
  const guests = await db.collectionGroup('guests').get();

  let batch = db.batch();
  let ops = 0;
  let rewritten = 0;
  const flush = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = db.batch();
    ops = 0;
  };

  for (const guest of guests.docs) {
    if (!isEventGuestPath(guest.ref.path)) continue;
    const directory = db.doc(directoryPathForGuest(guest.ref.path));
    batch.set(directory, receptionDirectoryProjection(guest.data() || {}));
    ops += 1;
    rewritten += 1;
    if (ops >= 400) await flush();
  }
  await flush();
  console.log(`Rewrote ${rewritten} guestDirectory docs on emulator project ${projectId}.`);
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
