import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import type { RuleSet } from "../../config/RuleSet";
import { GameLength } from "../value-objects/GameLength";
import {
  clampScore,
  isScoreInRange,
  MAX_SCORE,
  MIN_SCORE,
} from "../value-objects/ScoreAmount";
import { isSeatPermutation } from "../value-objects/SeatOrder";
import type { DealerStopEvidence } from "./RankedDealerStop";
import type { RoundedPayment, ScoreResult } from "./ScoringService";

export type RoundPosition = {
  wind: Wind;
  round: UdonInt;
  dealer: UdonInt;
};

/** Counters carried to an ordinary next hand, after an authorized outcome. */
export type RoundCarry = {
  honba: UdonInt;
  riichiSticks: UdonInt;
};

/** Final raw scores and ranks in original seat order, independent of UI. */
export type MatchSettlement = {
  reason: string;
  scores: number[];
  ranks: number[];
};

/** Pure rule decisions over normalized inputs, independent of transport and UI. */
export class MatchRules {
  static canRiichi(
    rules: RuleSet,
    score: UdonInt,
    riichi: boolean,
    closed: boolean,
    remaining: UdonInt,
  ): boolean {
    return (
      !riichi &&
      closed &&
      score >= rules.riichiStickPoints &&
      remaining >= rules.playerCount
    );
  }

  static canChi(rules: RuleSet, seat: UdonInt, source: UdonInt): boolean {
    return (
      rules.allowChi &&
      Number(seat) === (Number(source) + 1) % Number(rules.playerCount)
    );
  }

  static canKita(
    rules: RuleSet,
    riichi: boolean,
    drawnNorth: boolean,
    heldNorth: boolean,
    hasDraw: boolean,
    canReplace: boolean,
  ): boolean {
    return (
      rules.allowKita &&
      hasDraw &&
      canReplace &&
      (drawnNorth || (!riichi && heldNorth))
    );
  }

  static tenpaiDeltas(rules: RuleSet, flags: readonly boolean[]): UdonInt[] {
    if (flags.length !== Number(rules.playerCount))
      throw new Error("Tenpai flags must match seats");
    let ready = 0;
    for (const flag of flags) if (flag) ready += 1;
    const notReady = flags.length - ready;
    const deltas: UdonInt[] = [];
    const total = Number(rules.tenpaiPayment);
    for (const flag of flags) {
      let delta = 0;
      if (ready > 0 && notReady > 0) {
        delta = flag ? total / ready : -total / notReady;
      }
      deltas.push(UdonTypeConverters.toUdonInt(delta));
    }
    return deltas;
  }

  /** Ordinary ron/tsumo settlement, before responsibility payments and deposits. */
  static winDelta(
    score: ScoreResult,
    winner: UdonInt,
    dealer: UdonInt,
    seat: UdonInt,
    loser: UdonInt | null,
  ): number {
    return MatchRules.paymentDelta(
      score.points,
      score.payment,
      winner,
      dealer,
      seat,
      loser,
    );
  }

  /** A rounded ordinary payment needs no hypothetical hand or yaku breakdown. */
  static paymentDelta(
    points: number,
    payment: RoundedPayment,
    winner: UdonInt,
    dealer: UdonInt,
    seat: UdonInt,
    loser: UdonInt | null,
  ): number {
    if (loser !== null) {
      if (winner === loser || payment.type !== "ron")
        throw new Error("Invalid ron settlement");
      if (seat === winner) return payment.ron;
      if (seat === loser) return clampScore(-payment.ron);
      return 0;
    }
    if (payment.type !== "tsumo") throw new Error("Invalid tsumo settlement");
    if (seat === winner) return points;
    const share =
      winner !== dealer && seat === dealer
        ? payment.tsumo.dealer
        : payment.tsumo.nonDealer;
    return clampScore(-share);
  }

  static depositPoints(rules: RuleSet, sticks: number): number {
    return sticks * Number(rules.riichiStickPoints);
  }

