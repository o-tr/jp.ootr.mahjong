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
 * Shousangen (小三元) - Little Three Dragons
 * 2 han
 * 2 dragon triplets + 1 dragon pair
 */
export class ShousangenYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Shousangen";
  readonly japaneseName = "小三元";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "triplet";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, tileCounts } = context;

    // Little Three Dragons: 2 dragon triplets + 1 dragon pair
    const { tripletCount, pairCount } = TileCountingHelpers.countHonorSets(
      hand,
      tileCounts,
      [
        UdonTypeConverters.toUdonInt(31),
        UdonTypeConverters.toUdonInt(32),
        UdonTypeConverters.toUdonInt(33),
      ],
    );

    return { isValid: tripletCount === 2n && pairCount === 1n };
  }
}
