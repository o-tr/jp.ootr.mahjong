/**
 * ネットワーク対戦の局結果
 *
 * 結果は同期された "ended" の状態だけから求める。結果そのものを同期しないのは、
 * 同期状態に手牌・副露・和了した席がすでに入っていて、どのクライアントでも
 * 同じ値になるため。持ち点は次の局へ進むときにマスターが同じ計算で書き込む。
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import { DoraCalculator } from "../../domain/services/DoraCalculator";
import {
  type CheckWinContext,
  HandAnalyzer,
  type WinResultWin,
} from "../../domain/services/HandAnalyzer";
import type { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import {
  MatchRules,
  type MatchSettlement,
} from "../../domain/services/MatchRules";
import { NagashiManganRules } from "../../domain/services/NagashiManganRules";
import {
  type PaoLiability,
  PaoSettlement,
} from "../../domain/services/PaoSettlement";
import type {
  CompletedHandForMatchEnd,
  DealerStopEvidence,
} from "../../domain/services/RankedDealerStop";
import { RonSettlement } from "../../domain/services/RonSettlement";
import {
  type BasicPointsCap,
  type FuBreakdownItem,
  type HanBreakdownItem,
  type ScoreResult,
  ScoringService,
} from "../../domain/services/ScoringService";
import { Hand } from "../../domain/value-objects/Hand";
import { Meld } from "../../domain/value-objects/Meld";
import { clampScore } from "../../domain/value-objects/ScoreAmount";
import type { Tile } from "../../domain/value-objects/Tile";
import { PlayerCount } from "../../network/types/PlayerCount";
import {
  type SyncAction,
  type SyncGameState,
  type SyncMeld,
  type SyncPlayerSlot,
  SyncRules,
} from "../../network/types/SyncState";
import { calledDiscardCode } from "../../network/utils/CalledDiscard";
import { StateSerializer } from "../../network/utils/StateSerializer";
import { UdonIntArrays } from "../../utils/UdonIntArrays";
import type {
  RoundResultDisplayData,
  ScoreChangeData,
  TenpaiStatusData,
  WinDisplayData,
} from "../ports/IUIRenderer";
import {
  AbortiveDrawLabels,
  type AbortiveDrawReason,
  isAbortiveDrawReason,
} from "../presenters/AbortiveDrawLabels";
import { FinalMatchResultDisplay } from "../presenters/FinalMatchResultDisplay";
import {
  type PhysicalWinMeld,
  physicalWinMelds,
} from "../presenters/PhysicalWinMelds";
import { WinDetailLabels, winnerYakuList } from "../presenters/WinDetailLabels";

export type NetworkWinDora = {
  readonly normal: UdonInt;
  readonly red: UdonInt;
  readonly ura: UdonInt;
  readonly kita: UdonInt;
};

/** Winner-only details, separate from the cross-behaviour renderer ABI. */
export type NetworkWinDetail = {
  readonly seat: UdonInt;
  /** Includes the winning tile once, even on ron. */
  readonly concealedTiles: readonly string[];
  readonly melds: readonly PhysicalWinMeld[];
  readonly winningTile: string;
  /** An alternative tile used by the canonical scoring decomposition, not the physical draw. */
  readonly scoringTile: string | null;
  /** The scorer's selected wait, or null if there is no such reading. */
  readonly waitType: string | null;
  /** Selected scoring groups, separate from physically declared melds. */
  readonly scoredPair: readonly string[];
  readonly scoredGroups: readonly (readonly string[])[];
  readonly isYakuman: boolean;
  readonly yakumanCount: number;
  readonly basicPointsCap: BasicPointsCap;
  readonly han: UdonInt;
  readonly rawFu: UdonInt;
  readonly fu: UdonInt;
  readonly points: number;
  /** Canonical han rows, including the scorer’s aggregate dora row when present. */
  readonly hanBreakdown: readonly HanBreakdownItem[];
  readonly fuReasons: readonly FuBreakdownItem[];
  readonly dora: NetworkWinDora;
};

export type NetworkRoundOutcome = {
  display: RoundResultDisplayData;
  /** 結果を反映した持ち点（席順） */
  newScores: UdonInt[];
  /** 親が続くか（親の和了、または流局時の親の聴牌） */
  dealerContinues: boolean;
  /** 流局か（本場は親が流れても積まれる） */
  isDraw: boolean;
  /** 供託の立直棒を和了者が取ったか */
  riichiSticksTaken: boolean;
  /** Computed once from completed hand scores, before the next-round reset. */
  finalSettlement: MatchSettlement | null;
};

type EvaluatedNetworkWin = {
  hand: Hand;
  winningTile: Tile;
  result: WinResultWin;
  seatWind: Wind;
  isDealer: boolean;
};

type ScoredNetworkWin = {
  score: ScoreResult;
  dora: NetworkWinDora;
  isYakuman: boolean;
};

