import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Chankan (槍槓) - Robbing a Kan
 * 1 han
 * Win by robbing opponent's added kan (kakan)
 */
export class ChankanYaku extends SimpleBooleanYaku {
  readonly name = "Chankan";
  readonly japaneseName = "槍槓";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isChankan;
  }
}
