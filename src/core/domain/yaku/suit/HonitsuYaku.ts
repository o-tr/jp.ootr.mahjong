import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuHanConfig } from "../types";
import { SuitBasedYaku } from "./SuitBasedYaku";

/**
 * Honitsu (混一色) - Half Flush
 * 3 han (menzen) / 2 han (open)
 * Tiles from one suit + Honors
 */
export class HonitsuYaku extends SuitBasedYaku {
  readonly name = "Honitsu";
  readonly japaneseName = "混一色";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(3),
    open: UdonTypeConverters.toUdonInt(2),
  };
  readonly allowHonors = true;
}
