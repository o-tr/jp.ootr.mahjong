import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Houtei Raoyui (河底撈魚) - Last Tile Discard
 * 1 han
 * Win by ron on the last discard
 */
export class HouteiRaoyuiYaku extends SimpleBooleanYaku {
  readonly name = "Houtei Raoyui";
  readonly japaneseName = "河底撈魚";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isHoutei && !context.isTsumo;
  }
}
