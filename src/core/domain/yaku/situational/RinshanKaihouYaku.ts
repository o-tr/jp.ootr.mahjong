import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Rinshan Kaihou (嶺上開花) - After a Kan
 * 1 han
 * Win on replacement tile after declaring kan
 */
export class RinshanKaihouYaku extends SimpleBooleanYaku {
  readonly name = "Rinshan Kaihou";
  readonly japaneseName = "嶺上開花";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isRinshan;
  }
}
