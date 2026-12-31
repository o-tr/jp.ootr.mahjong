import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import { type RuleSet, RuleSets } from "../../config/RuleSet";
import { MatchRules } from "../../domain/services/MatchRules";
import { ScoringService } from "../../domain/services/ScoringService";
import { GameLength } from "../../domain/value-objects/GameLength";
import { isScoreInRange } from "../../domain/value-objects/ScoreAmount";
import { validSeatOrder } from "../../domain/value-objects/SeatOrder";
import type { PlayerCount } from "../../network/types/PlayerCount";
import type { PublicTableSnapshotV1 } from "../integration/PublicTableV1";

/** Round values consumed by the projection, independent of the public ABI. */
export type PlacementRound = {
  readonly playerCount: PlayerCount;
  readonly ruleId: UdonInt;
  readonly ruleVersion: UdonInt;
  readonly matchLength: GameLength;
  readonly wind: Wind;
  readonly round: UdonInt;
  readonly honba: UdonInt;
  readonly riichiSticks: UdonInt;
  readonly dealer: UdonInt;
};

/** Compact public HUD examples. Zero means no qualifying example at 30 fu. */
export interface ClosingPlacementExamples {
  readonly targetRank: number;
  readonly payer: UdonInt;
  readonly tsumoHan: number;
  readonly ronHan: number;
  readonly tsumoEndsMatch: boolean;
  readonly ronEndsMatch: boolean;
}

interface PlacementExample {
  readonly han: number;
  readonly endsMatch: boolean;
  readonly text: string;
}

/** On-demand presentation only. No hidden tiles, hand evaluation or live mutations. */
export class PublicPlacement {
  private static acceptsScoreShape(
    playerCount: PlayerCount,
    ruleId: UdonInt,
    ruleVersion: UdonInt,
    scoreCount: number,
    local: UdonInt,
  ): boolean {
    return (
      ruleVersion === 1n &&
      RuleSets.isSupported(playerCount, ruleId, ruleVersion) &&
      scoreCount === Number(playerCount) &&
      local >= 0n &&
      local < playerCount
    );
  }

  private static completeScores(scores: readonly number[]): boolean {
    for (let index = 0; index < scores.length; index++) {
      const score = scores[index];
      if (score === undefined || !isScoreInRange(score)) return false;
    }
    return true;
  }

  private static acceptsScores(
    playerCount: PlayerCount,
    ruleId: UdonInt,
    ruleVersion: UdonInt,
    scores: readonly number[],
    local: UdonInt,
  ): boolean {
    return (
      PublicPlacement.acceptsScoreShape(
        playerCount,
        ruleId,
        ruleVersion,
        scores.length,
        local,
      ) && PublicPlacement.completeScores(scores)
    );
  }

  private static scores(
    table: PublicTableSnapshotV1,
    local: UdonInt,
  ): number[] {
    const scores: number[] = [];
    if (
      table.phase !== "playing" ||
      !PublicPlacement.acceptsScoreShape(
        table.playerCount,
        table.ruleId,
        table.ruleVersion,
        table.seats.length,
        local,
      )
    )
      return scores;
    for (let index = 0; index < table.seats.length; index++) {
      const seat = table.seats[index];
      if (seat === undefined || Number(seat.index) !== index) return [];
      scores.push(Number(seat.score));
    }
    return PublicPlacement.completeScores(scores) ? scores : [];
  }

  /** Tie order recorded with the table; absent or malformed means identity. */
  private static tieOrder(
    table: PublicTableSnapshotV1,
  ): readonly UdonInt[] | undefined {
    return validSeatOrder(table.initialSeats, table.seats.length);
  }

  static standings(
    table: PublicTableSnapshotV1,
    local: UdonInt,
    selfLabel = "you",
  ): string {
    const scores = PublicPlacement.scores(table, local);
    if (scores.length === 0) return "";
    return PublicPlacement.formatStandings(
      scores,
      local,
      PublicPlacement.tieOrder(table),
      selfLabel,
    );
  }

  static standingsFromScores(
    round: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    initialSeats?: readonly UdonInt[],
    selfLabel = "you",
  ): string {
    if (
      !PublicPlacement.acceptsScores(
        round.playerCount,
        round.ruleId,
        round.ruleVersion,
        scores,
        local,
      )
    )
      return "";
    return PublicPlacement.formatStandings(
      scores,
      local,
      validSeatOrder(initialSeats, scores.length),
      selfLabel,
    );
  }

  private static formatStandings(
    scores: readonly number[],
    local: UdonInt,
    order: readonly UdonInt[] | undefined,
    selfLabel: string,
  ): string {
    const own = scores[Number(local)];
    if (own === undefined) return "";
    let text = "";
    for (let index = 0; index < scores.length; index++) {
      const score = scores[index];
      if (score === undefined) return "";
      if (text !== "") text += " | ";
      const diff = score - own;
      const label = diff >= 0 ? `+${diff}` : String(diff);
      const rank = MatchRules.rank(scores, index, order);
      text += `P${index} #${rank} ${index === Number(local) ? selfLabel : label}`;
    }
    return text;
  }

