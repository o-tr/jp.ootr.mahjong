import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { Hand } from "../../value-objects/Hand";
import { Tile } from "../../value-objects/Tile";

export class HandPropertyHelpers {
  /**
   * Identify the suit index of the hand (first non-honor suit found)
   * Returns 0 (m), 1 (p), 2 (s), or null if no suited tiles
   */
  static identifyHandSuit(hand: Hand): UdonInt | null {
    for (const t of hand.tiles) {
      if (!t.isHonor()) return Tile.suitIndexFromKind(t.kind);
    }

    for (const meld of hand.melds) {
      for (const t of meld.tiles) {
        if (!t.isHonor()) return Tile.suitIndexFromKind(t.kind);
      }
    }

    return null;
  }

  /**
   * Get all tiles from hand and melds as a flat array
   */
  static getAllTiles(hand: Hand): Tile[] {
    const allTiles = [...hand.tiles];
    for (const meld of hand.melds) {
      for (const tile of meld.tiles) {
        allTiles.push(tile);
      }
    }
    return allTiles;
  }

  /**
   * Check if hand is menzen (no open melds)
   */
  static isMenzen(hand: Hand): boolean {
    for (const meld of hand.melds) {
      if (meld.isOpen) {
        return false;
      }
    }
    return true;
  }

  /**
   * Check if all tiles are terminals and honors
   */
  static isAllTerminalsAndHonors(hand: Hand): boolean {
    const allTiles = HandPropertyHelpers.getAllTiles(hand);
    for (const tile of allTiles) {
      if (!tile.isTerminal() && !tile.isHonor()) {
        return false;
      }
    }
    return true;
  }
}
