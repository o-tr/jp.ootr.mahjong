import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Chinroutou (清老頭) - All Terminals
 * 13 han
 * All tiles are terminals (1/9, no honors)
 */
export class ChinroutouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Chinroutou";
  readonly japaneseName = "清老頭";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    for (const t of hand.tiles) {
      if (!t.isTerminal()) {
        return { isValid: false };
      }
    }
    for (const meld of hand.melds) {
      // A chi always contains a non-terminal, so every tile is checked.
      for (const t of meld.tiles) {
        if (!t.isTerminal()) {
          return { isValid: false };
        }
      }
    }
    return { isValid: true };
  }
}