  /** A repeat or a draw adds a honba; only a taken pot clears the sticks. */
  static nextCarry(
    honba: UdonInt,
    riichiSticks: UdonInt,
    dealerContinues: boolean,
    isDraw: boolean,
    riichiSticksTaken: boolean,
  ): RoundCarry {
    return {
      honba:
        dealerContinues || isDraw
          ? UdonTypeConverters.toUdonInt(honba + 1n)
          : UdonTypeConverters.toUdonInt(0),
      riichiSticks: MatchRules.remainingSticks(riichiSticks, riichiSticksTaken),
    };
  }

  private static remainingSticks(sticks: UdonInt, taken: boolean): UdonInt {
    return taken ? UdonTypeConverters.toUdonInt(0) : sticks;
  }

  static nextPosition(
    rules: RuleSet,
    wind: Wind,
    round: UdonInt,
    dealer: UdonInt,
    continues: boolean,
  ): RoundPosition {
    if (continues) return { wind, round, dealer };
    const nextDealer = UdonTypeConverters.toUdonInt(
      (Number(dealer) + 1) % Number(rules.playerCount),
    );
    let nextRound = UdonTypeConverters.toUdonInt(round + 1n);
    let nextWind: Wind = wind;
    if (nextRound > rules.playerCount) {
      if (wind === "E") nextWind = "S";
      else if (wind === "S") nextWind = "W";
      else if (wind === "W") nextWind = "N";
      if (nextWind !== wind) nextRound = 1n as UdonInt;
    }
    return { wind: nextWind, round: nextRound, dealer: nextDealer };
  }

  static inExtension(length: GameLength, wind: Wind): boolean {
    const scheduledLastWind: Wind = length === GameLength.Tonpuusen ? "E" : "S";
    return (
      MatchRules.windNumber(wind) > MatchRules.windNumber(scheduledLastWind)
    );
  }

  static beyondLastWind(
    rules: RuleSet,
    length: GameLength,
    wind: Wind,
  ): boolean {
    const lastPlayableWind: Wind =
      length === GameLength.Tonpuusen
        ? rules.tonpuusenLastWind
        : rules.hanchanLastWind;
    return (
      MatchRules.windNumber(wind) > MatchRules.windNumber(lastPlayableWind)
    );
  }

  static endReason(
    rules: RuleSet,
    length: GameLength,
    nextWind: Wind,
    scores: readonly number[],
  ): string | null {
    const target = Number(rules.terminationTargetPoints);
    let reached = false;
    for (const score of scores) {
      if (score < 0) return "Tobi";
      if (score >= target) reached = true;
    }
    if (MatchRules.beyondLastWind(rules, length, nextWind))
      return "Max Round Reached";
    if (MatchRules.inExtension(length, nextWind) && reached)
      return "Target Reached";
    return null;
  }

  private static windNumber(wind: Wind): number {
    if (wind === "E") return 0;
    if (wind === "S") return 1;
    if (wind === "W") return 2;
    return 3;
  }

  /** Shared by playable and ranked policies, after bankruptcy, before any residual award. */
  static dealerStopReason(
    policy: { readonly agariYame: boolean; readonly tenpaiYame: boolean },
    target: number,
    length: GameLength,
    position: RoundPosition,
    dealerEvidence: DealerStopEvidence | null,
    handScores: readonly number[],
    initialSeats?: readonly UdonInt[],
  ): "agari-yame" | "tenpai-yame" | null {
    const finalWind = length === GameLength.Tonpuusen ? "E" : "S";
    if (
      (length !== GameLength.Tonpuusen && length !== GameLength.Hanchan) ||
      position.wind !== finalWind ||
      Number(position.round) !== handScores.length ||
      dealerEvidence === null ||
      dealerEvidence.seat !== position.dealer
    )
      return null;
    const dealer = Number(position.dealer);
    const points = handScores[dealer];
    if (
      points === undefined ||
      points < target ||
      MatchRules.rank(handScores, dealer, initialSeats) !== 1
    )
      return null;
    if (dealerEvidence.kind === "ordinary-win" && policy.agariYame)
      return "agari-yame";
    if (dealerEvidence.kind === "exhaustive-tenpai" && policy.tenpaiYame)
      return "tenpai-yame";
    return null;
  }

