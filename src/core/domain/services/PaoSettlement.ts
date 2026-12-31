import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { RuleSet } from "../../config/RuleSet";
import { clampScore, isScoreInRange } from "../value-objects/ScoreAmount";
import { MatchRules } from "./MatchRules";
import type { PaoKind } from "./PaoTrigger";
import type { ScoredPayment, ScoreResult } from "./ScoringService";

/** A verified call's payer and an authorized, already-scored component. */
export type PaoLiability = {
  readonly kind: PaoKind;
  readonly responsible: UdonInt;
  /** Exactly this component, with no honba. Includes both units of double daisuushi. */
  readonly component: ScoredPayment;
};

/**
 * Reassign an authorized call liability within one already-scored win.
 * The caller has selected the winner(s) and this winner's applicable honba,
 * and scored the full win and its component under the same payer geometry.
 * Deposits and multiple-win arbitration are intentionally outside this helper.
 */
export class PaoSettlement {
  /** Both live paths pool tsumo and simultaneous nagashi payments here.
   * Preserve compatibility sanma's scored total, including its missing payer. */
  static addSelfDraw(
    previous: readonly number[],
    rules: RuleSet,
    score: ScoreResult,
    winner: UdonInt,
    dealer: UdonInt,
    honba: UdonInt,
    liability: PaoLiability | undefined,
  ): number[] {
    if (
      score.payment.type !== "tsumo" ||
      previous.length !== Number(rules.playerCount)
    )
      throw new Error("Invalid tsumo settlement");
    const shares =
      liability === undefined
        ? null
        : PaoSettlement.deltas(
            rules,
            { points: score.points, payment: score.payment },
            liability,
            winner,
            dealer,
            null,
            honba,
            "preserve-scored-total",
          );
    const totals: number[] = [];
    let index = 0;
    for (const value of previous) {
      const delta =
        shares === null
          ? MatchRules.winDelta(
              score,
              winner,
              dealer,
              UdonTypeConverters.toUdonInt(index),
              null,
            )
          : shares[index];
      if (delta === undefined) throw new Error("Missing tsumo share");
      totals.push(clampScore(value + delta));
      index++;
    }
    return totals;
  }

  static deltas(
    rules: RuleSet,
    score: ScoredPayment,
    liability: PaoLiability,
    winner: UdonInt,
    dealer: UdonInt,
    discarder: UdonInt | null,
    honba: UdonInt,
    sanmaTsumo?: "preserve-scored-total",
  ): number[] {
    const count = rules.playerCount;
    const payer = liability.responsible;
    if (
      (count !== 3n && count !== 4n) ||
      !PaoSettlement.validSeat(winner, count) ||
      !PaoSettlement.validSeat(dealer, count) ||
      !PaoSettlement.validSeat(payer, count) ||
      payer === winner ||
      (discarder !== null &&
        (!PaoSettlement.validSeat(discarder, count) || discarder === winner)) ||
      honba < 0n
    ) {
      throw new Error("Invalid pao settlement inputs");
    }
    if (
      count === 3n &&
      discarder === null &&
      sanmaTsumo !== "preserve-scored-total"
    ) {
      throw new Error("Sanma pao tsumo requires an explicit settlement policy");
    }

    const fullTotal = score.points;
    const liableTotal = liability.component.points;
    const perPayerHonba =
      Number(honba) *
      Number(
        discarder === null
          ? rules.honbaPerTsumoPayer
          : rules.honbaPointsPerStick,
      );
    const honbaTotal =
      perPayerHonba * (discarder === null ? Number(count) - 1 : 1);
    if (liableTotal <= 0 || fullTotal < liableTotal + honbaTotal) {
      throw new Error("Invalid pao component total");
    }
    if (discarder !== null && discarder !== payer && liableTotal % 2 !== 0) {
      throw new Error("Pao ron component cannot be split evenly");
    }

    // Remove each ordinary player's share of this component and honba, not
    // any unrelated part of the hand. Then allocate the removed amounts.
    const deltas: number[] = [];
    let sum = 0;
    let removed = 0;
    for (let i = 0; i < Number(count); i++) {
      const seat = UdonTypeConverters.toUdonInt(i);
      const ordinary = MatchRules.paymentDelta(
        score.points,
        score.payment,
        winner,
        dealer,
        seat,
        discarder,
      );
      const component = MatchRules.paymentDelta(
        liability.component.points,
        liability.component.payment,
        winner,
        dealer,
        seat,
        discarder,
      );
      let delta = ordinary;
      if (seat === winner) {
        if (ordinary !== fullTotal || component !== liableTotal) {
          throw new Error("Pao score totals disagree with payments");
        }
      } else {
        const honbaShare =
          discarder === null || seat === discarder ? perPayerHonba : 0;
        const fromSeat = -component + honbaShare;
        if (component > 0 || ordinary > 0 || fromSeat > -ordinary) {
          throw new Error("Pao component exceeds the scored debit");
        }
        removed += fromSeat;
        delta += fromSeat;
        const split = discarder !== null && discarder !== payer;
        if (seat === payer)
          delta -= (split ? liableTotal / 2 : liableTotal) + honbaTotal;
        else if (split && seat === discarder) delta -= liableTotal / 2;
      }
      if (!isScoreInRange(delta))
        throw new Error("Pao delta exceeds score range");
      deltas.push(delta);
      sum += delta;
    }
    if (removed !== liableTotal + honbaTotal || sum !== 0) {
      throw new Error("Pao settlement does not conserve points");
    }
    return deltas;
  }

  private static validSeat(seat: UdonInt, count: UdonInt): boolean {
    return seat >= 0n && seat < count;
  }
}
