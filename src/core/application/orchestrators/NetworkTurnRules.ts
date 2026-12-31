import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { MatchRules } from "../../domain/services/MatchRules";
import { RankedKanRules } from "../../domain/services/RankedKanRules";
import { canTakeWallReplacement } from "../../domain/services/WallReplacement";
import { Hand } from "../../domain/value-objects/Hand";
import { Meld } from "../../domain/value-objects/Meld";
import { Tile } from "../../domain/value-objects/Tile";
import type {
  SyncGameState,
  SyncPlayerSlot,
} from "../../network/types/SyncState";
import { SyncRules } from "../../network/types/SyncState";
import { StateSerializer } from "../../network/utils/StateSerializer";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";
import { NetworkCallRules } from "./NetworkCallRules";

/** Canonical physical tiles: kakan keeps the original pon tiles first, then the added tile. */
export type NetworkKanOption = {
  kind: "ankan" | "kakan";
  tile: string;
  tiles: string[];
  ponIndex: number;
};

/** Shared, side-effect-free admission rules for self-kan, north extraction, discards and abortive draws. */
export class NetworkTurnRules {
  private readonly tenpaiService: HandAnalyzerDecompositionService;
  private readonly callRules = new NetworkCallRules();

  constructor(shapeService?: HandAnalyzerDecompositionService) {
    if (shapeService === undefined) {
      this.tenpaiService = new HandAnalyzerDecompositionService();
    } else {
      this.tenpaiService = shapeService;
    }
  }

  options(state: SyncGameState, seat: UdonInt): NetworkKanOption[] {
    const result: NetworkKanOption[] = [];
    const slot = state.slots[Number(seat)];
    if (
      slot === undefined ||
      slot.drawnTile === null ||
      state.doraCount >= 5n ||
      !RankedKanRules.canBeginDeclaration(
        true, // The slot has proved its own draw above.
        canTakeWallReplacement(state.deadWallTiles, state.liveWallTiles),
        this.callRules.kanCounts(state).kans,
      )
    )
      return result;
    const drawn = Tile.parse(slot.drawnTile);
    const held: string[] = [];
    for (const tile of slot.hand) {
      if (tile === undefined) throw new Error("Missing hand tile");
      held.push(tile);
    }
    held.push(slot.drawnTile);
    const seen: UdonInt[] = [];
    for (const tile of held) {
      if (tile === undefined) continue;
      const kind = Tile.parse(tile).kind;
      if (seen.includes(kind)) continue;
      seen.push(kind);
      const matching: string[] = [];
      const rest: Tile[] = [];
      for (const other of held) {
        if (other === undefined) continue;
        if (Tile.parse(other).kind === kind) matching.push(other);
        else rest.push(Tile.parse(other));
      }
      if (matching.length === 4) {
        if (
          !slot.riichi ||
          (drawn.kind === kind && this.unchangedWaits(slot, matching, rest))
        ) {
          result.push({ kind: "ankan", tile, tiles: matching, ponIndex: -1 });
        }
      }
      if (slot.riichi || matching.length !== 1) continue;
      let i = 0;
      for (const meld of slot.melds) {
        const first = meld.tiles[0];
        if (
          meld.type === "PON" &&
          !meld.concealed &&
          first !== undefined &&
          Tile.parse(first).kind === kind &&
          meld.tiles.length === 3
        ) {
          const tiles: string[] = [];
          for (const old of meld.tiles) {
            if (old === undefined) throw new Error("Missing pon tile");
            tiles.push(old);
          }
          tiles.push(tile);
          result.push({ kind: "kakan", tile, tiles, ponIndex: i });
        }
        i++;
      }
    }
    return result;
  }

  match(
    state: SyncGameState,
    seat: UdonInt,
    action: TurnActionDTO,
  ): NetworkKanOption | null {
    if (action.type !== "kan" || action.targetPlayer !== undefined) return null;
    const codes = action.meldTiles;
    // The action must identify a kan by exact tile multiset or selected tile kind.
    if (codes === undefined && action.targetTile === undefined) return null;
    if (
      action.targetTile !== undefined &&
      (action.targetTile < 0n || action.targetTile > 36n)
    )
      return null;
    for (const option of this.options(state, seat)) {
      if (
        action.targetTile !== undefined &&
        Tile.fromCode(action.targetTile).kind !== Tile.parse(option.tile).kind
      )
        continue;
      if (codes !== undefined) {
        const canonical: UdonInt[] = [];
        for (const tile of option.tiles)
          canonical.push(StateSerializer.deserializeTile(tile).code);
        if (!this.callRules.sameCodes(canonical, codes)) continue;
      }
      return option;
    }
    return null;
  }