export class NetworkRoundResult {
  private readonly handAnalyzer: HandAnalyzer;
  private readonly scoringService = new ScoringService();

  constructor(shapeService?: HandAnalyzerDecompositionService) {
    this.handAnalyzer = new HandAnalyzer(shapeService);
  }

  /** Validate and score a self-drawn win using the authoritative synchronized state. */
  scoreTsumo(state: SyncGameState, slotIndex: UdonInt): ScoreResult | null {
    const win = this.scoreTsumoWithVerdict(state, slotIndex);
    return win === null ? null : win.score;
  }

  private scoreTsumoWithVerdict(
    state: SyncGameState,
    slotIndex: UdonInt,
  ): ScoredNetworkWin | null {
    const evaluated = this.evaluateTsumo(state, slotIndex, true);
    return evaluated === null
      ? null
      : this.materializeScore(state, slotIndex, evaluated, true);
  }

  canTsumo(state: SyncGameState, slotIndex: UdonInt): boolean {
    return this.evaluateTsumo(state, slotIndex) !== null;
  }

  private evaluateTsumo(
    state: SyncGameState,
    slotIndex: UdonInt,
    forScoring: boolean = false,
  ): EvaluatedNetworkWin | null {
    const slot = state.slots[Number(slotIndex)];
    if (slot === undefined || !slot.drawnTile) return null;
    const drawnTile = StateSerializer.deserializeTile(slot.drawnTile);
    const hand = new Hand(
      this.toTiles(slot.hand),
      this.toMelds(slot.melds),
      drawnTile,
    );
    return this.evaluateWin(
      state,
      slotIndex,
      hand,
      drawnTile,
      true,
      false,
      forScoring,
    );
  }

  /** Validate ron, including all waits in the player's river and missed-win flags. */
  scoreRon(
    state: SyncGameState,
    slotIndex: UdonInt,
    tile: string,
    isChankan: boolean = false,
  ): ScoreResult | null {
    const win = this.scoreRonWithVerdict(state, slotIndex, tile, isChankan);
    return win === null ? null : win.score;
  }

  private scoreRonWithVerdict(
    state: SyncGameState,
    slotIndex: UdonInt,
    tile: string,
    isChankan: boolean,
  ): ScoredNetworkWin | null {
    const evaluated = this.evaluateRon(state, slotIndex, tile, isChankan);
    return evaluated === null
      ? null
      : this.materializeScore(state, slotIndex, evaluated, false);
  }

  canRon(
    state: SyncGameState,
    slotIndex: UdonInt,
    tile: string,
    isChankan: boolean = false,
  ): boolean {
    return this.evaluateRon(state, slotIndex, tile, isChankan) !== null;
  }

  private evaluateRon(
    state: SyncGameState,
    slotIndex: UdonInt,
    tile: string,
    isChankan: boolean,
  ): EvaluatedNetworkWin | null {
    const slot = state.slots[Number(slotIndex)];
    if (slot === undefined || slot.furiten || slot.riichiFuriten) return null;
    const hand = new Hand(this.toTiles(slot.hand), this.toMelds(slot.melds));
    const ownDiscards = this.toTiles(slot.disc);
    // Called tiles leave the visible river but still count as the discarder's own discards.
    for (const other of state.slots) {
      for (const meld of other.melds) {
        const called = calledDiscardCode(meld, slotIndex);
        if (called !== undefined)
          ownDiscards.push(StateSerializer.deserializeTile(called));
      }
    }
    if (this.handAnalyzer.checkFuriten(hand, ownDiscards)) return null;
    const drawnTile = StateSerializer.deserializeTile(tile);
    return this.evaluateWin(
      state,
      slotIndex,
      hand,
      drawnTile,
      false,
      isChankan,
    );
  }

  private evaluateWin(
    state: SyncGameState,
    slotIndex: UdonInt,
    hand: Hand,
    drawnTile: Tile,
    isTsumo: boolean,
    isChankan: boolean,
    forScoring: boolean = false,
  ): EvaluatedNetworkWin | null {
    const slot = this.slotAt(state, Number(slotIndex));
    hand.addTile(drawnTile);
    const isDealer = Number(slotIndex) === Number(state.dealer);
    const seatWind = this.seatWind(state, slotIndex);

    const context: CheckWinContext = {
      winTile: drawnTile,
      isTsumo,
      roundWind: state.wind,
      wind: seatWind,
      isRiichi: slot.riichi,
      isDoubleRiichi: slot.doubleRiichi,
      isIppatsu: slot.ippatsu,
      isRinshan: isTsumo && state.replacementDraw,
      isChankan,
      isHaitei: isTsumo && state.wallCount === 0n && !state.replacementDraw,
      isHoutei: !isTsumo && !isChankan && state.wallCount === 0n,
      isFirstTurn: state.firstTurn,
      doraIndicators: this.toTiles(state.doraIndicators),
      kitaDoraCount: UdonTypeConverters.toUdonInt(slot.kitas.length),
      isDealer,
      playerCount: state.playerCount,
      ruleId: state.ruleId,
      ruleVersion: state.ruleVersion,
      honba: state.honba,
    };
    const winResult = forScoring
      ? this.handAnalyzer.checkWinForScoring(hand, context)
      : this.handAnalyzer.checkWin(hand, context);
    if (!winResult.isWin) return null;
    if (winResult.han === 0n && !winResult.isYakuman) return null;

    return {
      hand,
      winningTile: drawnTile,
      result: winResult,
      seatWind,
      isDealer,
    };
  }

