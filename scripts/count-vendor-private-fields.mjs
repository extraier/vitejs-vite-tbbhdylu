#!/usr/bin/env node
/**
 * Read-only count of private fields on top-level /vendors docs.
 *
 * Does not write. Production requires both flags:
 *
 *   node scripts/count-vendor-private-fields.mjs \
 *     --project savetheday-2377a --read-only
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PRODUCTION_PROJECT_ID = 'savetheday-2377a';
export const PRIVATE_VENDOR_FIELDS = ['email', 'phone', 'plan', 'adminNotes', 'referralCode'];

export function parseCountArgs(argv) {
  const parsed = { project: null, readOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--read-only') parsed.readOnly = true;
    else if (argv[i] === '--project') {
      parsed.project = argv[i + 1] || '';
      i += 1;
    }
  }
  return parsed;
}

/** @returns {string | null} */
export function countRefusalReason(args) {
  if (!args.readOnly) {
    return 'Refusing to count: pass --read-only. This script never writes.';
  }
  if (args.project !== PRODUCTION_PROJECT_ID) {
    return 'Refusing to count: pass --project savetheday-2377a.';
  }
  return null;
}

export function privateVendorFields(data) {
  const present = [];
  if (!data || typeof data !== 'object') return present;
  for (const key of PRIVATE_VENDOR_FIELDS) {
    const value = data[key];
    if (value == null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    present.push(key);
  }
  return present;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const args = parseCountArgs(process.argv.slice(2));
  const refusal = countRefusalReason(args);
  if (refusal) {
    console.error(refusal);
    process.exit(2);
  }
  const { initializeApp, applicationDefault, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId: args.project });
  }
  const db = getFirestore();
  const snap = await db.collection('vendors').get();
  const counts = {
    docs: 0,
    anyPrivate: 0,
    email: 0,
    phone: 0,
    plan: 0,
    adminNotes: 0,
    referralCode: 0,
  };
  for (const doc of snap.docs) {
    counts.docs += 1;
    const present = privateVendorFields(doc.data() || {});
    if (present.length) counts.anyPrivate += 1;
    for (const key of present) counts[key] += 1;
  }
  console.log(JSON.stringify({ projectId: args.project, ...counts }));
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