  /** Bounded 30/40-fu examples, not a global minimum or a predicted hand. */
  static condition(
    table: PublicTableSnapshotV1,
    local: UdonInt,
    targetRank: UdonInt,
    payer: UdonInt,
  ): string {
    const scores = PublicPlacement.scores(table, local);
    if (scores.length === 0) return "";
    return PublicPlacement.conditionFromScores(
      {
        playerCount: table.playerCount,
        ruleId: table.ruleId,
        ruleVersion: table.ruleVersion,
        matchLength: table.matchLength,
        wind: table.wind,
        round: table.round,
        honba: table.honba,
        riichiSticks: table.riichiSticks,
        dealer: table.dealer,
      },
      scores,
      local,
      targetRank,
      payer,
      PublicPlacement.tieOrder(table),
    );
  }

  static closingExamples(
    table: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    order?: readonly UdonInt[],
  ): ClosingPlacementExamples | null {
    if (
      !PublicPlacement.acceptsScores(
        table.playerCount,
        table.ruleId,
        table.ruleVersion,
        scores,
        local,
      )
    )
      return null;
    const tieOrder = validSeatOrder(order, scores.length);
    const rank = MatchRules.rank(scores, Number(local), tieOrder);
    if (rank <= 1) return null;
    const targetRank = rank - 1;
    const target = UdonTypeConverters.toUdonInt(targetRank);
    const payer = PublicPlacement.payerAtRank(scores, targetRank, tieOrder);
    if (payer === -1n) return null;
    const noPayer = UdonTypeConverters.toUdonInt(-1);
    const context = PublicPlacement.exampleContext(
      table,
      scores,
      local,
      target,
      noPayer,
      tieOrder,
    );
    if (context === null) return null;
    const tsumo = PublicPlacement.firstExample(
      table,
      scores,
      context.rules,
      context.nextWind,
      local,
      target,
      noPayer,
      30,
      13,
      tieOrder,
      false,
    );
    const ron = PublicPlacement.firstExample(
      table,
      scores,
      context.rules,
      context.nextWind,
      local,
      target,
      payer,
      30,
      13,
      tieOrder,
      false,
    );
    const tsumoHan = tsumo?.han ?? 0;
    const ronHan = ron?.han ?? 0;
    if (tsumoHan === 0 && ronHan === 0) return null;
    return {
      targetRank,
      payer,
      tsumoHan,
      ronHan,
      tsumoEndsMatch: tsumo?.endsMatch === true,
      ronEndsMatch: ron?.endsMatch === true,
    };
  }

  private static payerAtRank(
    scores: readonly number[],
    targetRank: number,
    initialSeats?: readonly UdonInt[],
  ): UdonInt {
    for (let seat = 0; seat < scores.length; seat++) {
      if (MatchRules.rank(scores, seat, initialSeats) === targetRank)
        return UdonTypeConverters.toUdonInt(seat);
    }
    return UdonTypeConverters.toUdonInt(-1);
  }

  /** A single illustrative change of placement for a local standings readout. */
  static nextRankTsumo(
    round: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    initialSeats?: readonly UdonInt[],
  ): string {
    return PublicPlacement.nextRankExample(
      round,
      scores,
      local,
      false,
      initialSeats,
    );
  }

  /** The same example, assuming the seat immediately ahead pays a ron. */
  static nextRankDirectHit(
    round: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    initialSeats?: readonly UdonInt[],
  ): string {
    return PublicPlacement.nextRankExample(
      round,
      scores,
      local,
      true,
      initialSeats,
    );
  }

  private static nextRankExample(
    round: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    directHit: boolean,
    initialSeats?: readonly UdonInt[],
  ): string {
    if (
      !PublicPlacement.acceptsScores(
        round.playerCount,
        round.ruleId,
        round.ruleVersion,
        scores,
        local,
      )
    )
      return "";
    const tieOrder = validSeatOrder(initialSeats, scores.length);
    const rank = MatchRules.rank(scores, Number(local), tieOrder);
    if (rank <= 1) return "";
    const targetRank = rank - 1;
    const payer = directHit
      ? PublicPlacement.payerAtRank(scores, targetRank, tieOrder)
      : UdonTypeConverters.toUdonInt(-1);
    if (directHit && payer === -1n) return "";
    return PublicPlacement.conditionFromScores(
      round,
      scores,
      local,
      UdonTypeConverters.toUdonInt(targetRank),
      payer,
      tieOrder,
    );
  }

