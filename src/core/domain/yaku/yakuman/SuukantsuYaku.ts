import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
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
 * Suukantsu (四槓子) - Four Kans
 * 13 han
 * Four kans (open or closed)
 */
export class SuukantsuYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Suukantsu";
  readonly japaneseName = "四槓子";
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
    const { hand } = context;

    const kanCount = MeldAnalysisHelpers.countMeldsByType(hand.melds, "kan");
    return { isValid: kanCount === 4 };
  }
}
