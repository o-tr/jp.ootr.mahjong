import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { MatchSettlement } from "../../domain/services/MatchRules";
import type { RoundResultDisplayData } from "../ports/IUIRenderer";

/** Apply the authoritative settlement to one unpublished result, in seat order. */
export class FinalMatchResultDisplay {
  static apply(
    display: RoundResultDisplayData,
    settlement: MatchSettlement,
  ): void {
    display.matchEnded = true;
    let seat = 0;
    for (const change of display.scoreChanges) {
      const rank = settlement.ranks[seat];
      const score = settlement.scores[seat];
      if (rank === undefined || score === undefined)
        throw new Error("Missing terminal settlement seat");
      change.newScore = UdonTypeConverters.toUdonInt(score);
      change.delta = UdonTypeConverters.toUdonInt(
        change.newScore - change.oldScore,
      );
      change.finalRank = rank;
      seat += 1;
    }
  }
}
