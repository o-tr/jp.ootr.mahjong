import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { TileCounts, TileKind } from "../../value-objects/Tile";

export class HandDecompositionHelpers {
  /**
   * Whether the tiles of one suit (0-2 number suits, 3 honors) form only
   * triplets and sequences once two tiles of `pairKind` are set aside
   * (-1 sets none aside). Nothing is searched: taking the ranks lowest first,
   * the tiles left after earlier sequences must start `free % 3` sequences at
   * this rank, because three sequences at one rank are the same tiles as
   * three triplets over the next three ranks. Honors only form triplets.
   */
  static suitFormsMelds(
    counts: TileCounts,
    suit: number,
    pairKind: number,
  ): boolean {
    // The branches state the bounds (a suit's slots all exist) that the VRChat
    // port needs to prove the indexed reads; Tile.countAt per slot costs more.
    if (suit < 0 || suit > 3) {
      throw new Error(`Invalid suit: ${suit}`);
    }
    if (suit === 3) {
      for (let kind = 27; kind < 34; kind += 1) {
        const slot = counts[kind];
        if (slot === undefined) {
          throw new Error(`Missing tile count: ${kind}`);
        }
        const free = Number(slot) - (kind === pairKind ? 2 : 0);
        if (free % 3 !== 0) return false;
      }
      return true;
    }
    const from = suit * 9;
    // Sequences started one and two ranks below this rank.
    let startedBefore = 0;
    let startedTwoBefore = 0;
    for (let rank = 0; rank < 9; rank += 1) {
      const kind = from + rank;
      const slot = counts[kind];
      if (slot === undefined) {
        throw new Error(`Missing tile count: ${kind}`);
      }
      let free = Number(slot) - startedBefore - startedTwoBefore;
      if (kind === pairKind) free -= 2;
      if (free < 0) return false;
      const starting = free % 3;
      if (starting > 0 && rank > 6) return false;
      startedTwoBefore = startedBefore;
      startedBefore = starting;
    }
    return true;
  }

  /**
   * Generate sequence tile kinds (3 consecutive tiles)
   * @param startKind - Starting TileKind (must be a number tile with rank <= 7)
   * @returns Array of 3 TileKinds [k, k+1, k+2]
   */
  static generateSequenceKinds(
    startKind: TileKind,
  ): [TileKind, TileKind, TileKind] {
    const k = Number(startKind);
    return [
      UdonTypeConverters.toUdonInt(k),
      UdonTypeConverters.toUdonInt(k + 1),
      UdonTypeConverters.toUdonInt(k + 2),
    ];
  }
}
