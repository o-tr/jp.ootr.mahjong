import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { YakuHanConfig } from "../types";
import { TerminalBasedYaku } from "./TerminalBasedYaku";

/**
 * Junchan (純全帯么九) - Fully Outside Hand
 * 3 han (menzen) / 2 han (open)
 * All sets and the pair must contain at least one terminal (1 or 9), no honors allowed.
 */
export class JunchanYaku extends TerminalBasedYaku {
  readonly name = "Junchan";
  readonly japaneseName = "純全帯么九";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(3),
    open: UdonTypeConverters.toUdonInt(2),
  };
  readonly allowHonors = false;
}
