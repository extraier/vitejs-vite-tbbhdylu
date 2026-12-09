#!/usr/bin/env node
/**
 * Rewrite guestDirectory docs to the reception projection.
 *
 * onGuestGiftFieldsWritten only updates a directory doc when the
 * matching guest doc is written. Directories created before phone,
 * email, and notes were stripped keep those fields until this
 * script rewrites them from the guest doc.
 *
 * Emulator by default. Refuses unless FIRESTORE_EMULATOR_HOST is a
 * loopback address, and refuses project id savetheday-2377a.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   node scripts/backfill-guest-directory.mjs
 *
 * Production (rewrites guestDirectory docs only) requires both flags:
 *
 *   node scripts/backfill-guest-directory.mjs \
 *     --project savetheday-2377a --confirm --dry-run
 *   node scripts/backfill-guest-directory.mjs \
 *     --project savetheday-2377a --confirm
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

export function parseBackfillArgs(argv) {
  const parsed = { project: null, confirm: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--confirm') parsed.confirm = true;
    else if (arg === '--dry-run') parsed.dryRun = true;
    else if (arg === '--project') {
      parsed.project = argv[i + 1] || '';
      i += 1;
    }
  }
  return parsed;
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ project?: string | null, confirm?: boolean }} [args]
 * @returns {string | null}
 */
export function backfillRefusalReason(env = process.env, args = {}) {
  const projectId = String(args.project || env.WEDDING_BACKFILL_PROJECT || DEFAULT_PROJECT_ID).trim();
  if (projectId === PRODUCTION_PROJECT_ID) {
    if (args.project !== PRODUCTION_PROJECT_ID || !args.confirm) {
      return 'Refusing to backfill: production requires --project savetheday-2377a --confirm.';
    }
    if (env.FIRESTORE_EMULATOR_HOST && String(env.FIRESTORE_EMULATOR_HOST).trim()) {
      return 'Refusing to backfill: unset FIRESTORE_EMULATOR_HOST before a production run.';
    }
    return null;
  }
  const raw = env.FIRESTORE_EMULATOR_HOST;
  if (!raw || !String(raw).trim()) {
    return 'Refusing to backfill: FIRESTORE_EMULATOR_HOST is not set. This script only writes to the Firebase emulator.';
  }
  const host = emulatorHostname(raw);
  if (!isLoopback(host)) {
    return `Refusing to backfill: FIRESTORE_EMULATOR_HOST=${raw} is not a loopback emulator host.`;
  }
  if (!projectId) {
    return 'Refusing to backfill: project id is empty.';
  }
  return null;
}

const PRIVATE_DIRECTORY_FIELDS = ['phone', 'email', 'notes', 'allergies'];

export function directoryPrivateFields(data) {
  const present = [];
  if (!data || typeof data !== 'object') return present;
  for (const key of PRIVATE_DIRECTORY_FIELDS) {
    const value = data[key];
    if (value == null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    present.push(key);
  }
  return present;
}

export function eventIdFromGuestPath(docPath) {
  const parts = String(docPath).split('/');
  if (!isEventGuestPath(docPath)) return null;
  return parts[5];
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

function isDirectoryPath(docPath) {
  const parts = String(docPath).split('/');
  return parts.length === 8
    && parts[0] === 'artifacts'
    && parts[2] === 'users'
    && parts[4] === 'events'
    && parts[6] === 'guestDirectory';
}

async function main() {
  const args = parseBackfillArgs(process.argv.slice(2));
  const refusal = backfillRefusalReason(process.env, args);
  if (refusal) {
    console.error(refusal);
    process.exit(2);
  }
  const projectId = String(args.project || process.env.WEDDING_BACKFILL_PROJECT || DEFAULT_PROJECT_ID).trim();
  const production = projectId === PRODUCTION_PROJECT_ID;

  if (!production) {
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    delete process.env.FIREBASE_TOKEN;
  }

  const { initializeApp, applicationDefault, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  if (getApps().length === 0) {
    initializeApp(production
      ? { credential: applicationDefault(), projectId }
      : { projectId });
  }
  const db = getFirestore();
  const guests = await db.collectionGroup('guests').get();
  const directories = await db.collectionGroup('guestDirectory').get();

  const events = new Set();
  let rewriteDocs = 0;
  const privateCounts = { phone: 0, email: 0, notes: 0, allergies: 0, anyOfPhoneEmailNotes: 0 };
  for (const directory of directories.docs) {
    if (!isDirectoryPath(directory.ref.path)) continue;
    const parts = directory.ref.path.split('/');
    events.add(parts[5]);
    const present = directoryPrivateFields(directory.data() || {});
    for (const key of present) privateCounts[key] += 1;
    if (present.some((key) => key === 'phone' || key === 'email' || key === 'notes')) {
      privateCounts.anyOfPhoneEmailNotes += 1;
    }
  }

  const writes = [];
  for (const guest of guests.docs) {
    if (!isEventGuestPath(guest.ref.path)) continue;
    const directoryPath = directoryPathForGuest(guest.ref.path);
    if (!isDirectoryPath(directoryPath)) {
      throw new Error(`Refusing to write a path that is not guestDirectory: ${directoryPath}`);
    }
    events.add(eventIdFromGuestPath(guest.ref.path));
    writes.push({
      path: directoryPath,
      data: receptionDirectoryProjection(guest.data() || {}),
    });
    rewriteDocs += 1;
  }

  console.log(JSON.stringify({
    projectId,
    dryRun: args.dryRun,
    production,
    events: events.size,
    directoryDocs: directories.docs.filter((doc) => isDirectoryPath(doc.ref.path)).length,
    rewriteDocs,
    privateCounts,
  }));

  if (args.dryRun) {
    console.log('Dry run: no documents written.');
    return;
  }

  let batch = db.batch();
  let ops = 0;
  const flush = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = db.batch();
    ops = 0;
  };
  for (const write of writes) {
    batch.set(db.doc(write.path), write.data);
    ops += 1;
    if (ops >= 400) await flush();
  }
  await flush();
  console.log(`Rewrote ${rewriteDocs} guestDirectory docs on project ${projectId}.`);

  const sample = writes.slice(0, 3);
  const spot = [];
  for (const write of sample) {
    const snap = await db.doc(write.path).get();
    spot.push({
      path: write.path,
      exists: snap.exists,
      privateFields: directoryPrivateFields(snap.data() || {}),
    });
  }
  console.log(JSON.stringify({ spotCheck: spot }));
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
