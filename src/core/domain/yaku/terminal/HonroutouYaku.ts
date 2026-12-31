import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { HandPropertyHelpers } from "../helpers/HandPropertyHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Honroutou (混老頭) - All Terminals and Honors
 * 2 han
 * All tiles are terminals (1/9) or honors
 */
export class HonroutouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Honroutou";
  readonly japaneseName = "混老頭";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "terminal";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    // Honroutou: All tiles are terminals (1/9) or honors
    return { isValid: HandPropertyHelpers.isAllTerminalsAndHonors(hand) };
  }
}
