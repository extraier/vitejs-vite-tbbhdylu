import { describe, expect, it } from 'vitest';
import { storageAlertCopy, storageAlertLevel, storageAlertToSend } from '../src/storageAlert.pure';

const MB = 1024 * 1024;
const L = 200 * MB;

describe('storageAlertLevel', () => {
  it('is 0 below 80% and without a limit', () => {
    expect(storageAlertLevel({ usedBytes: 100 * MB, limitBytes: L })).toBe(0);
    expect(storageAlertLevel({ usedBytes: 999 * MB })).toBe(0);
  });
  it('is 80 from 80% and 100 when used reaches the limit', () => {
    expect(storageAlertLevel({ usedBytes: 160 * MB, limitBytes: L })).toBe(80);
    expect(storageAlertLevel({ usedBytes: L, limitBytes: L })).toBe(100);
  });
  it('is 100 when an upload was refused at this limit, even under 100% used', () => {
    expect(storageAlertLevel({ usedBytes: 190 * MB, limitBytes: L, lastBlockedLimitBytes: L })).toBe(100);
  });
  it('ignores a block recorded under an older, smaller limit', () => {
    expect(storageAlertLevel({ usedBytes: 190 * MB, limitBytes: 700 * MB, lastBlockedLimitBytes: L })).toBe(0);
  });
});

describe('storageAlertToSend', () => {
  it('sends 80 once, then 100 once', () => {
    expect(storageAlertToSend({ usedBytes: 170 * MB, limitBytes: L })).toBe(80);
    expect(storageAlertToSend({ usedBytes: 170 * MB, limitBytes: L, alertedLevel: 80, alertedLimitBytes: L })).toBeNull();
    expect(storageAlertToSend({ usedBytes: 170 * MB, limitBytes: L, lastBlockedLimitBytes: L, alertedLevel: 80, alertedLimitBytes: L })).toBe(100);
    expect(storageAlertToSend({ usedBytes: L, limitBytes: L, alertedLevel: 100, alertedLimitBytes: L })).toBeNull();
  });
  it('jumps straight to 100 when the first alert is a refused upload', () => {
    expect(storageAlertToSend({ usedBytes: 50 * MB, limitBytes: L, lastBlockedLimitBytes: L })).toBe(100);
  });
  it('re-arms after buying more storage (new limit)', () => {
    const big = 700 * MB;
    expect(storageAlertToSend({ usedBytes: 600 * MB, limitBytes: big, alertedLevel: 100, alertedLimitBytes: L })).toBe(80);
  });
});

describe('storageAlertCopy', () => {
  it('names the event and sizes', () => {
    const c = storageAlertCopy(100, 'Amy & Ben', L, L);
    expect(c.text).toContain('Amy & Ben');
    expect(c.text).toContain('200 MB / 200 MB');
    expect(storageAlertCopy(80, 'X', 160 * MB, L).subject).toContain('80%');
  });
});
