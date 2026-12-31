import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCheckContext, YakuHanConfig } from "../types";
import { WindYaku } from "./WindYaku";

/**
 * Round Wind (場風牌) - Round Wind
 * 1 han
 */
export class RoundWindYaku extends WindYaku {
  readonly name = "Round Wind";
  readonly japaneseName = "場風牌";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(1),
  };

  getWind(context: YakuCheckContext): string {
    return context.roundWind;
  }

  validateWindCondition(context: YakuCheckContext): boolean {
    const { wind, roundWind } = context;
    // Must be different from seat wind
    return roundWind !== undefined && roundWind !== wind;
  }

  getDisplayNamePrefix(): string {
    return "Round Wind";
  }
}
