import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  backfillRefusalReason,
  directoryPathForGuest,
  isEventGuestPath,
} from './backfill-guest-directory.mjs';
import { receptionDirectoryProjection } from './receptionDirectory.mjs';

describe('guest directory backfill stays on the emulator', () => {
  it('rejects a missing emulator host', () => {
    expect(backfillRefusalReason({})).toMatch(/FIRESTORE_EMULATOR_HOST/);
  });

  it('rejects a remote host and the production project id', () => {
    expect(backfillRefusalReason({
      FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443',
    })).toMatch(/not a loopback/);
    expect(backfillRefusalReason({
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      WEDDING_BACKFILL_PROJECT: 'savetheday-2377a',
    })).toMatch(/savetheday-2377a/);
  });

  it('accepts the loopback emulator', () => {
    expect(backfillRefusalReason({
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    })).toBeNull();
  });

  it('rewrites an event guest path and drops phone, email, and notes', () => {
    const guestPath = 'artifacts/savetheday-production/users/owner/events/evt/guests/g-1';
    expect(isEventGuestPath(guestPath)).toBe(true);
    expect(isEventGuestPath('artifacts/savetheday-production/users/owner/helpers/h-1')).toBe(false);
    expect(directoryPathForGuest(guestPath)).toBe(
      'artifacts/savetheday-production/users/owner/events/evt/guestDirectory/g-1',
    );
    expect(receptionDirectoryProjection({
      name: '陳小明',
      tableNumber: '主家1',
      hasAttended: true,
      phone: '+85290000001',
      email: 'a@b.c',
      notes: 'private',
      allergies: '海鮮',
    })).toEqual({
      name: '陳小明',
      tableNumber: '主家1',
      hasAttended: true,
    });
    expect(receptionDirectoryProjection({ allergies: '海鮮', name: '陳小明' })).not.toHaveProperty('allergies');
  });

  it('the process exits 2 when the emulator host is unset', () => {
    const env = { ...process.env };
    delete env.FIRESTORE_EMULATOR_HOST;
    delete env.GOOGLE_APPLICATION_CREDENTIALS;
    delete env.FIREBASE_TOKEN;
    const result = spawnSync(process.execPath, [path.resolve('scripts/backfill-guest-directory.mjs')], {
      env,
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Refusing to backfill/);
  });
});
