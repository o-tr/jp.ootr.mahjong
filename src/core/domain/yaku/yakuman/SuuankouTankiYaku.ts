import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";
import { SuuankouYaku } from "./SuuankouYaku";

/**
 * Suuankou Tanki (四暗刻単騎) - Four Concealed Triplets Single Wait
 * 26 han (double yakuman)
 * Four concealed triplets with single wait
 */
export class SuuankouTankiYaku extends BaseYaku {
  readonly name = "Suuankou Tanki";
  readonly japaneseName = "四暗刻単騎";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const suuankouYaku = new SuuankouYaku();
    const result = suuankouYaku.check(context);
    if (!result.isValid) {
      return { isValid: false };
    }

    // Check if it's tanki wait
    if (result.metadata?.isTanki) {
      return { isValid: true };
    }

    return { isValid: false };
  }
}
