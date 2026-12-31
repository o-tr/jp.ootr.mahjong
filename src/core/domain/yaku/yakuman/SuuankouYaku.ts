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
 * Suuankou (四暗刻) - Four Concealed Triplets
 * 13 han (normal) / 26 han (tanki wait)
 * Four concealed triplets
 */
export class SuuankouYaku extends BaseYaku {
  readonly name = "Suuankou";
  readonly japaneseName = "四暗刻";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1), // Will be 2 for tanki wait
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { winTile, isTsumo, decomposition, meldAnalysis } = context;

    // Check if there are any open melds (including minkan which is always open)
    const hasOpenMeld = meldAnalysis.hasOpenMeld;
    if (hasOpenMeld) {
      return { isValid: false };
    }

    if (!decomposition) {
      return { isValid: false };
    }

    // Must be Toitoi (all triplets) - check manually
    if (!MeldAnalysisHelpers.checkToitoi(decomposition)) {
      return { isValid: false };
    }

    // Check for tanki wait (single wait): winTile should be the pair
    // This check is done before checking tsumo, because tanki wait allows ron
    let isTanki = false;
    if (winTile && decomposition && decomposition.waitType === "tanki") {
      isTanki = true;
    }

    // Suuankou requires tsumo (all 4 triplets are concealed)
    // Exception: Tanki wait allows ron (and becomes double yakuman)
    if (!isTsumo) {
      if (isTanki) {
        // Ron on tanki wait: Suuankou (double yakuman)
        return {
          isValid: true,
          han: UdonTypeConverters.toUdonInt(26),
          metadata: { isTanki: true },
        };
      }
      // Ron on other waits (shanpon, etc.): Not suuankou
      return { isValid: false };
    }

    // Tsumo: Suuankou (tanki = double yakuman, others = normal yakuman)
    if (isTanki) {
      return {
        isValid: true,
        han: UdonTypeConverters.toUdonInt(26),
        metadata: { isTanki: true },
      };
    }
    return { isValid: true, han: UdonTypeConverters.toUdonInt(13) };
  }

  getHan(_isOpen: boolean): UdonInt {
    // This will be overridden by the result metadata if tanki wait
    return UdonTypeConverters.toUdonInt(13);
  }
}
