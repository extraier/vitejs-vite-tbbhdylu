import { createHash, randomInt } from 'node:crypto';

export const CLAIM_CODE_TTL_MS = 15 * 60 * 1000;
export const CLAIM_REQUEST_LIMIT = 5;
export const CLAIM_REQUEST_WINDOW_MS = 60 * 60 * 1000;

export const CLAIM_PUBLIC_REPLY = '如果呢個電郵有邀請，我哋已經寄出確認碼。';
export const CLAIM_PUBLIC_FAILURE = '確認碼唔正確或已過期。';

export function normalizeClaimEmail(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

export function claimEmailLooksValid(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function newClaimCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashClaimCode(code: string): string {
  return createHash('sha256').update(String(code)).digest('hex');
}

export function claimRequestAllowed(timestamps: number[], now: number): boolean {
  const recent = timestamps.filter((ts) => now - ts < CLAIM_REQUEST_WINDOW_MS);
  return recent.length < CLAIM_REQUEST_LIMIT;
}

export interface ClaimProof {
  uid: string;
  email: string;
  codeHash: string;
  expiresAt: number;
}

export function claimConfirmReason(
  proof: ClaimProof | null,
  input: { uid: string; email: string; code: string; now: number },
): 'ok' | 'wrong' | 'expired' | 'invalid' {
  if (!proof) return 'invalid';
  if (proof.uid !== input.uid) return 'invalid';
  if (proof.email !== normalizeClaimEmail(input.email)) return 'invalid';
  if (proof.expiresAt <= input.now) return 'expired';
  if (proof.codeHash !== hashClaimCode(input.code)) return 'wrong';
  return 'ok';
}

export function publicClaimFailure(reason: 'wrong' | 'expired' | 'invalid'): string {
  void reason;
  return CLAIM_PUBLIC_FAILURE;
}