  private materializeScore(
    state: SyncGameState,
    slotIndex: UdonInt,
    evaluated: EvaluatedNetworkWin,
    isTsumo: boolean,
  ): ScoredNetworkWin {
    const slot = this.slotAt(state, Number(slotIndex));
    const { hand, result: winResult, seatWind, isDealer } = evaluated;
    const dora = this.countDora(
      hand,
      state.doraIndicators,
      slot.riichi ? this.uraDoraIndicators(state) : [],
      UdonTypeConverters.toUdonInt(slot.kitas.length),
      state.playerCount,
    );
    const score = this.scoringService.calculateScore(
      hand,
      winResult,
      UdonTypeConverters.toUdonInt(
        dora.normal + dora.red + dora.ura + dora.kita,
      ),
      isDealer,
      isTsumo,
      state.playerCount,
      state.honba,
      { wind: seatWind, roundWind: state.wind },
      SyncRules.resolve(state),
    );
    return { score, dora, isYakuman: winResult.isYakuman };
  }

  /** A completed ordinary win uses the authority's current turn/source seat. */
  private isCommittedOrdinaryWin(
    state: SyncGameState,
    action: SyncAction,
  ): boolean {
    if (
      state.phase !== "ended" ||
      state.pending !== null ||
      action.seq !== state.lastActionSeq ||
      state.lastActionSeq <= 0n
    )
      return false;
    if (action.type === "tsumo") return action.playerIndex === state.current;
    return (
      (action.type === "ron" || action.type === "chankan") &&
      action.tile !== undefined &&
      action.fromPlayer !== undefined &&
      action.fromPlayer === state.current &&
      action.fromPlayer !== action.playerIndex &&
      Number(action.fromPlayer) >= 0 &&
      Number(action.fromPlayer) < state.slots.length
    );
  }

  /**
   * Project a committed ordinary win for a result screen. No concealed tiles or
   * ura breakdown are returned during play or on any draw, including nagashi.
   * Only the existing single-winner terminal action is supported here.
   */
  describeCompletedWin(state: SyncGameState): NetworkWinDetail | null {
    const action = state.lastAction;
    // A scoreable hand alone does not establish who won this result.
    if (action === null || !this.isCommittedOrdinaryWin(state, action))
      return null;
    const seat = action.playerIndex;
    const isTsumo = action.type === "tsumo";
    let evaluated: EvaluatedNetworkWin | null;
    if (isTsumo) {
      evaluated = this.evaluateTsumo(state, seat, true);
    } else if (action.tile !== undefined) {
      evaluated = this.evaluateRon(
        state,
        seat,
        action.tile,
        action.type === "chankan",
      );
    } else {
      return null;
    }
    if (evaluated === null) return null;
    const { hand, result, winningTile } = evaluated;
    const { score, dora, isYakuman } = this.materializeScore(
      state,
      seat,
      evaluated,
      isTsumo,
    );
    const melds = physicalWinMelds(hand.melds);
    const decomposition = result.decomposition;
    let scoredPair: string[] = [];
    const scoredGroups: string[][] = [];
    if (decomposition !== null && decomposition.pair.length > 0) {
      scoredPair = StateSerializer.serializeTiles(decomposition.pair);
      for (const group of decomposition.melds) {
        scoredGroups.push(StateSerializer.serializeTiles(group.tiles));
      }
    }
    const scoredTile = decomposition?.winTile;
    const scoringTile =
      scoredTile !== undefined && scoredTile.kind !== winningTile.kind
        ? StateSerializer.serializeTile(scoredTile)
        : null;
    return {
      seat,
      concealedTiles: StateSerializer.serializeTiles(hand.tiles),
      melds,
      winningTile: StateSerializer.serializeTile(winningTile),
      scoringTile,
      waitType: decomposition?.waitType ?? null,
      scoredPair,
      scoredGroups,
      isYakuman,
      yakumanCount: ScoringService.yakumanCountOf(result),
      basicPointsCap: score.calculationDetails.basicPointsCap,
      han: score.han,
      rawFu: score.rawFu,
      fu: score.fu,
      points: score.points,
      hanBreakdown: score.hanBreakdown,
      fuReasons: score.fuBreakdown,
      dora,
    };
  }

