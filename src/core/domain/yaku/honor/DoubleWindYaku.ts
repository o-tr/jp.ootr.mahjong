import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCheckContext, YakuHanConfig } from "../types";
import { WindYaku } from "./WindYaku";

/**
 * Double Wind (連風牌) - Double Wind
 * 2 han
 * Requires a triplet/kan of the wind that matches both seat wind and round wind
 */
export class DoubleWindYaku extends WindYaku {
  readonly name = "Double Wind";
  readonly japaneseName = "連風牌";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };

  getWind(context: YakuCheckContext): string | null {
    const { wind, roundWind } = context;
    // Must be the same (seat wind === round wind)
    if (wind && roundWind && wind === roundWind) {
      return wind;
    }
    return null;
  }

  validateWindCondition(context: YakuCheckContext): boolean {
    const { wind, roundWind } = context;
    // Must be the same (seat wind === round wind)
    return wind !== undefined && roundWind !== undefined && wind === roundWind;
  }

  getDisplayNamePrefix(): string {
    return "Double Wind";
  }
}
