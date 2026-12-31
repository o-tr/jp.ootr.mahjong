import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCheckContext, YakuHanConfig } from "../types";
import { FirstTurnTsumoYaku } from "./FirstTurnTsumoYaku";

/**
 * Tenhou (天和) - Heavenly Hand
 * 13 han
 * Dealer's first turn tsumo
 */
export class TenhouYaku extends FirstTurnTsumoYaku {
  readonly name = "Tenhou";
  readonly japaneseName = "天和";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };

  validateWind(context: YakuCheckContext): boolean {
    return context.wind === "E";
  }
}
