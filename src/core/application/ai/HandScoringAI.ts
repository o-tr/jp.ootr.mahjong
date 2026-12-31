import { UdonStatic } from "@ootr/typeudon/stubs/UdonDecorators";

import type { RuleSet } from "../../config/RuleSet";
import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { OpenMeldTurnRules } from "../../domain/services/OpenMeldTurnRules";
import { ShantenAnalyzer } from "../../domain/services/ShantenAnalyzer";
import type { Hand } from "../../domain/value-objects/Hand";
import { Meld } from "../../domain/value-objects/Meld";
import { Tile, type TileCode } from "../../domain/value-objects/Tile";
import { HandPropertyHelpers } from "../../domain/yaku/helpers/HandPropertyHelpers";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";
import type { CpuTurnObservation } from "./CpuTurnObservation";
import { HandScoreCalculator } from "./scoring/HandScoreCalculator";

@UdonStatic
export class HandScoringAI {
  static decideTurn(
    observation: CpuTurnObservation,
    forbiddenDiscards: readonly TileCode[] = [],
  ): TurnActionDTO {
    const tiles = observation.tiles;
    if (tiles.length === 0) return { type: "draw" };

    const prepared = HandScoreCalculator.prepare(
      tiles,
      observation.melds,
      observation.doraIndicators,
      observation.reducedManzu,
    );
    // Normal and red fives have identical scores, but red wins the legacy
    // Tile.compare tie-break. Keep the best physical representative of each kind.
    const seen = new Array<boolean>(34).fill(false);
    let bestScore = Number.NEGATIVE_INFINITY;
    let bestTile: Tile | null = null;
    for (const candidate of tiles) {
      // Keep the complete hand in prepared. Filter physical codes before
      // choosing a representative so a forbidden red five cannot mask a
      // legal normal five, or vice versa.
      if (forbiddenDiscards.includes(candidate.code)) continue;
      const kind = Number(candidate.kind);
      if (kind < 0 || kind >= 34) throw new Error("Invalid tile kind");
      if (seen[kind]) {
        if (
          bestTile !== null &&
          bestTile.kind === candidate.kind &&
          Tile.compare(candidate, bestTile) < 0n
        ) {
          bestTile = candidate;
        }
        continue;
      }
      seen[kind] = true;
      const score = Number(
        HandScoreCalculator.scoreDiscard(prepared, candidate),
      );
      if (
        bestTile === null ||
        score > bestScore ||
        (score === bestScore && Tile.compare(candidate, bestTile) < 0n)
      ) {
        bestScore = score;
        bestTile = candidate;
      }
    }
    if (bestTile === null) throw new Error("No discard candidate");
    return { type: "discard", targetTile: bestTile.code };
  }

  /** Choose only the existing league-neutral yakuhai pon from authorized options. */
  static decideCall(
    tile: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
  ): TurnActionDTO | null {
    if (!HandScoringAI.isValueHonor(tile, seatWind, roundWind)) return null;
    for (const option of options) if (option.type === "pon") return option;
    return null;
  }

  /**
   * Explicit normal only: choose the unique best live chi for an already
   * open, yaku-proved non-tenpai hand only if a legal tenpai discard exists.
   * Visible tiles include the pending discard and indicators, excluding own tiles and melds.
   * This only proposes the call; the authority still owns the call and next turn.
   */
  static decideNormalChi(
    rules: RuleSet,
    hand: Hand,
    called: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
    visible: readonly Tile[],
  ): TurnActionDTO | null {
    if (!rules.allowChi) return null;
    return HandScoringAI.decideNormalTenpaiCall(
      rules,
      hand,
      called,
      seatWind,
      roundWind,
      options,
      "chi",
      visible,
    );
  }

  /** Explicit normal only: a non-value pon may take a proved open hand
   * directly into tenpai, without replacing the existing yakuhai policy. */
  static decideNormalPon(
    rules: RuleSet,
    hand: Hand,
    called: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
  ): TurnActionDTO | null {
    if (HandScoringAI.isValueHonor(called, seatWind, roundWind)) return null;
    return HandScoringAI.decideNormalTenpaiCall(
      rules,
      hand,
      called,
      seatWind,
      roundWind,
      options,
      "pon",
      [],
    );
  }

