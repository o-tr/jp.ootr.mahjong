import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCheckContext, YakuHanConfig } from "../types";
import { FirstTurnTsumoYaku } from "./FirstTurnTsumoYaku";

/**
 * Chihou (地和) - Earthly Hand
 * 13 han
 * Non-dealer's first turn tsumo
 */
export class ChihouYaku extends FirstTurnTsumoYaku {
  readonly name = "Chihou";
  readonly japaneseName = "地和";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };

  validateWind(context: YakuCheckContext): boolean {
    return context.wind !== "E";
  }
}
