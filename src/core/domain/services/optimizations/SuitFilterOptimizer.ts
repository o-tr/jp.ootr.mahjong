import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Hand } from "../../value-objects/Hand";
import { Tile } from "../../value-objects/Tile";

/**
 * Utility for optimizing tile search space in hand analysis
 * by filtering tiles based on suits and types present in the hand.
 */
export class SuitFilterOptimizer {
  private static ALL_TILES_CACHE: Tile[] | null = null;

  private static generateAllTiles(): Tile[] {
    if (SuitFilterOptimizer.ALL_TILES_CACHE)
      return SuitFilterOptimizer.ALL_TILES_CACHE;
    const tiles: Tile[] = [];
    for (let i = 0; i < 34; i += 1) {
      tiles.push(Tile.fromKind(UdonTypeConverters.toUdonInt(i)));
    }
    SuitFilterOptimizer.ALL_TILES_CACHE = tiles;
    return tiles;
  }

  /**
   * boolean[4] の添字（m, p, s, 字牌）。範囲に入ることを typeudon は証明できないので、
   * 添字を使う前に明示する。
   */
  private static suitSlot(tile: Tile): number {
    const slot = Number(Tile.suitIndexFromKind(tile.kind));
    if (slot < 0 || slot > 3) {
      throw new Error(`Invalid suit index: ${slot}`);
    }
    return slot;
  }

  /**
   * Get suit indices present in the hand (including melds)
   * Uses boolean[4] flags: [m, p, s, honors]
   */
  static getSuitsInHand(hand: Hand): boolean[] {
    const suits: boolean[] = [false, false, false, false];

    for (const tile of hand.tiles) {
      suits[SuitFilterOptimizer.suitSlot(tile)] = true;
    }

    for (const meld of hand.melds) {
      for (const tile of meld.tiles) {
        suits[SuitFilterOptimizer.suitSlot(tile)] = true;
      }
    }

    return suits;
  }

  /**
   * Get relevant tiles to check for waiting patterns
   * Filters the full tile set to only include tiles from suits present in hand
   */
  static getRelevantWaitTiles(hand: Hand): Tile[] {
    const suits = SuitFilterOptimizer.getSuitsInHand(hand);
    const allTiles = SuitFilterOptimizer.generateAllTiles();

    // If hand is empty or has all suits, return all tiles
    let suitCount = 0;
    for (let i = 0; i < 4; i += 1) {
      if (suits[i]) suitCount += 1;
    }
    if (suitCount === 0 || suitCount === 4) {
      return allTiles;
    }

    const filtered: Tile[] = [];
    for (const tile of allTiles) {
      if (suits[SuitFilterOptimizer.suitSlot(tile)]) {
        filtered.push(tile);
      }
    }
    return filtered;
  }

  /**
   * Get all possible tiles (used when no filtering is applicable)
   */
  static getAllTiles(): Tile[] {
    return SuitFilterOptimizer.generateAllTiles();
  }
}
