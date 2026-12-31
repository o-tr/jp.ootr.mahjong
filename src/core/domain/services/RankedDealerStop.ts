import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import {
  type RankedRuleIdentity,
  resolveRankedRuleProfile,
} from "../../config/RuleProfileCatalog";
import type { GameLength } from "../value-objects/GameLength";
import { isScoreInRange } from "../value-objects/ScoreAmount";
import { MatchRules, type RoundPosition } from "./MatchRules";

export type DealerStopEvidence = {
  readonly kind: "ordinary-win" | "exhaustive-tenpai";
  /** Seat index in initial match order, not a display name or current wind. */
  readonly seat: UdonInt;
};

/** A current, completed hand after its own payments, before final deposits. */
export type CompletedHandForMatchEnd = {
  readonly ruleIdentity: RankedRuleIdentity;
  readonly length: GameLength;
  readonly position: RoundPosition;
  readonly dealerEvidence: DealerStopEvidence | null;
  readonly handScores: readonly number[];
  /** Seat to its preceding-lobby seat for equal scores; omitted means identity. */
  readonly initialSeats?: readonly UdonInt[];
};

/**
 * Spec-only scheduled-last-hand stop. Not a ranked profile activation or a
 * replacement for the ordinary bankruptcy, extension, or deposit policies.
 */
export function selectRankedDealerStop(
  completed: CompletedHandForMatchEnd,
): "agari-yame" | "tenpai-yame" | null {
  const {
    ruleIdentity,
    length,
    position,
    dealerEvidence,
    handScores,
    initialSeats,
  } = completed;
  const profile = resolveRankedRuleProfile(ruleIdentity);
  if (handScores.length !== profile.seats)
    throw new Error("Wrong seat count for a completed ranked hand");
  let bankrupt = false;
  for (const score of handScores) {
    if (!isScoreInRange(score)) throw new Error("Invalid post-hand score");
    if (score < 0) bankrupt = true;
  }
  // The normal bankruptcy rule takes precedence over either dealer stop.
  if (bankrupt) return null;
  return MatchRules.dealerStopReason(
    profile,
    profile.terminationTargetPoints,
    length,
    position,
    dealerEvidence,
    handScores,
    initialSeats,
  );
}
