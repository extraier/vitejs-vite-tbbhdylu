import { createHash, randomInt } from 'node:crypto';

export const CLAIM_CODE_TTL_MS = 15 * 60 * 1000;
export const CLAIM_REQUEST_LIMIT = 5;
export const CLAIM_REQUEST_WINDOW_MS = 60 * 60 * 1000;
/** Wrong confirmation codes before the proof is deleted. */
export const CLAIM_MAX_WRONG_ATTEMPTS = 5;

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
  attempts?: number;
}

export function claimConfirmReason(
  proof: ClaimProof | null,
  input: { uid: string; email: string; code: string; now: number },
): 'ok' | 'wrong' | 'expired' | 'invalid' {
  if (!proof) return 'invalid';
  if (proof.uid !== input.uid) return 'invalid';
  if (proof.email !== normalizeClaimEmail(input.email)) return 'invalid';
  if (proof.expiresAt <= input.now) return 'expired';
  if ((proof.attempts || 0) >= CLAIM_MAX_WRONG_ATTEMPTS) return 'invalid';
  if (proof.codeHash !== hashClaimCode(input.code)) return 'wrong';
  return 'ok';
}

export interface ClaimAttemptResult {
  reason: 'ok' | 'wrong' | 'expired' | 'invalid';
  /** Remaining proof. Null when the proof must be deleted. */
  proof: ClaimProof | null;
  attempts: number;
  deleteProof: boolean;
}

/**
 * One confirmation try. A wrong code increments attempts. The fifth
 * wrong try deletes the proof, so a later correct code has nothing
 * left to match.
 */
export function applyClaimAttempt(
  proof: ClaimProof | null,
  input: { uid: string; email: string; code: string; now: number },
): ClaimAttemptResult {
  const reason = claimConfirmReason(proof, input);
  const attempts = proof?.attempts || 0;
  if (reason !== 'wrong') {
    const exhausted = !!proof && attempts >= CLAIM_MAX_WRONG_ATTEMPTS;
    return {
      reason,
      proof: reason === 'ok' || exhausted ? null : proof,
      attempts,
      deleteProof: reason === 'ok' || exhausted,
    };
  }
  const nextAttempts = attempts + 1;
  const deleteProof = nextAttempts >= CLAIM_MAX_WRONG_ATTEMPTS;
  return {
    reason: 'wrong',
    proof: deleteProof || !proof ? null : { ...proof, attempts: nextAttempts },
    attempts: nextAttempts,
    deleteProof,
  };
}

/**
 * An invite already claimed by someone else must not be relinked.
 * signupStatus 'claimed' with no linkedUid is treated as owned,
 * because there is no proof it belongs to this vendor.
 */
export function shouldSkipInviteLink(
  invite: { linkedUid?: unknown; signupStatus?: unknown },
  uid: string,
): boolean {
  const linked = typeof invite.linkedUid === 'string' ? invite.linkedUid.trim() : '';
  if (linked && linked !== uid) return true;
  if (String(invite.signupStatus || '') === 'claimed' && linked !== uid) return true;
  return false;
}

export function publicClaimFailure(reason: 'wrong' | 'expired' | 'invalid'): string {
  void reason;
  return CLAIM_PUBLIC_FAILURE;
}