  /** Reconstruct the unresolved physical self-kan from its synchronized declaration. */
  pendingKan(state: SyncGameState): NetworkKanOption | null {
    const pending = state.pending;
    const last = state.lastAction;
    if (
      pending === null ||
      pending.type !== "chankan" ||
      last === null ||
      last.type !== "kan" ||
      last.meldTiles === undefined ||
      pending.fromPlayer !== state.current ||
      last.playerIndex !== pending.fromPlayer ||
      last.tile !== pending.tile ||
      last.seq > state.lastActionSeq ||
      state.doraIndicators.length !== Number(state.doraCount) ||
      !RankedKanRules.isDeclarationVisibility({
        committedKans: UdonTypeConverters.toUdonInt(
          this.callRules.kanCounts(state).kans,
        ),
        visibleKanDora: UdonTypeConverters.toUdonInt(state.doraCount - 1n),
      })
    )
      return null;
    const target = Tile.codeForString(pending.tile);
    if (target === null) return null;
    const codes: UdonInt[] = [];
    for (const tile of last.meldTiles) {
      const code = Tile.codeForString(tile);
      if (code === null) return null;
      codes.push(UdonTypeConverters.toUdonInt(code));
    }
    const option = this.match(state, pending.fromPlayer, {
      type: "kan",
      targetTile: UdonTypeConverters.toUdonInt(target),
      meldTiles: codes,
    });
    // Input selects a kind, but a synchronized offer identifies the exact robbed copy.
    return option !== null && option.tile === pending.tile ? option : null;
  }

  riichiEligible(state: SyncGameState, slot: SyncPlayerSlot): boolean {
    let closed = true;
    for (const meld of slot.melds) {
      if (!meld.concealed) closed = false;
    }
    return MatchRules.canRiichi(
      SyncRules.resolve(state),
      slot.score,
      slot.riichi,
      closed,
      UdonTypeConverters.toUdonInt(state.liveWallTiles.length),
    );
  }

  canKita(state: SyncGameState, seat: UdonInt): boolean {
    const slot = state.slots[Number(seat)];
    if (slot === undefined) return false;
    return MatchRules.canKita(
      SyncRules.resolve(state),
      slot.riichi,
      slot.drawnTile === "4z",
      slot.hand.includes("4z"),
      slot.drawnTile !== null,
      canTakeWallReplacement(state.deadWallTiles, state.liveWallTiles),
    );
  }

  canDeclareKyuushu(state: SyncGameState, seat: UdonInt): boolean {
    const slot = state.slots[Number(seat)];
    if (
      slot === undefined ||
      !state.firstTurn ||
      slot.disc.length !== 0 ||
      slot.melds.length !== 0 ||
      slot.hand.length !== 13 ||
      slot.drawnTile === null
    )
      return false;
    const kinds: UdonInt[] = [];
    const tiles = [...slot.hand, slot.drawnTile];
    for (const text of tiles) {
      const tile = StateSerializer.deserializeTile(text);
      if ((tile.isTerminal() || tile.isHonor()) && !kinds.includes(tile.kind))
        kinds.push(tile.kind);
    }
    return kinds.length >= 9;
  }

  forbiddenDiscards(state: SyncGameState, seat: UdonInt): UdonInt[] {
    const slot = state.slots[Number(seat)];
    const result: UdonInt[] = [];
    if (slot === undefined) return result;
    if (slot.riichi) {
      for (const text of slot.hand) {
        const tile = StateSerializer.deserializeTile(text);
        if (tile.toString() !== slot.drawnTile) result.push(tile.code);
      }
      return result;
    }
    const last = state.lastAction;
    if (
      last === null ||
      last.playerIndex !== seat ||
      last.tile === undefined ||
      last.meldTiles === undefined
    )
      return result;
    const codes: UdonInt[] = [];
    for (const tile of last.meldTiles)
      codes.push(StateSerializer.deserializeTile(tile).code);
    const kinds = this.callRules.forbiddenKinds(
      last.type,
      Tile.parse(last.tile).code,
      codes,
    );
    for (const text of slot.hand) {
      const tile = StateSerializer.deserializeTile(text);
      if (kinds.includes(tile.kind)) result.push(tile.code);
    }
    return result;
  }

  private unchangedWaits(
    slot: SyncPlayerSlot,
    kan: string[],
    rest: Tile[],
  ): boolean {
    const melds: Meld[] = [];
    for (const m of slot.melds) {
      const decoded = StateSerializer.deserializeMeld(m);
      const tiles: Tile[] = [];
      for (const tile of m.tiles)
        tiles.push(StateSerializer.deserializeTile(tile));
      melds.push(
        new Meld(decoded.type, tiles, decoded.isOpen, decoded.kanType),
      );
    }
    const before: Tile[] = [];
    for (const tile of slot.hand)
      before.push(StateSerializer.deserializeTile(tile));
    const waitsBefore = this.tenpaiService.checkTenpai(
      new Hand(before, melds),
    ).waits;
    const afterMelds = [...melds];
    const kanTiles: Tile[] = [];
    for (const tile of kan)
      kanTiles.push(StateSerializer.deserializeTile(tile));
    afterMelds.push(new Meld("kan", kanTiles, false, "ankan"));
    const waitsAfter = this.tenpaiService.checkTenpai(
      new Hand(rest, afterMelds),
    ).waits;
    return RankedKanRules.sameRiichiWaitKinds(waitsBefore, waitsAfter);
  }
}
