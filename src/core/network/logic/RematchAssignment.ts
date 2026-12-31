import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { NetworkRoundResult } from "../../application/orchestrators/NetworkRoundResult";
import { SeededRandomGenerator } from "../../infrastructure/utils/SeededRandomGenerator";
import { UdonIntArrays } from "../../utils/UdonIntArrays";
import {
  type SyncGameState,
  type SyncPlayerSlot,
  SyncRules,
} from "../types/SyncState";

/**
 * Local preview for a single published lobby revision. Not a start request,
 * authority proof, confirmation record or wire format. The owner must still
 * collect confirmations and publish atomically through the normal start path.
 */
export class RematchAssignment {
  private constructor(
    private readonly lobby: SyncGameState,
    readonly assignmentSeed: UdonInt,
    private readonly order: UdonInt[],
    readonly firstDealer: UdonInt,
  ) {}

  static preview(
    lobby: SyncGameState,
    seats: "keep" | "shuffle",
    dealer: "fixed" | "random",
    assignmentSeed: UdonInt,
  ): RematchAssignment | null {
    if (
      lobby.phase !== "lobby" ||
      !SyncRules.isValid(lobby) ||
      lobby.slots.length !== Number(lobby.playerCount) ||
      (seats !== "keep" && seats !== "shuffle") ||
      (dealer !== "fixed" && dealer !== "random") ||
      assignmentSeed < 0n ||
      assignmentSeed > 2147483647n
    )
      return null;

    const indices: UdonInt[] = [];
    const occupants: string[] = [];
    let ownerSeen = false;
    for (const slot of lobby.slots) {
      if (slot === undefined || !slot.conn || slot.pid === "") return null;
      if (slot.master) {
        if (ownerSeen || slot.pid === null) return null;
        ownerSeen = true;
      }
      const pid = slot.pid;
      if (pid !== null) {
        if (occupants.includes(pid)) return null;
        occupants.push(pid);
      }
      indices.push(UdonTypeConverters.toUdonInt(indices.length));
    }
    // An unseated owner is legal; never manufacture a seat or grant authority.
    const random = new SeededRandomGenerator(assignmentSeed);
    // A shuffle of the seats must use the same part of the seeded stream
    // whether or not we use its opening dealer draw.
    const dealerOrder =
      dealer === "random" || seats === "shuffle"
        ? random.shuffle(indices)
        : indices;
    // Seat index, not distance from the dealer, is the stable match tie-break.
    const firstDealer =
      dealer === "random"
        ? UdonIntArrays.at(dealerOrder, 0)
        : UdonTypeConverters.toUdonInt(0);
    const order = seats === "shuffle" ? random.shuffle(indices) : indices;
    return new RematchAssignment(
      new NetworkRoundResult().resetForNewGame(lobby),
      assignmentSeed,
      order,
      firstDealer,
    );
  }

  /** New seat -> original lobby seat; detached from the rotating live dealer. */
  initialSeats(): UdonInt[] {
    return this.order.slice();
  }

  /** Unpublished candidate only. The transport owns version and action counters.
   * A departure/CPU replacement or promotion requires a new preview. */
  prepareLobby(
    current: SyncGameState,
    wallSeed: UdonInt,
  ): SyncGameState | null {
    const source = this.lobby;
    if (
      current.phase !== "lobby" ||
      current.version !== source.version ||
      current.lastActionSeq !== source.lastActionSeq ||
      !SyncRules.sameMatch(source, current) ||
      current.timeout !== source.timeout ||
      current.seed !== source.seed ||
      current.slots.length !== source.slots.length ||
      wallSeed === current.seed ||
      wallSeed === this.assignmentSeed ||
      wallSeed < 0n ||
      wallSeed > 2147483647n
    )
      return null;
    for (let i = 0; i < source.slots.length; i++) {
      const a = source.slots[i];
      const b = current.slots[i];
      if (
        a === undefined ||
        b === undefined ||
        a.pid !== b.pid ||
        a.master !== b.master ||
        a.conn !== b.conn ||
        a.name !== b.name
      )
        return null;
    }
    const next = new NetworkRoundResult().resetForNewGame(current);
    const slots: SyncPlayerSlot[] = [];
    for (const index of this.order) {
      const seat = next.slots[Number(index)];
      if (seat === undefined) return null;
      slots.push(seat);
    }
    next.slots = slots;
    next.dealer = this.firstDealer;
    next.current = this.firstDealer;
    next.seed = wallSeed;
    next.assignmentSeed = this.assignmentSeed;
    next.initialSeats = this.order.slice();
    return next;
  }
}
