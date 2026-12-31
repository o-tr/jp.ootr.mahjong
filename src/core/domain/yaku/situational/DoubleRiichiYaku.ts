import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Double Riichi (ダブル立直) - Double Ready
 * 2 han
 * Riichi on first turn
 */
export class DoubleRiichiYaku extends SimpleBooleanYaku {
  readonly name = "Double Riichi";
  readonly japaneseName = "ダブル立直";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(2),
    open: UdonTypeConverters.toUdonInt(0), // Menzen only
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isDoubleRiichi;
  }
}
