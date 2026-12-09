#!/usr/bin/env node
/**
 * Read-only production check that findSeat returns at most five matches.
 * Prints counts only. Does not print tokens, names, or table labels.
 *
 *   node scripts/smoke-find-seat-readonly.mjs --project savetheday-2377a --read-only
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_ID = 'savetheday-production';

export function parseSmokeArgs(argv) {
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

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const args = parseSmokeArgs(process.argv.slice(2));
  if (!args.readOnly || args.project !== 'savetheday-2377a') {
    console.error('Refusing: pass --project savetheday-2377a --read-only.');
    process.exit(2);
  }
  const { initializeApp, applicationDefault, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId: args.project });
  }
  const db = getFirestore();
  const publishers = await db.collection(`artifacts/${APP_ID}/seatingPublishers`).limit(20).get();
  const now = Date.now();
  let chosen = null;
  for (const doc of publishers.docs) {
    const data = doc.data() || {};
    const expiresAt = Number(data.expiresAt || 0);
    if (expiresAt > now && data.ownerUid && data.eventId) {
      chosen = { token: doc.id, ownerUid: data.ownerUid, eventId: data.eventId, expiresAt };
      break;
    }
  }
  if (!chosen) {
    console.log(JSON.stringify({
      projectId: args.project,
      publishedTokensSeen: publishers.size,
      liveToken: false,
    }));
    return;
  }
  const guests = await db.collection(`artifacts/${APP_ID}/users/${chosen.ownerUid}/events/${chosen.eventId}/guests`).limit(5).get();
  const name = guests.docs.map((doc) => String(doc.get('name') || '').trim()).find((value) => value.length >= 2);
  if (!name) {
    console.log(JSON.stringify({ liveToken: true, guestNameFound: false }));
    return;
  }
  const query = name.slice(0, 2);
  const res = await fetch('https://us-central1-savetheday-2377a.cloudfunctions.net/findSeat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: { token: chosen.token, query } }),
  });
  const body = await res.json().catch(() => ({}));
  const matches = Array.isArray(body?.result?.matches) ? body.result.matches : [];
  console.log(JSON.stringify({
    projectId: args.project,
    liveToken: true,
    httpStatus: res.status,
    matchCount: matches.length,
    atMostFive: matches.length <= 5,
    functionError: body?.error?.status || null,
  }));
  if (!res.ok || matches.length > 5) process.exit(1);
}

if (isDirectRun()) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'find-seat smoke failed');
    process.exit(1);
  });
}
