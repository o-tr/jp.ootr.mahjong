import type { SyncGameState } from "../types/SyncState";

/** Both timestamps must come from the authority's clock. Zero timeout is unlimited. */
export class ActionDeadline {
  static remainingMs(startMs: number, budgetMs: number, nowMs: number): number {
    // A nonfinite sample cannot establish or consume a finite deadline.
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(budgetMs) ||
      !Number.isFinite(nowMs)
    )
      return -1;
    return Math.max(0, budgetMs - Math.max(0, nowMs - startMs));
  }

  static serverStamp(sample: number): number {
    if (
      !Number.isInteger(sample) ||
      sample < -2147483648 ||
      sample > 2147483647
    )
      return -1;
    return sample < 0 ? sample + 4294967296 : sample;
  }

  static budgetMs(state: SyncGameState): number {
    const clock = state.clock;
    if (clock !== null && state.pending !== null)
      return clock.callSeconds * 1000;
    if (state.timeout <= 0n) return 0;
    return (
      Number(state.timeout) * 1000 +
      (clock?.reserveMs[Number(state.current)] ?? 0)
    );
  }

  /** Only a turn that enters reserve needs a new balance vector. */
  static settleTurn(
    reserveMs: readonly number[],
    seat: number,
    remainingMs: number,
  ): readonly number[] {
    if (remainingMs < 0 || remainingMs >= (reserveMs[seat] ?? 0))
      return reserveMs;
    const next: number[] = [];
    for (const balance of reserveMs)
      next.push(next.length === seat ? remainingMs : balance);
    return next;
  }

  static latch(previous: number, sample: number): number {
    if (previous === 0) return 0;
    if (sample < 0 || previous < 0) return sample;
    return Math.min(previous, sample);
  }

  /** Negative means the deadline has no usable finite clock (including unlimited). */
  static remainingForStateMs(state: SyncGameState, nowMs: number): number {
    const budget = ActionDeadline.budgetMs(state);
    if (budget === 0) return -1;
    const start = Number(state.turnStartTime);
    if (state.clock === null)
      return ActionDeadline.remainingMs(start, budget, nowMs);
    const stamp = ActionDeadline.serverStamp(nowMs);
    if (stamp < 0) return -1;
    // All supported budgets are shorter than half a server clock cycle.
    // A future origin cannot attest to a playable window.
    const elapsed = (stamp - start) | 0;
    if (elapsed < 0) return -1;
    return ActionDeadline.remainingMs(0, budget, elapsed);
  }
}
