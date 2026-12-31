import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { RuleSet } from "../../config/RuleSet";
import type { Hand } from "../value-objects/Hand";
import type { Tile } from "../value-objects/Tile";
import type { ScoreResult, ScoringService } from "./ScoringService";

export class NagashiManganRules {
  /** Only opponents claiming this river matter, never the seat’s own calls or kita. */
  static qualifiesRiver(
    discards: readonly Tile[],
    unclaimed: boolean,
  ): boolean {
    if (!unclaimed || discards.length === 0) return false;
    for (const tile of discards) {
      if (!tile.isTerminal() && !tile.isHonor()) return false;
    }
    return true;
  }

  /** Each qualifier pays the others and receives one independent mangan tsumo. */
  static score(
    scoring: ScoringService,
    hand: Hand,
    isDealer: boolean,
    honba: UdonInt,
    rules: RuleSet,
  ): ScoreResult {
    return scoring.calculateScore(
      hand,
      {
        isWin: true,
        yaku: ["Nagashi Mangan"],
        han: UdonTypeConverters.toUdonInt(5),
        fu: UdonTypeConverters.toUdonInt(0),
        isYakuman: false,
        isDoubleYakuman: false,
        decomposition: null,
      },
      UdonTypeConverters.toUdonInt(0),
      isDealer,
      true,
      rules.playerCount,
      honba,
      undefined,
      rules,
    );
  }
}