  private static decideNormalTenpaiCall(
    rules: RuleSet,
    hand: Hand,
    called: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
    type: "chi" | "pon",
    visible: readonly Tile[],
  ): TurnActionDTO | null {
    if (
      options.length === 0 ||
      hand.tiles.length + hand.melds.length * 3 !== 13
    )
      return null;
    if (HandPropertyHelpers.isMenzen(hand)) return null;
    if (!HandScoringAI.hasFixedYakuhai(hand.melds, seatWind, roundWind))
      return null;
    // Use the same copy-bounded, existing shape evidence as turn admission,
    // without paying for unused ukeire or reading opponents’ private tiles.
    const shapes = new HandAnalyzerDecompositionService();
    if (shapes.checkTenpai(hand).isTenpai) return null;
    const held: TileCode[] = [];
    for (const tile of hand.tiles) held.push(tile.code);
    // Move the claimed river copy into the simulated meld exactly once.
    const outside = [...visible];
    if (type === "chi") {
      const index = outside.findIndex((tile) => tile.code === called.code);
      if (index < 0) return null;
      outside.splice(index, 1);
    }
    const analyzer = type === "chi" ? new ShantenAnalyzer() : null;
    let bestUkeire = 0;
    let result: TurnActionDTO | null = null;
    for (const option of options) {
      const codes = option.meldTiles;
      if (
        option.type !== type ||
        codes === undefined ||
        codes.length !== 3 ||
        option.targetTile !== called.code ||
        codes[0] !== called.code
      )
        continue;
      const a = codes[1];
      const b = codes[2];
      if (a === undefined || b === undefined) continue;
      const remaining = OpenMeldTurnRules.removeCodes(held, [a, b]);
      if (remaining === null) continue;
      const tiles: Tile[] = [];
      for (const code of remaining) tiles.push(Tile.fromCode(code));
      const melds = [
        ...hand.melds,
        new Meld(type, [called, Tile.fromCode(a), Tile.fromCode(b)], true),
      ];
      const legal = OpenMeldTurnRules.legalDiscardCodes(
        option.type,
        called.code,
        codes,
        shapes.tenpaiDiscardCodes(tiles, melds, rules.playerCount),
      );
      if (legal.length === 0) continue;
      if (analyzer === null) {
        if (result !== null) return null;
        result = option;
        continue;
      }

      // Several discards can achieve the same maximum within one offer.
      let ukeire = 0;
      for (const { analysis } of analyzer.analyzeDiscards(
        tiles,
        melds,
        outside,
        rules.playerCount,
        legal,
      )) {
        if (analysis.shape.shanten === 0)
          ukeire = Math.max(ukeire, analysis.ukeire);
      }
      if (ukeire > bestUkeire) {
        bestUkeire = ukeire;
        result = option;
      } else if (ukeire === bestUkeire) {
        result = null;
      }
    }
    return result;
  }

  // A declared ankan fixes the same value set as an open kan, but does
  // not itself open the hand. Do not rely on rearrangeable held triplets.
  static hasFixedYakuhai(
    melds: readonly Meld[],
    seatWind: number,
    roundWind: number,
  ): boolean {
    for (const meld of melds) {
      const tile = meld.tiles[0];
      if (
        tile === undefined ||
        (meld.type !== "kan" && !(meld.type === "pon" && meld.isOpen)) ||
        !HandScoringAI.isValueHonor(tile, seatWind, roundWind)
      )
        continue;
      let uniform = meld.tiles.length === (meld.type === "pon" ? 3 : 4);
      for (const member of meld.tiles)
        if (member.kind !== tile.kind) uniform = false;
      if (uniform) return true;
    }
    return false;
  }

  static isValueHonor(
    tile: Tile,
    seatWind: number,
    roundWind: number,
  ): boolean {
    return (
      tile.isDragon() ||
      (tile.isWind() &&
        (Number(tile.kind) === 27 + seatWind ||
          Number(tile.kind) === 27 + roundWind))
    );
  }
}