  private static exampleContext(
    table: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    targetRank: UdonInt,
    payer: UdonInt,
    initialSeats?: readonly UdonInt[],
  ): { readonly rules: RuleSet; readonly nextWind: Wind } | null {
    if (
      payer === local ||
      payer < -1n ||
      payer >= table.playerCount ||
      targetRank < 1n ||
      Number(targetRank) >=
        MatchRules.rank(scores, Number(local), initialSeats) ||
      (table.matchLength !== GameLength.Hanchan &&
        table.matchLength !== GameLength.Tonpuusen) ||
      table.dealer < 0n ||
      table.dealer >= table.playerCount ||
      table.round < 1n ||
      table.round > table.playerCount ||
      table.honba < 0n ||
      table.honba > 255n ||
      table.riichiSticks < 0n ||
      table.riichiSticks > 255n
    )
      return null;
    // Honba and deposit counts are 8-bit fields in the V1 table transport.
    const rules = RuleSets.resolve(
      table.playerCount,
      table.ruleId,
      table.ruleVersion,
    );
    if (MatchRules.beyondLastWind(rules, table.matchLength, table.wind))
      return null;
    // The scheduled last hand is the one where passing the deal would
    // enter extension. A winning dealer may instead stay at this position.
    const advanced = MatchRules.nextPosition(
      rules,
      table.wind,
      table.round,
      table.dealer,
      false,
    );
    if (!MatchRules.inExtension(table.matchLength, advanced.wind)) return null;
    return {
      rules,
      nextWind: local === table.dealer ? table.wind : advanced.wind,
    };
  }

  private static conditionFromScores(
    table: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    targetRank: UdonInt,
    payer: UdonInt,
    initialSeats?: readonly UdonInt[],
  ): string {
    const projection = PublicPlacement.exampleContext(
      table,
      scores,
      local,
      targetRank,
      payer,
      initialSeats,
    );
    if (projection === null) return "";
    const { rules, nextWind } = projection;
    const tsumo = payer === -1n;
    const method = tsumo ? "tsumo" : `ron P${payer}`;
    const context = `P${local} to #${targetRank} or better: single ${method} example, 30 fu, dealer P${table.dealer}, ${table.honba} honba, riichi sticks=${table.riichiSticks}`;
    const primary = PublicPlacement.firstExample(
      table,
      scores,
      rules,
      nextWind,
      local,
      targetRank,
      payer,
      30,
      13,
      initialSeats,
    );
    if (primary === null) return "";
    const report = `${context}: ${primary.text}`;
    if (primary.han <= 1) return report;

    // A 40-fu ordinary win can reach the same target with fewer han. Only
    // search those rows; the usual 30-fu reference remains the primary one.
    const alternate = PublicPlacement.firstExample(
      table,
      scores,
      rules,
      nextWind,
      local,
      targetRank,
      payer,
      40,
      primary.han - 1,
      initialSeats,
    );
    return alternate !== null && alternate.han !== 0
      ? `${report}; 40 fu alternative: ${alternate.text}`
      : report;
  }

  private static firstExample(
    table: PlacementRound,
    scores: readonly number[],
    rules: RuleSet,
    nextWind: Wind,
    local: UdonInt,
    targetRank: UdonInt,
    payer: UdonInt,
    fu: number,
    hanLimit: number,
    initialSeats?: readonly UdonInt[],
    includeDetail = true,
  ): PlacementExample | null {
    const isDealer = local === table.dealer;
    const tsumo = payer === -1n;
    const pot = MatchRules.depositPoints(rules, Number(table.riichiSticks));
    for (let han = 1; han <= hanLimit; han++) {
      const value = ScoringService.referencePaymentWithHonba(
        fu,
        han,
        isDealer,
        tsumo,
        rules,
        Number(table.honba),
      );
      const after: number[] = [];
      const handDeltas: number[] = [];
      for (let index = 0; index < scores.length; index++) {
        const seat = UdonTypeConverters.toUdonInt(index);
        const delta = MatchRules.paymentDelta(
          value.points,
          value.payment,
          local,
          table.dealer,
          seat,
          tsumo ? null : payer,
        );
        const current = scores[index];
        if (current === undefined) return null;
        const projected = current + delta + (seat === local ? pot : 0);
        if (!isScoreInRange(projected)) return null;
        after.push(projected);
        if (tsumo && includeDetail) handDeltas.push(delta);
      }
      const rank = MatchRules.rank(after, Number(local), initialSeats);
      if (rank > Number(targetRank)) continue;
      const reason = MatchRules.endReason(
        rules,
        table.matchLength,
        nextWind,
        after,
      );
      const endsMatch = reason !== null;
      if (!includeDetail) return { han, endsMatch, text: "" };
      const result = reason === null ? "continues" : `final: ${reason}`;
      const example = `first at ${han} han, ${value.points} + ${pot} pot => #${rank} (${result})`;
      if (!tsumo) return { han, endsMatch, text: example };
      // Each listed payer uses the same hand delta that moved their public
      // score above. The winner's deposit pot is not one of these payments.
      const shares: string[] = [];
      for (let seat = 0; seat < handDeltas.length; seat++) {
        const delta = handDeltas[seat];
        if (delta !== undefined && seat !== Number(local))
          shares.push(`P${seat} ${-delta}`);
      }
      return {
        han,
        endsMatch,
        text: `${example} [tsumo payments: ${shares.join(", ")}]`,
      };
    }
    return {
      han: 0,
      endsMatch: false,
      text: `no qualifying example at 1-${hanLimit} han`,
    };
  }
}
