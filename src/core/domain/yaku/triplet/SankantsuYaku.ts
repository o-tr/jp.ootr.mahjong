import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { MeldAnalysisHelpers } from "../helpers/MeldAnalysisHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Sankantsu (三槓子) - Three Kans
 * 2 han
 * Three kans (open or closed)
 */
export class SankantsuYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Sankantsu";
  readonly japaneseName = "三槓子";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "triplet";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    const kanCount = MeldAnalysisHelpers.countMeldsByType(hand.melds, "kan");
    return { isValid: kanCount >= 3 };
  }
}
