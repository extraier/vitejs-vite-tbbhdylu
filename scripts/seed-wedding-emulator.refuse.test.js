import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { emulatorRefusalReason, signLinkToken } from './seed-wedding-emulator.mjs';

describe('seed-wedding-emulator refuses without a loopback emulator', () => {
  it('rejects a missing host', () => {
    expect(emulatorRefusalReason({})).toMatch(/FIRESTORE_EMULATOR_HOST/);
  });

  it('rejects a remote host', () => {
    expect(emulatorRefusalReason({
      FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9199',
    })).toMatch(/not a loopback/);
  });

  it('accepts loopback hosts', () => {
    expect(emulatorRefusalReason({
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099',
      FIREBASE_STORAGE_EMULATOR_HOST: '[::1]:9199',
    })).toBeNull();
  });

  it('the process exits 2 when emulator hosts are unset', () => {
    const env = { ...process.env };
    delete env.FIRESTORE_EMULATOR_HOST;
    delete env.FIREBASE_AUTH_EMULATOR_HOST;
    delete env.FIREBASE_STORAGE_EMULATOR_HOST;
    const result = spawnSync(process.execPath, [path.resolve('scripts/seed-wedding-emulator.mjs')], {
      env,
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Refusing to seed/);
    expect(result.stderr).not.toMatch(/AIza/);
  });

  it('signs guest links the way verifyShareToken expects', () => {
    const token = signLinkToken('owner', 'event', 'G0001', 1700000000000, 'wedding-emulator-link-secret');
    const [payload, sig] = token.split('.');
    expect(Buffer.from(payload, 'base64url').toString('utf8')).toBe('owner|event|G0001|1700000000000');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
  });
});