  /** Judge the position after renchan or rotation, with only the unclaimed pot. */
  static settleCompletedHand(
    rules: RuleSet,
    length: GameLength,
    position: RoundPosition,
    dealerContinues: boolean,
    handScores: readonly number[],
    riichiSticks: UdonInt,
    riichiSticksTaken: boolean,
    initialSeats?: readonly UdonInt[],
    dealerEvidence: DealerStopEvidence | null = null,
  ): MatchSettlement | null {
    const next = MatchRules.nextPosition(
      rules,
      position.wind,
      position.round,
      position.dealer,
      dealerContinues,
    );
    return MatchRules.settleMatch(
      rules,
      length,
      next.wind,
      handScores,
      Number(MatchRules.remainingSticks(riichiSticks, riichiSticksTaken)),
      initialSeats,
      dealerContinues && dealerEvidence !== null
        ? { position, evidence: dealerEvidence }
        : null,
    );
  }

  /** Decide from hand scores first; only then allocate any remaining table pot. */
  static settleMatch(
    rules: RuleSet,
    length: GameLength,
    nextWind: Wind,
    scores: readonly number[],
    sticks: number,
    initialSeats?: readonly UdonInt[],
    repeat: {
      position: RoundPosition;
      evidence: DealerStopEvidence;
    } | null = null,
  ): MatchSettlement | null {
    if (
      scores.length !== Number(rules.playerCount) ||
      !isScoreInRange(sticks) ||
      sticks < 0
    ) {
      throw new Error("Invalid terminal settlement inputs");
    }
    for (const score of scores) {
      if (!isScoreInRange(score))
        throw new Error("Invalid terminal settlement inputs");
    }
    let reason = MatchRules.endReason(rules, length, nextWind, scores);
    if (reason === null && repeat !== null) {
      reason = MatchRules.dealerStopReason(
        rules,
        Number(rules.terminationTargetPoints),
        length,
        repeat.position,
        repeat.evidence,
        scores,
        initialSeats,
      );
    }
    if (reason === null) return null;
    return MatchRules.awardFinalDeposit(
      reason,
      scores,
      MatchRules.depositPoints(rules, sticks),
      initialSeats,
    );
  }

  /** Rank already-settled hand scores and award the remaining pot after an end decision. */
  static awardFinalDeposit(
    reason: string,
    scores: readonly number[],
    deposit: number,
    initialSeats?: readonly UdonInt[],
  ): MatchSettlement {
    // Storage still has a signed score limit, even though settlement uses numbers.
    if (!isScoreInRange(deposit) || deposit < 0)
      throw new Error("Terminal deposit exceeds score range");
    const settled: number[] = [];
    const ranks: number[] = [];
    let seat = 0;
    for (const score of scores) {
      const rank = MatchRules.rank(scores, seat, initialSeats);
      ranks.push(rank);
      if (rank === 1) {
        const awarded = score + deposit;
        if (awarded > MAX_SCORE)
          throw new Error("Terminal score exceeds score range");
        settled.push(Math.max(MIN_SCORE, awarded));
      } else {
        settled.push(score);
      }
      seat += 1;
    }
    return { reason, scores: settled, ranks };
  }

  /**
   * Equal scores are ordered by the immutable initial seat (lower first), never
   * by the rotating dealer. `initialSeats` maps a seat to its seat in the
   * preceding lobby; omitted means the identity order.
   */
  static rank(
    scores: readonly number[],
    seat: number,
    initialSeats?: readonly UdonInt[],
  ): number {
    const own: number | undefined = scores[seat];
    if (own === undefined) throw new Error("Missing ranked seat");
    if (
      initialSeats !== undefined &&
      !isSeatPermutation(initialSeats, scores.length)
    )
      throw new Error("Initial seats must be a permutation of ranked seats");
    const ownKey = MatchRules.tieKey(seat, initialSeats);
    let rank = 1;
    let i = 0;
    for (const score of scores) {
      if (
        score > own ||
        (score === own && MatchRules.tieKey(i, initialSeats) < ownKey)
      )
        rank += 1;
      i += 1;
    }
    return rank;
  }

  private static tieKey(
    seat: number,
    initialSeats: readonly UdonInt[] | undefined,
  ): number {
    if (initialSeats === undefined) return seat;
    const initial = initialSeats[seat];
    if (initial === undefined) throw new Error("Missing initial seat");
    return Number(initial);
  }
}
