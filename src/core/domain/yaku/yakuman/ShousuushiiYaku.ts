import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { TileCountingHelpers } from "../helpers/TileCountingHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Shousuushii (小四喜) - Little Four Winds
 * 13 han
 * Three wind triplets/kans + one wind pair
 */
export class ShousuushiiYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Shousuushii";
  readonly japaneseName = "小四喜";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  getHan(): UdonInt {
    return UdonTypeConverters.toUdonInt(13);
  }

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, tileCounts } = context;

    const { tripletCount, pairCount } = TileCountingHelpers.countHonorSets(
      hand,
      tileCounts,
      [
        UdonTypeConverters.toUdonInt(27),
        UdonTypeConverters.toUdonInt(28),
        UdonTypeConverters.toUdonInt(29),
        UdonTypeConverters.toUdonInt(30),
      ],
    );

    return { isValid: tripletCount === 3n && pairCount === 1n };
  }
}
