import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Hand } from "../value-objects/Hand";
import { Tile, type TileCounts } from "../value-objects/Tile";
import { TileCountingHelpers } from "./helpers/TileCountingHelpers";
import type {
  IYaku,
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "./types";

/**
 * Abstract base class for all yaku implementations
 */
export abstract class BaseYaku implements IYaku {
  abstract readonly name: string;
  abstract readonly japaneseName: string;
  abstract readonly hanConfig: YakuHanConfig;
  abstract readonly requiresMenzen: boolean;
  abstract readonly category: YakuCategory;

  // True unless a yaku states otherwise: a verdict is only shared between
  // readings of a hand when the yaku has been checked to ignore the reading.
  get dependsOnDecomposition(): boolean {
    return true;
  }

  get isYakuman(): boolean {
    return this.hanConfig.type === "yakuman";
  }

  abstract check(context: YakuCheckContext): YakuCheckResult;

  getHan(isOpen: boolean): UdonInt {
    switch (this.hanConfig.type) {
      case "fixed":
        return this.hanConfig.fixed ?? UdonTypeConverters.toUdonInt(0);
      case "variable":
        return isOpen
          ? (this.hanConfig.open ?? UdonTypeConverters.toUdonInt(0))
          : (this.hanConfig.menzen ?? UdonTypeConverters.toUdonInt(0));
    }
    // The remaining type is "yakuman"; ending the method with it (rather than
    // a case of an exhaustive switch) lets the VRChat port see that every path
    // returns.
    return UdonTypeConverters.toUdonInt(
      13n *
        BigInt(
          this.hanConfig.yakumanMultiplier ?? UdonTypeConverters.toUdonInt(1),
        ),
    );
  }

  getDisplayName(_context: YakuCheckContext): string {
    return this.name;
  }

  /**
   * Helper: count tiles in hand (excluding melds)
   */
  protected countTiles(hand: Hand): TileCounts {
    return TileCountingHelpers.countTiles(hand.tiles);
  }

  /**
   * Helper: check if a specific wind has 3 or more tiles in hand and melds
   * Used by wind-based yaku (SeatWind, RoundWind, DoubleWind)
   */
  protected checkWindCount(
    hand: Hand,
    wind: string | null,
    context: YakuCheckContext,
  ): boolean {
    if (!wind) {
      return false;
    }

    const windKind = Tile.kindFromWind(wind);
    if (windKind === undefined) {
      return false;
    }

    const counts = TileCountingHelpers.countsWithMelds(
      context.tileCounts,
      hand.melds,
    );

    return Number(counts[windKind]) >= 3;
  }
}
