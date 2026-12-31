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
 * Toitoi (対々和) - All Triplets
 * 2 han
 * All 4 melds are triplets/kans
 */
export class ToitoiYaku extends BaseYaku {
  readonly name = "Toitoi";
  readonly japaneseName = "対々和";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "triplet";

  check(context: YakuCheckContext): YakuCheckResult {
    const { decomposition } = context;
    if (!decomposition) {
      return { isValid: false };
    }
    return {
      isValid: MeldAnalysisHelpers.checkToitoi(decomposition),
    };
  }
}
