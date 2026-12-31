import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { RuleSet } from "../../config/RuleSet";
import { isScoreInRange } from "../value-objects/ScoreAmount";
import {
  DiscardResponseArbitration,
  type RonDecision,
  type RonPolicy,
} from "./DiscardResponseArbitration";
import { MatchRules } from "./MatchRules";

import { type PaoLiability, PaoSettlement } from "./PaoSettlement";

export type ScoredRonClaim = {
  seat: UdonInt;
  liability?: PaoLiability;
  /** ScoringService.payment.ron, computed with the same RuleSet identity and honba. */
  paymentIncludingHonba: number;
};

type RonAward = {
  seat: UdonInt;
  /** Gross hand payment with this winner's honba, before deposits or netting other claims. */
  payment: number;
};

export type RonSettlementResult = {
  decision: RonDecision;
  /** The transfers by winning seat, in distance order. Pao splits fund the award separately. */
  awards: readonly RonAward[];
  deltas: number[];
  /** A dealer win continues the round; abortive-draw continuation is a separate rule. */
  dealerWon: boolean;
  depositsTaken: boolean;
};

/** Settles authorized ron, assigning deposits and honba only to the closest winner. The caller supplies authorized, independently scored claims. */
export class RonSettlement {
  static resolve(
    rules: RuleSet,
    claims: readonly ScoredRonClaim[],
    discarder: UdonInt,
    dealer: UdonInt,
    honba: UdonInt,
    sticks: UdonInt,
    policy: RonPolicy,
  ): RonSettlementResult {
    const count = Number(rules.playerCount);
    if (
      discarder < 0n ||
      discarder >= rules.playerCount ||
      dealer < 0n ||
      dealer >= rules.playerCount ||
      honba < 0n ||
      sticks < 0n
    )
      throw new Error("Invalid ron settlement inputs");

    const honbaPoints = Number(honba) * Number(rules.honbaPointsPerStick);
    const seats: UdonInt[] = [];
    for (const claim of claims) {
      if (
        DiscardResponseArbitration.callPriority(
          "ron",
          claim.seat,
          discarder,
          rules.playerCount,
        ) === 0 ||
        seats.includes(claim.seat) ||
        claim.paymentIncludingHonba <= honbaPoints
      )
        throw new Error("Invalid scored ron claim");
      seats.push(claim.seat);
    }
    const decision = DiscardResponseArbitration.resolveRon(
      seats,
      discarder,
      rules.playerCount,
      policy,
    );

    const closest = decision.winningSeats[0];
    const depositsTaken = closest !== undefined;
    const deposit = depositsTaken
      ? MatchRules.depositPoints(rules, Number(sticks))
      : 0;
    if (!isScoreInRange(deposit))
      throw new Error("Ron deposit exceeds score range");
    // A responsible player can also be another winner. Add complete signed
    // transfers rather than overwriting a winner with the payer's debit.
    const totals: number[] = [];
    const awards: RonAward[] = [];
    for (let i = 0; i < count; i++) totals.push(0);
    for (const seat of decision.winningSeats) {
      const claim = claims.find((candidate) => candidate.seat === seat);
      if (claim === undefined) throw new Error("Missing scored ron claim");
      const nearest = seat === closest;
      const payment = claim.paymentIncludingHonba - (nearest ? 0 : honbaPoints);
      if (!isScoreInRange(payment))
        throw new Error("Ron delta exceeds score range");
      awards.push({ seat, payment });
      const liable = claim.liability;
      const shares =
        liable === undefined
          ? null
          : PaoSettlement.deltas(
              rules,
              { points: payment, payment: { type: "ron", ron: payment } },
              liable,
              claim.seat,
              dealer,
              discarder,
              nearest ? honba : UdonTypeConverters.toUdonInt(0),
            );
      for (let i = 0; i < totals.length; i++) {
        const seat = UdonTypeConverters.toUdonInt(i);
        let delta = 0;
        if (shares !== null) {
          const share = shares[i];
          if (share === undefined) throw new Error("Missing ron share");
          delta = share;
        } else if (seat === claim.seat) delta = payment;
        else if (seat === discarder) delta = -payment;
        if (nearest && seat === claim.seat) delta += deposit;
        const total = totals[i];
        if (total === undefined) throw new Error("Missing ron total");
        totals[i] = total + delta;
      }
    }
    for (const total of totals) {
      if (!isScoreInRange(total))
        throw new Error("Ron delta exceeds score range");
    }
    return {
      decision,
      awards,
      deltas: totals,
      dealerWon: decision.winningSeats.includes(dealer),
      depositsTaken,
    };
  }
}
