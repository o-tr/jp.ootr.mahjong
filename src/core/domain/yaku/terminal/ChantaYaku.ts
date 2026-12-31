import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuHanConfig } from "../types";
import { TerminalBasedYaku } from "./TerminalBasedYaku";

/**
 * Chanta (混全帯么九) - Half Outside Hand
 * 2 han (menzen) / 1 han (open)
 * All sets and the pair must contain at least one terminal (1 or 9) or honor tile.
 */
export class ChantaYaku extends TerminalBasedYaku {
  readonly name = "Chanta";
  readonly japaneseName = "混全帯么九";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(2),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly allowHonors = true;
}
