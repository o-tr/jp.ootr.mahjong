import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { WinDecomposition } from "../../services/HandAnalyzer";
import type { Hand } from "../../value-objects/Hand";
import type { Meld, MeldType } from "../../value-objects/Meld";
import { Tile, type TileCounts, type TileKind } from "../../value-objects/Tile";
import type { MeldAnalysis } from "../types";
import { TileCountingHelpers } from "./TileCountingHelpers";

export class MeldAnalysisHelpers {
  /**
   * Check if the tiles of a meld or decomposition meld contain terminal or honor tiles
   *
   * 面子ではなく牌を受け取るのは、Meld と分解結果の面子が別レイアウトで、
   * typeudon は両者の共用体を 1 つの型として保持できないため。
   */
  static meldContainsTerminalOrHonor(tiles: readonly Tile[]): boolean {
    for (const tile of tiles) {
      if (tile.isTerminal() || tile.isHonor()) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if the tiles of a meld or decomposition meld contain terminal tiles
   */
  static meldContainsTerminal(tiles: readonly Tile[]): boolean {
    for (const tile of tiles) {
      if (tile.isTerminal()) {
        return true;
      }
    }
    return false;
  }

  /** Count matching melds as an array cardinality, not a score. */
  static countMeldsByType(melds: readonly Meld[], type: MeldType): number {
    let count = 0;
    for (const meld of melds) {
      if (meld.type === type) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Analyze melds in a single pass to extract all needed information
   */
  analyzeMelds(hand: Hand): MeldAnalysis {
    let meldCount: UdonInt = UdonTypeConverters.toUdonInt(0);
    let hasOpenMeld = false;
    let hasChi = false;
    let ankanCount: UdonInt = UdonTypeConverters.toUdonInt(0);
    const openTriplets: Array<{ tileKind: TileKind }> = [];
    const meldTilesForRemoval = Tile.createCounts();

    for (const meld of hand.melds) {
      meldCount = UdonTypeConverters.toUdonInt(meldCount + 1n);

      if (meld.isOpen || meld.kanType === "minkan") {
        hasOpenMeld = true;
      }

      if (meld.type === "chi") {
        hasChi = true;
      }

      if (meld.type === "kan" && !meld.isOpen) {
        ankanCount = UdonTypeConverters.toUdonInt(ankanCount + 1n);
      }

      // Extract triplets from melds (pon/kan) for SanshokuDoukou
      if (
        (meld.type === "pon" || meld.type === "kan") &&
        meld.tiles.length > 0
      ) {
        const firstTile = Tile.firstTile(meld.tiles);
        if (firstTile.isNumber()) {
          openTriplets.push({
            tileKind: firstTile.kind,
          });
        }
      }

      // Build normalized tile counts for removal
      for (const tile of meld.tiles) {
        meldTilesForRemoval[Number(tile.kind)] = UdonTypeConverters.toUdonInt(
          Number(meldTilesForRemoval[Number(tile.kind)]) + 1,
        );
      }
    }

    return {
      meldCount,
      hasOpenMeld,
      hasChi,
      ankanCount,
      openTriplets,
      meldTilesForRemoval,
    };
  }

  /**
   * Remove melds from counts using pre-computed meldTilesForRemoval
   */
  private static removeMeldsFromCountsOptimized(
    counts: TileCounts,
    meldTilesForRemoval: TileCounts,
  ): void {
    for (let i = 0; i < 34; i += 1) {
      if (Number(meldTilesForRemoval[i]) > 0) {
        counts[i] = UdonTypeConverters.toUdonInt(
          Number(counts[i]) - Number(meldTilesForRemoval[i]),
        );
      }
    }
  }

  /**
   * Get tile counts with melds removed (with red tile normalization)
   */
  static getCountsWithMeldsRemoved(
    hand: Hand,
    meldAnalysis: MeldAnalysis,
    tileCounts: TileCounts,
  ): TileCounts {
    const counts = Tile.cloneCounts(tileCounts);

    // tileCounts passed around the yaku checks are already built from hand.tiles
    // (concealed tiles + winning tile). Only perform the subtraction
    // when tileCounts actually includes meld tiles.
    let totalCount = 0;
    for (let i = 0; i < 34; i += 1) {
      totalCount += Number(counts[i]);
    }
    if (totalCount <= hand.tiles.length) {
      return counts;
    }

    MeldAnalysisHelpers.removeMeldsFromCountsOptimized(
      counts,
      meldAnalysis.meldTilesForRemoval,
    );
    return counts;
  }

  /**
   * Get all sequences from hand (open melds + closed tiles)
   */
  static getAllSequences(hand: Hand): Array<{
    suitIndex: UdonInt;
    startRank: UdonInt;
  }> {
    const seqs: Array<{ suitIndex: UdonInt; startRank: UdonInt }> = [];

    // Get sequences from open melds
    for (const meld of hand.melds) {
      if (meld.type === "chi") {
        let minTile = Tile.firstTile(meld.tiles);
        for (const tile of meld.tiles) {
          if (
            TileCountingHelpers.getNumericRank(tile) <
            TileCountingHelpers.getNumericRank(minTile)
          ) {
            minTile = tile;
          }
        }
        seqs.push({
          suitIndex: Tile.suitIndexFromKind(minTile.kind),
          startRank: TileCountingHelpers.getNumericRank(minTile),
        });
      }
    }

    // Get sequences from closed tiles using TileCounts
    const counts = Tile.countFromTiles(hand.tiles);

    for (let suitIdx = 0; suitIdx < 3; suitIdx += 1) {
      const suitBase = suitIdx * 9;
      for (let r = 0; r <= 6; r += 1) {
        const k = suitBase + r;
        if (
          Number(counts[k]) > 0 &&
          Number(counts[k + 1]) > 0 &&
          Number(counts[k + 2]) > 0
        ) {
          seqs.push({
            suitIndex: UdonTypeConverters.toUdonInt(suitIdx),
            startRank: UdonTypeConverters.toUdonInt(r + 1),
          });
        }
      }
    }

    return seqs;
  }

  /**
   * Check if hand is Toitoi (all triplets)
   */
  static checkToitoi(decomposition: WinDecomposition): boolean {
    if (decomposition.melds.length !== 4) {
      return false;
    }

    for (const meld of decomposition.melds) {
      if (meld.type !== "koutsu" && meld.type !== "kantsu") {
        return false;
      }
    }
    return true;
  }
}
