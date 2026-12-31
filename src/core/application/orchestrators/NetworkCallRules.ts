import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { RuleSet } from "../../config/RuleSet";
import { DiscardResponseArbitration } from "../../domain/services/DiscardResponseArbitration";
import { MatchRules } from "../../domain/services/MatchRules";
import { OpenMeldTurnRules } from "../../domain/services/OpenMeldTurnRules";
import { canTakeWallReplacement } from "../../domain/services/WallReplacement";
import type { Hand } from "../../domain/value-objects/Hand";
import { Tile } from "../../domain/value-objects/Tile";
import { visibleOutsideSeat } from "../../network/logic/PublicDefenseView";
import type { SyncGameState, SyncPending } from "../../network/types/SyncState";
import { SyncRules } from "../../network/types/SyncState";
import { StateSerializer } from "../../network/utils/StateSerializer";
import { HandScoringAI } from "../ai/HandScoringAI";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";
import type { CallActionContext } from "../ports/IInputProvider";

/** Shared master/UI rules for discard claims. Each option owns an exact multiset of tile codes. */
export class NetworkCallRules {
  context(
    state: SyncGameState,
    seat: UdonInt,
    pending: SyncPending,
  ): CallActionContext {
    const options = this.openOptions(state, seat, pending);
    let canPon = false;
    let canChi = false;
    let canKan = false;
    for (const option of options) {
      if (option.type === "pon") canPon = true;
      else if (option.type === "chi") canChi = true;
      else if (option.type === "kan") canKan = true;
    }
    return {
      discardedTile: Tile.parse(pending.tile).code,
      canPon,
      canChi,
      canKan,
      canRon: pending.type === "ron" || pending.type === "chankan",
    };
  }

  /** Four kans by two or more players abort the round after the following discard survives ron. */
  isFourKanAbort(state: SyncGameState): boolean {
    const counts = this.kanCounts(state);
    return DiscardResponseArbitration.abortBeforeMelds(
      counts.kans,
      counts.owners,
    );
  }

  kanCounts(state: SyncGameState): { kans: number; owners: number } {
    let kans = 0,
      owners = 0;
    for (const player of state.slots) {
      let hasKan = false;
      for (const meld of player.melds)
        if (meld.type === "KAN") {
          kans++;
          hasKan = true;
        }
      if (hasKan) owners++;
    }
    return { kans, owners };
  }

  openOptions(
    state: SyncGameState,
    seat: UdonInt,
    pending: SyncPending,
  ): TurnActionDTO[] {
    const slot = state.slots[Number(seat)];
    if (
      slot === undefined ||
      slot.riichi ||
      seat === pending.fromPlayer ||
      slot.drawnTile !== null ||
      state.liveWallTiles.length === 0 ||
      pending.type === "ron" ||
      pending.type === "chankan" ||
      this.isFourKanAbort(state)
    )
      return [];
    const held: UdonInt[] = [];
    for (const tile of slot.hand) {
      if (tile === undefined) throw new Error("Missing hand tile");
      held.push(Tile.parse(tile).code);
    }
    return this.optionsForHand(
      SyncRules.resolve(state),
      seat,
      pending.fromPlayer,
      Tile.parse(pending.tile),
      pending.type,
      held,
      slot.riichi,
      slot.drawnTile !== null,
      state.liveWallTiles.length > 0,
      canTakeWallReplacement(state.deadWallTiles, state.liveWallTiles) &&
        state.doraCount < 5n &&
        this.kanCounts(state).kans < 4,
    );
  }