  /**
   * "ended" の状態から局の結果を求める
   *
   * ツモ・ロン和了は直前のアクションから精算し、それ以外は流し満貫か荒牌平局として扱う。
   */
  calculate(state: SyncGameState): NetworkRoundOutcome {
    return this.resolveMatchEnd(state).outcome;
  }

  /** Keep speculative/live states out of the completed-hand policy input. */
  calculateWithMatchEndInput(state: SyncGameState): {
    outcome: NetworkRoundOutcome;
    completed: CompletedHandForMatchEnd;
  } | null {
    if (!this.hasCompletedAction(state)) return null;
    return this.resolveMatchEnd(state);
  }

  private hasCompletedAction(state: SyncGameState): boolean {
    const action = state.lastAction;
    return (
      state.phase === "ended" &&
      state.pending === null &&
      action !== null &&
      action.seq > 0n &&
      action.seq <= state.lastActionSeq
    );
  }

  private resolveMatchEnd(state: SyncGameState): {
    outcome: NetworkRoundOutcome;
    completed: CompletedHandForMatchEnd;
  } {
    const outcome = this.calculateRound(state);
    const action = this.hasCompletedAction(state) ? state.lastAction : null;
    let dealerEvidence: DealerStopEvidence | null = null;
    if (
      action !== null &&
      action.playerIndex === state.dealer &&
      outcome.dealerContinues &&
      this.isCommittedOrdinaryWin(state, action)
    )
      dealerEvidence = { kind: "ordinary-win", seat: action.playerIndex };
    else if (
      action !== null &&
      (action.type === "discard" ||
        action.type === "riichi" ||
        action.type === "draw") &&
      state.wallCount === 0n &&
      state.liveWallTiles.length === 0 &&
      outcome.display.drawReason === "exhaustive" &&
      outcome.dealerContinues
    )
      dealerEvidence = { kind: "exhaustive-tenpai", seat: state.dealer };
    const scores: number[] = [];
    for (const score of outcome.newScores) scores.push(Number(score));
    const completed: CompletedHandForMatchEnd = {
      ruleIdentity: {
        seats: state.playerCount === PlayerCount.Three ? 3 : 4,
        id: Number(state.ruleId),
        version: Number(state.ruleVersion),
      },
      length: state.matchLength,
      position: {
        wind: state.wind,
        round: state.round,
        dealer: state.dealer,
      },
      dealerEvidence,
      handScores: scores,
      initialSeats: [...state.initialSeats],
    };
    const finalSettlement = MatchRules.settleCompletedHand(
      SyncRules.resolve(state),
      completed.length,
      completed.position,
      outcome.dealerContinues,
      completed.handScores,
      state.riichiSticks,
      outcome.riichiSticksTaken,
      completed.initialSeats,
      completed.dealerEvidence,
    );
    if (finalSettlement !== null) {
      outcome.finalSettlement = finalSettlement;
      FinalMatchResultDisplay.apply(outcome.display, finalSettlement);
    }
    return { outcome, completed };
  }

  private calculateRound(state: SyncGameState): NetworkRoundOutcome {
    const lastAction = state.lastAction;
    if (lastAction !== null && lastAction.type === "tsumo") {
      return this.calculateTsumo(state, lastAction.playerIndex);
    }
    if (
      lastAction !== null &&
      (lastAction.type === "ron" || lastAction.type === "chankan")
    ) {
      if (
        lastAction.tile === undefined ||
        lastAction.fromPlayer === undefined
      ) {
        throw new Error("Ron result has no discard source");
      }
      return this.calculateRon(
        state,
        lastAction.playerIndex,
        lastAction.fromPlayer,
        lastAction.tile,
        lastAction.type === "chankan",
      );
    }
    if (lastAction !== null) {
      const reason = lastAction.type;
      if (isAbortiveDrawReason(reason))
        return this.calculateAbortiveDraw(state, reason);
    }
    if (state.wallCount === 0n) {
      const nagashi = this.calculateNagashiMangan(state);
      if (nagashi !== null) return nagashi;
    }
    return this.calculateExhaustiveDraw(state);
  }

