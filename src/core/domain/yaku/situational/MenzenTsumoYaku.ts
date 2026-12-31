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
 * Menzen Tsumo (門前清自摸和) - Fully Concealed Hand
 * 1 han
 * Win by tsumo with no open melds
 */
export class MenzenTsumoYaku extends BaseYaku {
  readonly name = "Menzen Tsumo";
  readonly japaneseName = "門前清自摸和";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(0), // Menzen only
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "situational";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, isTsumo } = context;

    // Must be tsumo
    if (!isTsumo) {
      return { isValid: false };
    }

    // All melds must be concealed (ankan allowed, but no open melds)
    if (!HandPropertyHelpers.isMenzen(hand)) {
      return { isValid: false };
    }

    return { isValid: true };
  }
}