  /** Candidate generation over the common physical hand, independent of transport. */
  optionsForHand(
    rules: RuleSet,
    seat: UdonInt,
    source: UdonInt,
    called: Tile,
    type: "chi" | "call",
    held: UdonInt[],
    riichi: boolean,
    hasDraw: boolean,
    hasLiveWall: boolean,
    canReplace: boolean,
  ): TurnActionDTO[] {
    const options: TurnActionDTO[] = [];
    if (riichi || seat === source || !hasLiveWall || hasDraw) return options;
    if (type === "chi" && !MatchRules.canChi(rules, seat, source))
      return options;
    const kind = Number(called.kind);
    // Four slots per exact tile code: count, then the first three 1-based
    // hand positions. The first occurrences suffice for every chi/pon/kan
    // multiset, even when a hand contains several identical physical copies.
    const index = new Array<number>(37 * 4).fill(0);
    let position = 0;
    for (const code of held) {
      if (code === undefined) throw new Error("Missing hand tile");
      const offset = Number(code) * 4;
      const count = this.indexAt(index, offset) + 1;
      index[offset] = count;
      position++;
      if (count <= 3) index[offset + count] = position;
    }
    const order: number[] = [];
    const stride = held.length + 1;
    const calledCount = this.kindCount(index, kind);
    if (type === "chi") {
      if (!called.isNumber()) return options;
      const rank = Number(Tile.rankFromKind(called.kind)) - 1;
      const suitStart = kind - rank;
      // Only the three sequences containing the called rank can be legal.
      for (let start = rank - 2; start <= rank; start++) {
        if (start < 0 || start > 6) continue;
        const low = suitStart + start;
        const a = low === kind ? low + 1 : low;
        const b = low + 2 === kind ? low + 1 : low + 2;
        // Neither consumed kind is forbidden after chi. Count the remaining
        // legal discards without allocating a copy of the hand.
        const opposite = OpenMeldTurnRules.oppositeKind(
          called.kind,
          rank - start,
          2 - (rank - start),
        );
        const forbiddenCount =
          calledCount +
          (opposite === null ? 0 : this.kindCount(index, Number(opposite)));
        if (held.length - 2 <= forbiddenCount) continue;
        for (let redA = 0; redA <= 1; redA++) {
          const codeA = redA === 0 ? a : Tile.redCodeForKind(a);
          if (codeA < 0 || this.indexAt(index, codeA * 4) === 0) continue;
          for (let redB = 0; redB <= 1; redB++) {
            const codeB = redB === 0 ? b : Tile.redCodeForKind(b);
            if (codeB < 0 || this.indexAt(index, codeB * 4) === 0) continue;
            this.addIndexedOption(
              options,
              order,
              index,
              stride,
              called.code,
              source,
              "chi",
              codeA,
              codeB,
              -1,
            );
          }
        }
      }
    } else {
      const redCode = Tile.redCodeForKind(kind);
      const redCount = redCode < 0 ? 0 : this.indexAt(index, redCode * 4);
      const normalCount = this.indexAt(index, kind * 4);
      // Pon removes only forbidden-kind tiles, so a legal discard exists
      // exactly when there was another kind in the hand.
      const canPon = held.length > calledCount;
      const canKan = canReplace;
      for (let size = 2; size <= 3; size++) {
        if ((size === 2 && !canPon) || (size === 3 && !canKan)) continue;
        // Each feasible red count denotes one unique tile-code multiset.
        for (let reds = 0; reds <= size && reds <= redCount; reds++) {
          const normals = size - reds;
          if (normals > normalCount) continue;
          this.addIndexedOption(
            options,
            order,
            index,
            stride,
            called.code,
            source,
            size === 2 ? "pon" : "kan",
            normals > 0 ? kind : redCode,
            normals > 1 ? kind : redCode,
            size === 2 ? -1 : normals > 2 ? kind : redCode,
          );
        }
      }
    }
    return options;
  }

  // TypeUdon arrays can contain holes across method boundaries. Keep the
  // invariant that every index entry is present explicit at the read site.
  private indexAt(index: number[], offset: number): number {
    const value = index[offset];
    if (value === undefined) throw new Error("Missing call index entry");
    return value;
  }

  private kindCount(index: number[], kind: number): number {
    const red = Tile.redCodeForKind(kind);
    return (
      this.indexAt(index, kind * 4) +
      (red < 0 ? 0 : this.indexAt(index, red * 4))
    );
  }