  /**
   * 結果を反映した次の状態を作る（マスター用）。`state` を書き換えて返す
   *
   * 共通ルールが対局の終了を判定したとき、
   * 新しい対局を始められるロビーへ戻す。
   */
  applyToNextRound(
    state: SyncGameState,
    outcome: NetworkRoundOutcome,
    nextSeed: UdonInt,
  ): SyncGameState {
    const next = this.createClearedRound(state);
    next.seed = nextSeed;
    if (outcome.finalSettlement !== null) {
      return this.resetMatchFields(next);
    }
    for (let i = 0; i < next.slots.length; i += 1) {
      this.slotAt(next, i).score = UdonIntArrays.at(outcome.newScores, i);
    }

    const dealerMoves = !outcome.dealerContinues;
    const carry = MatchRules.nextCarry(
      next.honba,
      next.riichiSticks,
      outcome.dealerContinues,
      outcome.isDraw,
      outcome.riichiSticksTaken,
    );
    next.honba = carry.honba;
    next.riichiSticks = carry.riichiSticks;

    const position = MatchRules.nextPosition(
      SyncRules.resolve(next),
      next.wind,
      next.round,
      next.dealer,
      !dealerMoves,
    );
    next.dealer = position.dealer;
    next.wind = position.wind;
    next.round = position.round;
    next.current = next.dealer;
    next.phase = "waiting";
    return next;
  }

  /**
   * 新しい対局を始められる独立した状態を作り、ロビーへ戻す。
   */
  resetForNewGame(state: SyncGameState): SyncGameState {
    return this.resetMatchFields(this.createClearedRound(state));
  }

  private resetMatchFields(state: SyncGameState): SyncGameState {
    for (const slot of state.slots) {
      slot.score = state.startingPoints;
    }
    state.wind = "E";
    state.round = UdonTypeConverters.toUdonInt(1);
    state.honba = UdonTypeConverters.toUdonInt(0);
    state.riichiSticks = UdonTypeConverters.toUdonInt(0);
    state.dealer = UdonTypeConverters.toUdonInt(0);
    state.current = state.dealer;
    // A fresh match has no assignment until a rematch plan records one.
    state.assignmentSeed = UdonTypeConverters.toUdonInt(0);
    state.initialSeats = SyncRules.identitySeats(state.playerCount);
    state.takeoverMask = UdonTypeConverters.toUdonInt(0);
    state.phase = "lobby";
    return state;
  }

  private calculateTsumo(
    state: SyncGameState,
    winnerIndex: UdonInt,
  ): NetworkRoundOutcome {
    const win = this.scoreTsumoWithVerdict(state, winnerIndex);
    if (win === null) {
      throw new Error("Round ended by a self-drawn win without a winning hand");
    }
    return this.selfDrawnWinOutcome(
      state,
      [winnerIndex],
      [win.score],
      "tsumo",
      win.isYakuman,
    );
  }

  private winnerDisplay(
    state: SyncGameState,
    seat: UdonInt,
    score: ScoreResult,
    points: number,
    isYakuman: boolean,
  ): WinDisplayData {
    // Counted yakuman is still an ordinary scored hand. Only the scorer's
    // natural-yakuman verdict makes fu inapplicable here.
    const fu = isYakuman ? undefined : Number(score.fu);
    const han = Number(score.han);
    return {
      playerName: this.seatName(state, seat),
      yakuList: winnerYakuList(score.hanBreakdown, false, isYakuman),
      englishYakuList: winnerYakuList(score.hanBreakdown, true, isYakuman),
      hanFu: WinDetailLabels.scoredHanFu(han, fu, false),
      han,
      fu,
      points: `${points}点`,
      pointValue: points,
    };
  }

  /** Melds are appended in call order. An added kan keeps both the pon's
   * position and its source, including across a packed ownership transfer. */
  private responsibility(
    state: SyncGameState,
    winner: UdonInt,
    score: ScoreResult,
  ): PaoLiability | undefined {
    const pao = score.pao;
    if (pao === undefined) return undefined;
    const meld = this.slotAt(state, Number(winner)).melds[pao.meldIndex];
    if (meld === undefined || meld.concealed || meld.source === undefined)
      throw new Error("Missing synchronized responsibility source");
    return {
      kind: pao.kind,
      responsible: meld.source,
      component: pao.component,
    };
  }

  private calculateRon(
    state: SyncGameState,
    winner: UdonInt,
    from: UdonInt,
    tile: string,
    isChankan: boolean,
  ): NetworkRoundOutcome {
    if (winner === from) throw new Error("Ron winner cannot be the discarder");
    const win = this.scoreRonWithVerdict(state, winner, tile, isChankan);
    if (win === null || win.score.payment.type !== "ron")
      throw new Error("Round ended by an invalid ron");
    const score = win.score;
    const settlement = RonSettlement.resolve(
      SyncRules.resolve(state),
      [
        {
          seat: winner,
          paymentIncludingHonba: win.score.payment.ron,
          liability: this.responsibility(state, winner, score),
        },
      ],
      from,
      state.dealer,
      state.honba,
      state.riichiSticks,
      "head-bump",
    );
    const award = settlement.awards[0];
    if (award === undefined || award.seat !== winner)
      throw new Error("Single ron settlement has no matching award");
    const payment = award.payment;
    const deltas = settlement.deltas;
    return {
      display: {
        resultId: state.lastActionSeq,
        type: "win",
        heading: "ron",
        title: "ロン!",
        subtitle: `${this.seatName(state, from)} → ${this.seatName(state, winner)}`,
        winners: [
          this.winnerDisplay(state, winner, score, payment, win.isYakuman),
        ],
        tenpaiStatuses: [],
        scoreChanges: this.scoreChanges(state, deltas),
        isTsumo: false,
      },
      newScores: this.newScores(state, deltas),
      dealerContinues: settlement.dealerWon,
      isDraw: false,
      riichiSticksTaken: settlement.depositsTaken,
      finalSettlement: null,
    };
  }

