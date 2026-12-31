import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { SyncGameState } from "../types/SyncState";

/**
 * Owner-side record of one multi-human rematch proposal. It lives in the
 * authority's memory and is bound to a single published lobby revision: any
 * version change, seat/connection change or owner change makes
 * `MasterStateManager` drop it, so a confirmation can never carry over. The
 * only revision change it survives is the owner's own re-bind
 * (`rebound`) after publishing the confirmation set for display
 * (`SyncGameState.rematchConfirmed`).
 */
export class RematchProposal {
  private readonly confirmed: string[] = [];

  constructor(
    readonly id: UdonInt,
    readonly ownerId: string,
    readonly version: UdonInt,
    readonly lastActionSeq: UdonInt,
    /** Seated human ids at proposal time, in seat order. */
    readonly participants: string[],
    readonly shuffleSeats: boolean,
    readonly assignmentSeed: UdonInt,
    readonly wallSeed: UdonInt,
  ) {}

  static seatedHumans(lobby: SyncGameState): string[] {
    const result: string[] = [];
    for (const slot of lobby.slots)
      if (slot.pid !== null && slot.pid !== "") result.push(slot.pid);
    return result;
  }

  isParticipant(playerId: string): boolean {
    return this.participants.includes(playerId);
  }

  confirm(playerId: string): void {
    if (this.isParticipant(playerId) && !this.confirmed.includes(playerId))
      this.confirmed.push(playerId);
  }

  /** A copy that also holds `playerId`'s confirmation; this record is left untouched. */
  withConfirmation(playerId: string): RematchProposal {
    const next = this.rebound(this.version, this.lastActionSeq);
    next.confirm(playerId);
    return next;
  }

  /** The same proposal and confirmations bound to another published revision. */
  rebound(version: UdonInt, lastActionSeq: UdonInt): RematchProposal {
    const next = new RematchProposal(
      this.id,
      this.ownerId,
      version,
      lastActionSeq,
      this.participants,
      this.shuffleSeats,
      this.assignmentSeed,
      this.wallSeed,
    );
    for (const pid of this.confirmed) next.confirm(pid);
    return next;
  }

  /** Seat bitmask (bit i = slot i) of the confirmed participants in `lobby`. */
  confirmedMask(lobby: SyncGameState): UdonInt {
    let mask = 0;
    for (let i = 0; i < lobby.slots.length; i++) {
      const pid = lobby.slots[i]?.pid ?? null;
      if (pid !== null && this.confirmed.includes(pid)) mask |= 1 << i;
    }
    return UdonTypeConverters.toUdonInt(mask);
  }

  isConfirmed(playerId: string): boolean {
    return this.confirmed.includes(playerId);
  }

  pending(): string[] {
    return this.participants.filter((pid) => !this.confirmed.includes(pid));
  }

  complete(): boolean {
    return this.pending().length === 0;
  }

  /** Same published revision and the same seated, connected humans. */
  matches(lobby: SyncGameState): boolean {
    if (
      lobby.version !== this.version ||
      lobby.lastActionSeq !== this.lastActionSeq
    )
      return false;
    const now = RematchProposal.seatedHumans(lobby);
    if (now.length !== this.participants.length) return false;
    for (let i = 0; i < now.length; i++)
      if (now[i] !== this.participants[i]) return false;
    for (const slot of lobby.slots)
      if (slot.pid !== null && !slot.conn) return false;
    return true;
  }
}