  /** Emit the earliest physical occurrence of a unique code multiset. */
  private addIndexedOption(
    options: TurnActionDTO[],
    order: number[],
    index: number[],
    stride: number,
    called: UdonInt,
    from: UdonInt,
    type: "pon" | "chi" | "kan",
    a: number,
    b: number,
    c: number,
  ): void {
    let i = this.indexAt(index, a * 4 + 1);
    let j = this.indexAt(index, b * 4 + (a === b ? 2 : 1));
    let k =
      c < 0
        ? 0
        : this.indexAt(
            index,
            c * 4 + 1 + (c === a ? 1 : 0) + (c === b ? 1 : 0),
          );
    // Restore the hand order of meldTiles and the old nested-loop order:
    // lexicographic (i,j,k), with pon before kan when their i,j coincide.
    let temp: number;
    if (i > j) {
      temp = i;
      i = j;
      j = temp;
      temp = a;
      a = b;
      b = temp;
    }
    if (c >= 0) {
      if (j > k) {
        temp = j;
        j = k;
        k = temp;
        temp = b;
        b = c;
        c = temp;
      }
      if (i > j) {
        temp = i;
        i = j;
        j = temp;
        temp = a;
        a = b;
        b = temp;
      }
    }
    const key = (i * stride + j) * stride + k;
    const meld: UdonInt[] = [
      called,
      UdonTypeConverters.toUdonInt(a),
      UdonTypeConverters.toUdonInt(b),
    ];
    if (c >= 0) meld.push(UdonTypeConverters.toUdonInt(c));
    const option: TurnActionDTO = {
      type,
      targetTile: called,
      targetPlayer: from,
      meldTiles: meld,
    };
    let at = order.length;
    while (at > 0 && this.indexAt(order, at - 1) > key) at--;
    if (at === order.length) {
      order.push(key);
      options.push(option);
    } else {
      order.splice(at, 0, key);
      options.splice(at, 0, option);
    }
  }

  /** A response may identify only the currently solicited discard and source. */
  matchesResponseTarget(pending: SyncPending, action: TurnActionDTO): boolean {
    if (
      action.targetTile !== undefined &&
      action.targetTile !== Tile.parse(pending.tile).code
    )
      return false;
    if (
      action.targetPlayer !== undefined &&
      action.targetPlayer !== pending.fromPlayer
    )
      return false;
    return true;
  }

  /** Return the authoritative offered option, not the caller's meld ordering. */
  matchOpenOption(
    options: TurnActionDTO[],
    action: TurnActionDTO,
  ): TurnActionDTO | null {
    for (const option of options) {
      if (
        option.type === action.type &&
        option.meldTiles !== undefined &&
        action.meldTiles !== undefined &&
        this.sameCodes(option.meldTiles, action.meldTiles)
      )
        return option;
    }
    return null;
  }

  /** Conservative CPU policy: claim a pon that itself guarantees a yaku. */
  chooseCpuCall(
    state: SyncGameState,
    seat: UdonInt,
    pending: SyncPending,
    options: TurnActionDTO[],
    normalHand: Hand | null = null,
  ): TurnActionDTO | null {
    if (
      pending.type !== "call" &&
      (pending.type !== "chi" || normalHand === null || options.length === 0)
    )
      return null;
    const tile = Tile.parse(pending.tile);
    const seatWind =
      (Number(seat) - Number(state.dealer) + Number(state.playerCount)) %
      Number(state.playerCount);
    const roundWind = "ESWN".indexOf(state.wind);
    if (pending.type === "call") {
      const valued = HandScoringAI.decideCall(
        tile,
        seatWind,
        roundWind,
        options,
      );
      if (valued !== null || normalHand === null) return valued;
      return HandScoringAI.decideNormalPon(
        SyncRules.resolve(state),
        normalHand,
        tile,
        seatWind,
        roundWind,
        options,
      );
    }
    if (normalHand === null) return null;
    const rules = SyncRules.resolve(state);
    return HandScoringAI.decideNormalChi(
      rules,
      normalHand,
      tile,
      seatWind,
      roundWind,
      options,
      [
        ...visibleOutsideSeat(state, seat, rules),
        ...StateSerializer.deserializeTiles(state.doraIndicators),
      ],
    );
  }

  forbiddenKinds(type: string, called: UdonInt, meld: UdonInt[]): UdonInt[] {
    return OpenMeldTurnRules.forbiddenKinds(type, called, meld);
  }

  sameCodes(a: UdonInt[], b: UdonInt[]): boolean {
    if (a.length !== b.length) return false;
    return OpenMeldTurnRules.removeCodes(a, b) !== null;
  }
}
