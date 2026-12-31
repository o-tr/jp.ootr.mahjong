/** What a CPU seat may read about the others when it defends. */

import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { PublicOpponentDiscards } from "../../application/ai/GenbutsuDiscardFilter";
import type { RuleSet } from "../../config/RuleSet";
import { Tile } from "../../domain/value-objects/Tile";
import type { PlayerIndex } from "../types/PlayerIndex";
import type { SyncGameState } from "../types/SyncState";
import { calledDiscardCode } from "../utils/CalledDiscard";
import { StateSerializer } from "../utils/StateSerializer";

export function facesRiichi(state: SyncGameState, seat: PlayerIndex): boolean {
  for (let i = 0; i < state.slots.length; i++)
    if (i !== Number(seat) && state.slots[i]?.riichi === true) return true;
  return false;
}

/** Like the offline match, count only visible physical locations, never concealed hands/walls. */
export function visibleOutsideSeat(
  state: SyncGameState,
  seat: PlayerIndex,
  rules: Pick<RuleSet, "reducedManzu" | "redFives">,
): Tile[] {
  const codes: string[] = [];
  const kans: Tile[] = [];
  for (let index = 0; index < state.slots.length; index++) {
    const slot = state.slots[index];
    if (slot === undefined) continue;
    for (const tile of slot.disc) codes.push(tile);
    for (const tile of slot.kitas) codes.push(tile);
    if (index === Number(seat)) continue;
    for (const meld of slot.melds) {
      if (!meld.concealed) {
        for (const tile of meld.tiles) codes.push(tile);
      } else if (meld.type === "KAN" && meld.kanType === "ankan") {
        const first = meld.tiles[0];
        if (first === undefined || meld.tiles.length !== 4) continue;
        Tile.appendKnownQuartet(
          kans,
          Tile.parse(first).kind,
          rules.reducedManzu,
          rules.redFives,
        );
      }
    }
  }
  const tiles = StateSerializer.deserializeTiles(codes);
  for (const tile of kans) tiles.push(tile);
  return tiles;
}

/** A claimed discard still proves furiten for its original public source. */
export function publicRiichiDiscards(
  state: SyncGameState,
  seat: PlayerIndex,
): PublicOpponentDiscards[] {
  const opponents: PublicOpponentDiscards[] = [];
  for (let index = 0; index < state.slots.length; index++) {
    const slot = state.slots[index];
    if (slot === undefined || index === Number(seat) || !slot.riichi) continue;
    const source = UdonTypeConverters.toUdonInt(index);
    const codes: string[] = [];
    for (const tile of slot.disc) codes.push(tile);
    for (const other of state.slots) {
      for (const meld of other.melds) {
        const called = calledDiscardCode(meld, source);
        if (called !== undefined) codes.push(called);
      }
    }
    opponents.push({
      isRiichi: true,
      discards: StateSerializer.deserializeTiles(codes),
    });
  }
  return opponents;
}
