import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";

import type { Hand } from "../../value-objects/Hand";
import { Tile, type TileCounts, type TileKind } from "../../value-objects/Tile";

export class TileCountingHelpers {
  /**
   * Count tiles (red-normalized via TileKind indexing)
   */
  static countTiles(tiles: readonly Tile[]): TileCounts {
    return Tile.countFromTiles(tiles);
  }

  /**
   * Count tiles with red tile normalization (red 5 -> normal 5)
   * Identical to countTiles since TileCounts uses TileKind (inherently normalized)
   */
  static countTilesWithRedNormalization(tiles: readonly Tile[]): TileCounts {
    return Tile.countFromTiles(tiles);
  }

  /**
   * Counts with the meld tiles added (red-normalized via TileKind indexing)
   */
  static countsWithMelds(counts: TileCounts, melds: Hand["melds"]): TileCounts {
    let result = counts;
    for (const meld of melds) {
      for (const tile of meld.tiles) {
        result = Tile.countsWith(result, Number(tile.kind), 1);
      }
    }
    return result;
  }

  /**
   * Count specific tiles in hand (including tiles and melds) with red tile normalization
   * Returns an array of counts for each specified tileKind.
   * `tileCounts` is the pre-computed count of `hand.tiles`; only the meld
   * tiles, which it does not include, are walked.
   */
  static countTripletTiles(
    hand: Hand,
    tileCounts: TileCounts,
    tileKinds: TileKind[],
  ): UdonInt[] {
    const results: UdonInt[] = [];
    for (const kind of tileKinds) {
      const slot = Number(kind);
      if (slot < 0 || slot > 33) {
        throw new Error(`Invalid TileKind: ${slot}`);
      }
      const inTiles = tileCounts[slot];
      if (inTiles === undefined) {
        throw new Error(`Missing tile count: ${slot}`);
      }
      let count = Number(inTiles);
      for (const meld of hand.melds) {
        for (const tile of meld.tiles) {
          if (tile.kind === kind) count += 1;
        }
      }
      results.push(UdonTypeConverters.toUdonInt(count));
    }
    return results;
  }

  /**
   * Count honor sets (triplets and pairs) for specified tiles
   * Returns triplet count, pair count, and individual tile counts
   */
  static countHonorSets(
    hand: Hand,
    tileCounts: TileCounts,
    tileKinds: TileKind[],
  ): { tripletCount: UdonInt; pairCount: UdonInt; counts: UdonInt[] } {
    const counts = TileCountingHelpers.countTripletTiles(
      hand,
      tileCounts,
      tileKinds,
    );
    let tripletCount = UdonTypeConverters.toUdonInt(0);
    let pairCount = UdonTypeConverters.toUdonInt(0);

    for (const count of counts) {
      if (count >= 3n) {
        tripletCount = UdonTypeConverters.toUdonInt(tripletCount + 1n);
      }
      if (count === 2n) {
        pairCount = UdonTypeConverters.toUdonInt(pairCount + 1n);
      }
    }

    return { tripletCount, pairCount, counts };
  }

  /**
   * Get the starting rank of a shuntsu (sequence meld) without sorting.
   * Finds the minimum rank among the tiles by simple comparison.
   */
  static getShuntsuStartRank(tiles: readonly Tile[]): UdonInt {
    let minRank = Tile.rankFromKind(Tile.firstTile(tiles).kind);
    for (let i = 1; i < tiles.length; i += 1) {
      const tile = tiles[i];
      if (tile === undefined) continue;
      const rank = Tile.rankFromKind(tile.kind);
      if (rank < minRank) minRank = rank;
    }
    return minRank;
  }

  /**
   * Get numeric rank of a tile
   * Throws error if tile does not have a numeric rank
   */
  static getNumericRank(tile: Tile): UdonInt {
    if (tile.isHonor()) {
      throw new Error(`Tile ${tile.toString()} does not have a numeric rank`);
    }
    return Tile.rankFromKind(tile.kind);
  }
}