  /**
   * 全員から受け取る形の和了（ツモ、流し満貫）を持ち点と表示にまとめる
   *
   * 流し満貫は複数の席で同時に成立するので、和了者ごとの支払いを足し合わせる。
   * 供託の立直棒は席順で最初の和了者が取る（RiichiStickDistributor と同じ）。
   */
  private selfDrawnWinOutcome(
    state: SyncGameState,
    winnerIndexes: readonly UdonInt[],
    scores: ScoreResult[],
    heading: "tsumo" | "nagashi-mangan",
    isYakuman: boolean = false,
  ): NetworkRoundOutcome {
    const dealer = Number(state.dealer);
    let firstWinner = -1;
    for (const index of winnerIndexes) {
      firstWinner = Number(index);
      break;
    }
    const deposit = clampScore(
      MatchRules.depositPoints(
        SyncRules.resolve(state),
        Number(state.riichiSticks),
      ),
    );
    let deltas: number[] = [];
    for (let i = 0; i < state.slots.length; i += 1)
      deltas.push(i === firstWinner ? deposit : 0);

    const winners: WinDisplayData[] = [];
    let dealerWins = false;
    for (let w = 0; w < winnerIndexes.length; w += 1) {
      // 添字読み出しは要素の存在を証明できないので、ここで確かめる。
      const score: ScoreResult | undefined = scores[w];
      const winnerIndex: UdonInt | undefined = winnerIndexes[w];
      if (score === undefined || winnerIndex === undefined) {
        throw new Error(`Winner ${w} is missing`);
      }
      if (score.payment.type !== "tsumo") {
        throw new Error(
          "Round ended by a self-drawn win without a winning hand",
        );
      }
      const winner = Number(winnerIndex);
      if (winner === dealer) dealerWins = true;
      const liability = this.responsibility(state, winnerIndex, score);
      deltas = PaoSettlement.addSelfDraw(
        deltas,
        SyncRules.resolve(state),
        score,
        winnerIndex,
        state.dealer,
        state.honba,
        liability,
      );

      winners.push(
        this.winnerDisplay(state, winnerIndex, score, score.points, isYakuman),
      );
    }

    return {
      display: {
        resultId: state.lastActionSeq,
        type: "win",
        heading,
        title: heading === "tsumo" ? "ツモ!" : "流し満貫",
        subtitle: "",
        winners,
        tenpaiStatuses: [],
        scoreChanges: this.scoreChanges(state, deltas),
        isTsumo: true,
      },
      newScores: this.newScores(state, deltas),
      dealerContinues: dealerWins,
      isDraw: false,
      riichiSticksTaken: true,
      finalSettlement: null,
    };
  }

  /**
   * 牌山が尽きたときに流し満貫が成立している席の和了。無ければ null
   *
   * 鳴かれた牌は河から除かれるので、他家の副露元で確認する。
   * 自分の副露・槓・北抜きは失格にならない。
   */
  private calculateNagashiMangan(
    state: SyncGameState,
  ): NetworkRoundOutcome | null {
    const winnerIndexes: UdonInt[] = [];
    const scores: ScoreResult[] = [];
    for (let i = 0; i < state.slots.length; i += 1) {
      const index = UdonTypeConverters.toUdonInt(i);
      if (!this.isNagashiMangan(state, index)) continue;
      const slot = this.slotAt(state, i);
      winnerIndexes.push(index);
      scores.push(
        NagashiManganRules.score(
          this.scoringService,
          new Hand(this.toTiles(slot.hand), this.toMelds(slot.melds)),
          i === Number(state.dealer),
          state.honba,
          SyncRules.resolve(state),
        ),
      );
    }
    if (winnerIndexes.length === 0) return null;
    const outcome = this.selfDrawnWinOutcome(
      state,
      winnerIndexes,
      scores,
      "nagashi-mangan",
    );
    // Payment is mangan tsumo, but continuation follows an exhaustive draw.
    outcome.dealerContinues = this.isTenpai(
      this.slotAt(state, Number(state.dealer)),
    );
    return outcome;
  }

