import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { SyncGameState, SyncPending } from "../types/SyncState";

export type ActiveDiscardResponse = {
  pending: SyncPending;
  seat: UdonInt;
  sequence: UdonInt;
};

/** Authority for the current sequential prompt, not for a simultaneous claim set. */
export class DiscardResponseWindow {
  static active(state: SyncGameState): ActiveDiscardResponse | null {
    const pending = state.pending;
    if (state.phase !== "playing" || pending === null) return null;
    if (pending.waitingFor.length !== 1) return null;
    const seat = pending.waitingFor[0];
    if (
      seat === undefined ||
      seat < 0n ||
      seat >= state.playerCount ||
      seat === pending.fromPlayer ||
      pending.responses.includes(seat)
    )
      return null;
    const sequence = UdonTypeConverters.toUdonInt(state.lastActionSeq + 1n);
    // Conversion can saturate. A published prompt must always advance its sequence.
    if (sequence <= state.lastActionSeq) return null;
    return { pending, seat, sequence };
  }
}
