import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Riichi (立直) - Ready Hand Declaration
 * 1 han (menzen only)
 */
export class RiichiYaku extends BaseYaku {
  readonly name = "Riichi";
  readonly japaneseName = "立直";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(0), // Menzen only
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "situational";

  check(context: YakuCheckContext): YakuCheckResult {
    const { isRiichi, isDoubleRiichi } = context;

    // Must be declared riichi (but not double riichi, which is separate)
    if (!isRiichi || isDoubleRiichi) {
      return { isValid: false };
    }

    return { isValid: true };
  }
}
