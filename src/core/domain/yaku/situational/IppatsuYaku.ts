import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuCategory, YakuCheckContext, YakuHanConfig } from "../types";
import { SimpleBooleanYaku } from "./SimpleBooleanYaku";

/**
 * Ippatsu (一発) - One Shot
 * 1 han (menzen only)
 * Win within one turn cycle after riichi declaration
 */
export class IppatsuYaku extends SimpleBooleanYaku {
  readonly name = "Ippatsu";
  readonly japaneseName = "一発";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(0), // Menzen only
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "situational";

  protected isSatisfied(context: YakuCheckContext): boolean {
    return context.isIppatsu;
  }
}
