import {
  type NetworkKanOption,
  NetworkTurnRules,
} from "../../application/orchestrators/NetworkTurnRules";
import { DiscardResponseArbitration } from "../../domain/services/DiscardResponseArbitration";
import { Tile } from "../../domain/value-objects/Tile";
import { PlayerCount } from "../types/PlayerCount";
import type { SyncGameState } from "../types/SyncState";

/** V1 collections are only possible for an ordinary discard or a proved concealed-kan offer. */
export class RonResponseCollection {
  static hasExtension(state: SyncGameState): boolean {
    return (
      state.lastAction?.type === "triple-ron" ||
      state.pending?.acceptedRonSeats !== undefined
    );
  }

  /** V15 is only a completed three-ron draw or a prefix of its sequential responses. */
  static validExtension(state: SyncGameState): boolean {
    if (state.lastAction?.type === "triple-ron")
      return RonResponseCollection.validTerminal(state);
    const declaration =
      state.pending?.type === "chankan"
        ? new NetworkTurnRules().pendingKan(state)
        : null;
    return RonResponseCollection.validPrefix(state, declaration);
  }

  static isCollectable(
    state: SyncGameState,
    declaration: NetworkKanOption | null,
  ): boolean {
    const pending = state.pending;
    const last = state.lastAction;
    if (
      state.playerCount !== PlayerCount.Four ||
      state.phase !== "playing" ||
      pending === null ||
      pending.fromPlayer !== state.current ||
      last === null ||
      last.playerIndex !== pending.fromPlayer ||
      last.tile !== pending.tile ||
      last.seq > state.lastActionSeq
    )
      return false;
    if (pending.type === "ron")
      return last.type === "discard" || last.type === "riichi";
    return (
      pending.type === "chankan" &&
      last.type === "kan" &&
      declaration !== null &&
      declaration.kind === "ankan" &&
      declaration.tile === pending.tile
    );
  }

  static validPrefix(
    state: SyncGameState,
    declaration: NetworkKanOption | null,
  ): boolean {
    if (!RonResponseCollection.isCollectable(state, declaration)) return false;
    const pending = state.pending;
    if (pending === null) return false;
    const accepted = pending.acceptedRonSeats;
    if (
      accepted === undefined ||
      accepted.length < 1 ||
      accepted.length > 2 ||
      accepted.length !== pending.responses.length ||
      pending.waitingFor.length !== 1
    )
      return false;
    for (let distance = 1; distance <= accepted.length; distance++) {
      const seat = DiscardResponseArbitration.seatAtDistance(
        pending.fromPlayer,
        state.playerCount,
        distance,
      );
      if (!accepted.includes(seat) || !pending.responses.includes(seat))
        return false;
    }
    return (
      pending.waitingFor[0] ===
      DiscardResponseArbitration.seatAtDistance(
        pending.fromPlayer,
        state.playerCount,
        accepted.length + 1,
      )
    );
  }

  /** The optional terminal tile accounts for the one robbed physical tile (not a committed kan). */
  static validTerminal(state: SyncGameState): boolean {
    const last = state.lastAction;
    if (
      state.playerCount !== PlayerCount.Four ||
      state.phase !== "ended" ||
      state.pending !== null ||
      last === null ||
      last.type !== "triple-ron" ||
      last.playerIndex !== state.current ||
      last.seq !== state.lastActionSeq
    )
      return false;
    if (last.tile === undefined) return true;
    if (
      last.fromPlayer !== undefined ||
      last.meldTiles !== undefined ||
      Tile.codeForString(last.tile) === null
    )
      return false;
    const tile = Tile.parse(last.tile);
    if (!tile.isTerminal() && !tile.isHonor()) return false;
    const slot = state.slots[Number(state.current)];
    if (slot === undefined) return false;
    let count = 0;
    for (const held of slot.hand) if (held === last.tile) count++;
    if (slot.drawnTile === last.tile) count++;
    return count === 3;
  }
}
