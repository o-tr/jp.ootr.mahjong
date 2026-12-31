import type { Hand } from "../../value-objects/Hand";
import type { Tile, TileCounts } from "../../value-objects/Tile";

const ORPHAN_KINDS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

/** Special winning shapes share the same normalized counts as standard form. */
export class WinningShapeHelpers {
  static hasWinningTile(hand: Hand, winTile: Tile): boolean {
    for (const tile of hand.tiles) {
      if (tile.equals(winTile)) return true;
    }
    return false;
  }

  static isChiitoitsu(hand: Hand, counts: TileCounts): boolean {
    if (hand.tiles.length !== 14 || hand.melds.length !== 0) return false;
    let pairs = 0;
    for (let i = 0; i < 34; i += 1) {
      const count = Number(counts[i]);
      if (count === 0) continue;
      if (count !== 2) return false;
      pairs += 1;
    }
    return pairs === 7;
  }

  static isKokushi(hand: Hand, counts: TileCounts): boolean {
    if (hand.tiles.length !== 14 || hand.melds.length !== 0) return false;
    let pairs = 0;
    for (const kind of ORPHAN_KINDS) {
      const count = Number(counts[kind]);
      if (count === 2) pairs += 1;
      else if (count !== 1) return false;
    }
    // Thirteen distinct orphans plus exactly one duplicate, not an unrelated tile.
    return pairs === 1;
  }
}
