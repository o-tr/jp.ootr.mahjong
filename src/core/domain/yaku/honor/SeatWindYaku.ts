import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCheckContext, YakuHanConfig } from "../types";
import { WindYaku } from "./WindYaku";

/**
 * Seat Wind (自風牌) - Player's Seat Wind
 * 1 han
 * Requires a triplet/kan of the player's seat wind
 */
export class SeatWindYaku extends WindYaku {
  readonly name = "Seat Wind";
  readonly japaneseName = "自風牌";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(1),
  };

  getWind(context: YakuCheckContext): string {
    return context.wind;
  }

  validateWindCondition(context: YakuCheckContext): boolean {
    const { wind, roundWind } = context;
    // Must be different from round wind
    return wind !== undefined && wind !== roundWind;
  }

  getDisplayNamePrefix(): string {
    return "Seat Wind";
  }
}