  /** River eligibility only; callers must independently establish a settled nagashi win. */
  isNagashiMangan(state: SyncGameState, slotIndex: UdonInt): boolean {
    const slot = this.slotAt(state, Number(slotIndex));
    let unclaimed = true;
    for (let i = 0; i < state.slots.length; i += 1) {
      if (i === Number(slotIndex)) continue;
      for (const meld of this.slotAt(state, i).melds) {
        if (!meld.concealed && meld.source === slotIndex) unclaimed = false;
      }
    }
    return NagashiManganRules.qualifiesRiver(
      this.toTiles(slot.disc),
      unclaimed,
    );
  }

  private calculateAbortiveDraw(
    state: SyncGameState,
    drawReason: AbortiveDrawReason,
  ): NetworkRoundOutcome {
    const deltas: number[] = [];
    for (const _ of state.slots) deltas.push(0);
    return {
      display: {
        resultId: state.lastActionSeq,
        type: "draw",
        heading: "draw",
        title: "流局",
        drawReason,
        subtitle: AbortiveDrawLabels.of(drawReason),
        winners: [],
        tenpaiStatuses: [],
        scoreChanges: this.scoreChanges(state, deltas),
        isTsumo: false,
      },
      newScores: this.newScores(state, deltas),
      dealerContinues: true,
      isDraw: true,
      riichiSticksTaken: false,
      finalSettlement: null,
    };
  }

  private calculateExhaustiveDraw(state: SyncGameState): NetworkRoundOutcome {
    const tenpai: boolean[] = [];
    for (const slot of state.slots) tenpai.push(this.isTenpai(slot));
    const deltas: number[] = [];
    for (const amount of MatchRules.tenpaiDeltas(
      SyncRules.resolve(state),
      tenpai,
    ))
      deltas.push(Number(amount));
    const tenpaiStatuses: TenpaiStatusData[] = [];
    let i = 0;
    for (const isTenpai of tenpai) {
      tenpaiStatuses.push({
        playerName: this.seatName(state, UdonTypeConverters.toUdonInt(i)),
        isTenpai,
      });
      i += 1;
    }

    const dealerTenpai: boolean | undefined = tenpai[Number(state.dealer)];
    if (dealerTenpai === undefined) {
      throw new Error(`Dealer ${state.dealer} has no tenpai flag`);
    }
    return {
      display: {
        resultId: state.lastActionSeq,
        type: "draw",
        heading: "draw",
        title: "流局",
        drawReason: "exhaustive",
        subtitle: "荒牌平局",
        winners: [],
        tenpaiStatuses,
        scoreChanges: this.scoreChanges(state, deltas),
        isTsumo: false,
      },
      newScores: this.newScores(state, deltas),
      dealerContinues: dealerTenpai,
      isDraw: true,
      riichiSticksTaken: false,
      finalSettlement: null,
    };
  }

  private isTenpai(slot: SyncPlayerSlot): boolean {
    return this.handAnalyzer.checkTenpai(
      new Hand(this.toTiles(slot.hand), this.toMelds(slot.melds)),
    ).isTenpai;
  }

  private scoreChanges(
    state: SyncGameState,
    deltas: readonly number[],
  ): ScoreChangeData[] {
    const changes: ScoreChangeData[] = [];
    for (let i = 0; i < state.slots.length; i += 1) {
      const oldScore = this.slotAt(state, i).score;
      const delta = deltas[i];
      if (delta === undefined) throw new Error("Missing score delta");
      changes.push({
        playerName: this.seatName(state, UdonTypeConverters.toUdonInt(i)),
        oldScore,
        newScore: UdonTypeConverters.toUdonInt(Number(oldScore) + delta),
        delta: UdonTypeConverters.toUdonInt(delta),
      });
    }
    return changes;
  }

  private newScores(
    state: SyncGameState,
    deltas: readonly number[],
  ): UdonInt[] {
    const scores: UdonInt[] = [];
    for (let i = 0; i < state.slots.length; i += 1) {
      const delta = deltas[i];
      if (delta === undefined) throw new Error("Missing score delta");
      scores.push(
        UdonTypeConverters.toUdonInt(
          Number(this.slotAt(state, i).score) + delta,
        ),
      );
    }
    return scores;
  }

