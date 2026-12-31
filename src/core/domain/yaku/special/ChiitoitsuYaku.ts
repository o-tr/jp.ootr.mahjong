import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { WinningShapeHelpers } from "../helpers/WinningShapeHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Chiitoitsu (七対子) - Seven Pairs
 * 2 han
 * Seven pairs (special hand pattern)
 */
export class ChiitoitsuYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Chiitoitsu";
  readonly japaneseName = "七対子";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "special";

  check(context: YakuCheckContext): YakuCheckResult {
    return {
      isValid:
        context.winningShape?.chiitoitsu ??
        WinningShapeHelpers.isChiitoitsu(context.hand, context.tileCounts),
    };
  }
}
