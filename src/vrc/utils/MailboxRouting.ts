/**
 * MailboxRouting
 *
 * Which seat mailbox carries a client's event. Pure: it reads
 * the cached state and the local player id and calls nothing in `Networking`.
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { NetworkEvent } from "@/network/types/NetworkEvent";
import type { SyncGameState } from "@/network/types/SyncState";

export class MailboxRouting {
  /** Returned for an event that must not be sent. */
  static dropped(): UdonInt {
    return UdonTypeConverters.toUdonInt(-1);
  }

  /** The seat of `playerId` in the state, or -1 for a player who has none. */
  static seatOf(state: SyncGameState, playerId: string): UdonInt {
    if (playerId === "") return MailboxRouting.dropped();
    for (let i = 0; i < state.slots.length; i += 1) {
      if (state.slots[i]?.pid === playerId) {
        return UdonTypeConverters.toUdonInt(i);
      }
    }
    return MailboxRouting.dropped();
  }

  /** The lowest seat held by a CPU, or -1 when there is none. */
  static lowestCpuSeat(state: SyncGameState): UdonInt {
    for (let i = 0; i < state.slots.length; i += 1) {
      if (state.slots[i]?.pid === null) return UdonTypeConverters.toUdonInt(i);
    }
    return MailboxRouting.dropped();
  }

  /**
   * The mailbox seat for `event`: the sender's own seat, or for `joinRequest` the requested seat
   * (the lowest CPU seat when none was named). -1 means the event is dropped on the sender.
   */
  static seatFor(
    state: SyncGameState | null,
    localPlayerId: string,
    event: NetworkEvent,
  ): UdonInt {
    if (state === null) return MailboxRouting.dropped();
    if (event.type === "joinRequest") {
      const requested = event.slotIndex;
      if (requested === undefined) return MailboxRouting.lowestCpuSeat(state);
      if (requested < 0n || requested >= BigInt(state.slots.length)) {
        return MailboxRouting.dropped();
      }
      return requested;
    }
    return MailboxRouting.seatOf(state, localPlayerId);
  }

  /** `event` with the seat of a joinRequest filled in, so the wire event always names it. */
  static withSeat(event: NetworkEvent, seat: UdonInt): NetworkEvent {
    if (event.type !== "joinRequest") return event;
    return {
      type: event.type,
      asPlayer: event.asPlayer,
      slotIndex: seat,
    };
  }
}