  /** Keep roster and ordering metadata, but never copy tiles from an ended round. */
  private createClearedRound(state: SyncGameState): SyncGameState {
    const slots: SyncPlayerSlot[] = [];
    for (const slot of state.slots) {
      slots.push({
        pid: slot.pid,
        name: slot.name,
        master: slot.master,
        conn: slot.conn,
        score: slot.score,
        hand: [],
        disc: [],
        discFlags: [],
        melds: [],
        kitas: [],
        riichi: false,
        riichiTurn: UdonTypeConverters.toUdonInt(0),
        furiten: false,
        riichiFuriten: false,
        ippatsu: false,
        doubleRiichi: false,
        drawnTile: null,
      });
    }
    return {
      version: state.version,
      lastSyncTime: state.lastSyncTime,
      lastActionSeq: state.lastActionSeq,
      phase: state.phase,
      wind: state.wind,
      round: state.round,
      honba: state.honba,
      riichiSticks: state.riichiSticks,
      slots,
      playerCount: state.playerCount,
      ruleId: state.ruleId,
      ruleVersion: state.ruleVersion,
      startingPoints: state.startingPoints,
      matchLength: state.matchLength,
      cpuStyle: state.cpuStyle,
      takeoverStyle: state.takeoverStyle,
      takeoverMask: state.takeoverMask,
      dealer: state.dealer,
      current: state.current,
      seed: state.seed,
      assignmentSeed: state.assignmentSeed,
      initialSeats: [...state.initialSeats],
      rematchProposalId: UdonTypeConverters.toUdonInt(0),
      rematchConfirmed: UdonTypeConverters.toUdonInt(0),
      drawIdx: UdonTypeConverters.toUdonInt(0),
      doraCount: UdonTypeConverters.toUdonInt(1),
      doraIndicators: [],
      wallCount: UdonTypeConverters.toUdonInt(0),
      replacementDraw: false,
      firstTurn: true,
      lastAction: null,
      pending: null,
      clock:
        state.clock === null
          ? null
          : SyncRules.freshClock(
              state.playerCount,
              state.clock.callSeconds,
              state.clock.bankSeconds,
            ),
      timeout: state.timeout,
      turnStartTime: state.turnStartTime,
      liveWallTiles: [],
      deadWallTiles: [],
    };
  }

  private seatWind(state: SyncGameState, slotIndex: UdonInt): Wind {
    const count = state.slots.length;
    const offset = (Number(slotIndex - state.dealer) + count) % count;
    // 添字による読み出しは typeudon が範囲を証明できないので、場合分けで返す。
    if (offset === 0) return "E";
    if (offset === 1) return "S";
    if (offset === 2) return "W";
    if (offset === 3) return "N";
    throw new Error(`Invalid seat offset: ${offset}`);
  }

  /** Preserve indicator multiplicity and count red and indicator dora independently. */
  private countDora(
    hand: Hand,
    indicators: readonly string[],
    uraIndicators: readonly string[],
    kita: UdonInt,
    playerCount: PlayerCount,
  ): NetworkWinDora {
    const sanma = playerCount === PlayerCount.Three;
    return {
      normal: DoraCalculator.countDora(
        hand,
        this.toTiles(indicators),
        sanma,
        kita,
      ),
      red: DoraCalculator.countRedDora(hand),
      ura: DoraCalculator.countDora(
        hand,
        this.toTiles(uraIndicators),
        sanma,
        kita,
      ),
      kita,
    };
  }

  /**
   * めくられている表示牌の下にある裏ドラ表示牌
   *
   * 王牌の表示牌は嶺上牌を引いても動かず、裏ドラ表示牌は表示牌の次にある。
   */
  private uraDoraIndicators(state: SyncGameState): string[] {
    const indicators: string[] = [];
    for (let i = 0; i < state.doraIndicators.length; i += 1) {
      const index = 5 + i * 2;
      if (index < state.deadWallTiles.length) {
        const indicator: string | undefined = state.deadWallTiles[index];
        if (indicator === undefined) {
          throw new Error(`Ura dora indicator ${index} is missing`);
        }
        indicators.push(indicator);
      }
    }
    return indicators;
  }

  /**
   * 結果に出す席の名前
   *
   * slot.name は VRChat の同期状態に載らないが、ブリッジが pid から全クライアント
   * 共通の規則で補うので、そのまま使う。
   */
  /**
   * 席を取り出す。添字読み出しは要素の存在を typeudon に証明できないので、ここで確かめる。
   */
  private slotAt(state: SyncGameState, index: number): SyncPlayerSlot {
    const slot: SyncPlayerSlot | undefined = state.slots[index];
    if (slot === undefined) {
      throw new Error(`Seat ${index} is missing`);
    }
    return slot;
  }

  private seatName(state: SyncGameState, index: UdonInt): string {
    return this.slotAt(state, Number(index)).name;
  }

  private toTiles(tileStrs: readonly string[]): Tile[] {
    const tiles: Tile[] = [];
    for (const tileStr of tileStrs) {
      tiles.push(StateSerializer.deserializeTile(tileStr));
    }
    return tiles;
  }

  private toMelds(syncMelds: readonly SyncMeld[]): Meld[] {
    const melds: Meld[] = [];
    for (const syncMeld of syncMelds) {
      const deserialized = StateSerializer.deserializeMeld(syncMeld);
      melds.push(
        new Meld(
          deserialized.type,
          deserialized.tiles,
          deserialized.isOpen,
          deserialized.kanType,
        ),
      );
    }
    return melds;
  }
}
