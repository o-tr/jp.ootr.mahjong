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
 * Daisuushii (大四喜) - Big Four Winds
 * 26 han (double yakuman)
 * All four wind triplets/kans
 */
export class DaisuushiiYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Daisuushii";
  readonly japaneseName = "大四喜";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  getHan(): UdonInt {
    return UdonTypeConverters.toUdonInt(26);
  }

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, tileCounts } = context;

    const { tripletCount } = TileCountingHelpers.countHonorSets(
      hand,
      tileCounts,
      [
        UdonTypeConverters.toUdonInt(27),
        UdonTypeConverters.toUdonInt(28),
        UdonTypeConverters.toUdonInt(29),
        UdonTypeConverters.toUdonInt(30),
      ],
    );

    return { isValid: tripletCount === 4n };
  }
}
