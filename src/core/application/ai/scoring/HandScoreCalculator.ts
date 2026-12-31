import { UdonStatic } from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Meld } from "../../../domain/value-objects/Meld";
import { Tile, type TileCounts } from "../../../domain/value-objects/Tile";
import { ScoringConstants } from "./ScoringConstants";

export type PreparedHandScore = {
  counts: TileCounts;
  groupScores: number[];
  dora: boolean[];
  total: number;
};

@UdonStatic
export class HandScoreCalculator {
  /** A suit or the honor group, independently extracted in the original greedy order.
   * The optional removed kind is applied only to the local scratch counts.
   */
  static scoreGroup(
    counts: TileCounts,
    group: number,
    removedKind: number,
  ): number {
    const start = group * 9;
    const length = group === 3 ? 7 : 9;
    const ranks = new Array<number>(9).fill(0);
    for (let i = 0; i < length; i += 1) {
      const kind = start + i;
      ranks[i] =
        Number(Tile.countAt(counts, kind)) - (kind === removedKind ? 1 : 0);
    }

    let score = 0;
    if (group !== 3) {
      // Sequences are exhausted first; removals cannot create new sequences.
      for (let i = 0; i < 7; i += 1) {
        while (
          (ranks[i] ?? 0) > 0 &&
          (ranks[i + 1] ?? 0) > 0 &&
          (ranks[i + 2] ?? 0) > 0
        ) {
          ranks[i] = (ranks[i] ?? 0) - 1;
          ranks[i + 1] = (ranks[i + 1] ?? 0) - 1;
          ranks[i + 2] = (ranks[i + 2] ?? 0) - 1;
          score += Number(ScoringConstants.MELD);
        }
      }
    }
    for (let i = 0; i < length; i += 1) {
      while ((ranks[i] ?? 0) >= 3) {
        ranks[i] = (ranks[i] ?? 0) - 3;
        score += Number(ScoringConstants.MELD);
      }
    }
    if (group !== 3) {
      // Ryanmen, ryankan, kanchan, penchan, then pairs.
      for (let i = 1; i <= 6; i += 1) {
        while ((ranks[i] ?? 0) > 0 && (ranks[i + 1] ?? 0) > 0) {
          ranks[i] = (ranks[i] ?? 0) - 1;
          ranks[i + 1] = (ranks[i + 1] ?? 0) - 1;
          score += Number(ScoringConstants.RYANMEN);
        }
      }
      for (let i = 0; i < 5; i += 1) {
        while (
          (ranks[i] ?? 0) > 0 &&
          (ranks[i + 2] ?? 0) > 0 &&
          (ranks[i + 4] ?? 0) > 0
        ) {
          ranks[i] = (ranks[i] ?? 0) - 1;
          ranks[i + 2] = (ranks[i + 2] ?? 0) - 1;
          ranks[i + 4] = (ranks[i + 4] ?? 0) - 1;
          score += Number(ScoringConstants.RYANKAN);
        }
      }
      for (let i = 0; i < 7; i += 1) {
        while ((ranks[i] ?? 0) > 0 && (ranks[i + 2] ?? 0) > 0) {
          ranks[i] = (ranks[i] ?? 0) - 1;
          ranks[i + 2] = (ranks[i + 2] ?? 0) - 1;
          score += Number(ScoringConstants.KANCHAN);
        }
      }
      for (let i = 0; i <= 7; i += 7) {
        while ((ranks[i] ?? 0) > 0 && (ranks[i + 1] ?? 0) > 0) {
          ranks[i] = (ranks[i] ?? 0) - 1;
          ranks[i + 1] = (ranks[i + 1] ?? 0) - 1;
          score += Number(ScoringConstants.PENCHAN);
        }
      }
    }
    for (let i = 0; i < length; i += 1) {
      while ((ranks[i] ?? 0) >= 2) {
        ranks[i] = (ranks[i] ?? 0) - 2;
        score += Number(ScoringConstants.TOITSU);
      }
      score += (ranks[i] ?? 0) * Number(ScoringConstants.FLOATING);
    }
    return score;
  }

  static prepare(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    indicators: readonly Tile[],
    reducedManzu: boolean,
  ): PreparedHandScore {
    const counts = Tile.countFromTiles(tiles);
    const dora = new Array<boolean>(34).fill(false);
    // Legacy heuristic counts a matching kind once, even for repeated indicators.
    for (const indicator of indicators) {
      const kind = Number(Tile.nextDoraKind(indicator.kind, reducedManzu));
      if (kind < 0 || kind >= 34) throw new Error("Invalid dora kind");
      dora[kind] = true;
    }
    const groupScores: number[] = [];
    let total = melds.length * Number(ScoringConstants.MELD);
    for (let group = 0; group < 4; group += 1) {
      const score = HandScoreCalculator.scoreGroup(counts, group, -1);
      groupScores.push(score);
      total += score;
    }
    for (const tile of tiles) {
      if (dora[Number(tile.kind)]) total += Number(ScoringConstants.DORA);
    }
    for (const meld of melds) {
      for (const tile of meld.tiles) {
        if (dora[Number(tile.kind)]) total += Number(ScoringConstants.DORA);
      }
    }
    return { counts, groupScores, dora, total };
  }

  static scoreDiscard(prepared: PreparedHandScore, candidate: Tile): UdonInt {
    const kind = Number(candidate.kind);
    if (Tile.countAt(prepared.counts, kind) <= 0n)
      throw new Error("Discard not in hand");
    const group = (kind / 9) | 0;
    const old = prepared.groupScores[group];
    if (old === undefined) throw new Error("Missing group score");
    const dora = prepared.dora[kind] ? Number(ScoringConstants.DORA) : 0;
    return UdonTypeConverters.toUdonInt(
      prepared.total -
        old +
        HandScoreCalculator.scoreGroup(prepared.counts, group, kind) -
        dora,
    );
  }

  static calculate(
    tiles: readonly Tile[],
    melds: readonly Meld[] = [],
    doraIndicators: readonly Tile[] = [],
    reducedManzu = false,
  ): UdonInt {
    return UdonTypeConverters.toUdonInt(
      HandScoreCalculator.prepare(tiles, melds, doraIndicators, reducedManzu)
        .total,
    );
  }
}
