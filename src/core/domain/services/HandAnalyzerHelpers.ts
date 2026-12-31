import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { Hand } from "../value-objects/Hand";
import type { Tile, TileCounts } from "../value-objects/Tile";
import { TileCountingHelpers } from "../yaku/helpers/TileCountingHelpers";
import { SuitFilterOptimizer } from "./optimizations/SuitFilterOptimizer";

export class HandAnalyzerHelpers {
  countTilesWithRedNormalization(tiles: readonly Tile[]): TileCounts {
    return TileCountingHelpers.countTilesWithRedNormalization(tiles);
  }

  getNumericRank(tile: Tile): UdonInt {
    return TileCountingHelpers.getNumericRank(tile);
  }

  getRelevantWaitTiles(hand: Hand): Tile[] {
    return SuitFilterOptimizer.getRelevantWaitTiles(hand);
  }
}
