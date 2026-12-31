/** Current table score storage uses signed 32-bit amounts. */
export const MIN_SCORE = -2147483648;
export const MAX_SCORE = 2147483647;

export function isScoreInRange(amount: number): boolean {
  return Number.isInteger(amount) && amount >= MIN_SCORE && amount <= MAX_SCORE;
}

/** Preserve the existing arithmetic policy for amounts that saturate before storage. */
export function clampScore(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const integer = Math.trunc(amount);
  if (integer === 0) return 0;
  return Math.min(MAX_SCORE, Math.max(MIN_SCORE, integer));
}
