import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Haitei Raoyue (海底撈月) - Last Tile Draw
 * 1 han
 * Win by tsumo on the last tile from the wall
 */
export class HaiteiRaoyueYaku extends SimpleBooleanYaku {
  readonly name = "Haitei Raoyue";
  readonly japaneseName = "海底撈月";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isHaitei && context.isTsumo;
  }
}
