import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuHanConfig } from "../types";
import { SuitBasedYaku } from "./SuitBasedYaku";

/**
 * Chinitsu (清一色) - Full Flush
 * 6 han (menzen) / 5 han (open)
 * Tiles from one suit only (No honors)
 */
export class ChinitsuYaku extends SuitBasedYaku {
  readonly name = "Chinitsu";
  readonly japaneseName = "清一色";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(6),
    open: UdonTypeConverters.toUdonInt(5),
  };
  readonly allowHonors = false;
}
