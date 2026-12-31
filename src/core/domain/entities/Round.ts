import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { MahjongConstants, type Wind } from "../../config/mahjong";
import { type RuleSet, RuleSets } from "../../config/RuleSet";
import { type DoraBreakdown, DoraCalculator } from "../services/DoraCalculator";
import { RankedKanRules } from "../services/RankedKanRules";
import type { Hand } from "../value-objects/Hand";
import type { KanType } from "../value-objects/KanType";
import { PlayerCountHelpers } from "../value-objects/PlayerCount";
import type { PlayerIndex } from "../value-objects/PlayerIndex";
import type { Tile } from "../value-objects/Tile";
import type { Player } from "./Player";
import type { Wall } from "./Wall";

export type { KanType } from "../value-objects/KanType";
export type KanEvent = {
  playerId: UdonInt;
  type: KanType;
  tile?: Tile;
};

export type PaoResponsibility = {
  offenderId: UdonInt;
  targetId: UdonInt;
  type: "daisangen" | "daisuushi";
};

type RoundStateOverrides = {
  roundWind?: Wind;
  roundNumber?: UdonInt;
  honba?: UdonInt;
  riichiSticks?: UdonInt;
  wall?: Wall;
  players?: Player[];
  dealerIndex?: PlayerIndex;
  currentPlayerIndex?: PlayerIndex;
  isIppatsu?: boolean;
  isFirstTurn?: boolean;
  kanCount?: UdonInt;
  pendingKanCount?: UdonInt;
  kanHistory?: KanEvent[];
  firstDiscardWinds?: (Tile | null)[];
  nagashiCandidates?: boolean[];
  paoResponsibilities?: PaoResponsibility[];
};

export class Round {
  public firstDiscardWinds: (Tile | null)[];
  public nagashiCandidates: boolean[];
  public paoResponsibilities: PaoResponsibility[];
  public dealerIndex: PlayerIndex;
  public currentPlayerIndex: PlayerIndex;
  private readonly ruleId: UdonInt;
  private readonly ruleVersion: UdonInt;

  constructor(
    public roundWind: Wind,
    public roundNumber: UdonInt, // 1, 2, 3, 4
    public honba: UdonInt,
    public riichiSticks: UdonInt,
    public wall: Wall,
    public players: Player[],
    dealerIndex: PlayerIndex,
    currentPlayerIndex: PlayerIndex,
    public isIppatsu: boolean = false,
    public isFirstTurn: boolean = true,
    public kanCount: UdonInt = 0n as UdonInt,
    public pendingKanCount: UdonInt = 0n as UdonInt,
    public kanHistory: KanEvent[] = [],
    firstDiscardWinds: (Tile | null)[] = [],
    nagashiCandidates: boolean[] = [],
    paoResponsibilities: PaoResponsibility[] = [],
    ruleId?: UdonInt,
    ruleVersion?: UdonInt,
  ) {
    this.ruleId = UdonTypeConverters.toUdonInt(players.length);
    this.ruleVersion = UdonTypeConverters.toUdonInt(1);
    if (ruleId !== undefined && ruleVersion !== undefined) {
      const rules = RuleSets.forContext(
        PlayerCountHelpers.fromSeatCount(players.length),
        ruleId,
        ruleVersion,
      );
      this.ruleId = rules.id;
      this.ruleVersion = rules.version;
    } else if (ruleId !== undefined || ruleVersion !== undefined) {
      throw new Error("Incomplete rule identity");
    }
    this.dealerIndex = UdonTypeConverters.toUdonInt(dealerIndex);
    this.currentPlayerIndex = UdonTypeConverters.toUdonInt(currentPlayerIndex);
    this.firstDiscardWinds = firstDiscardWinds.length
      ? [...firstDiscardWinds]
      : Round.blankDiscardWinds(players.length);
    this.nagashiCandidates = nagashiCandidates.length
      ? [...nagashiCandidates]
      : Round.allCandidates(players.length);
    this.paoResponsibilities = [...paoResponsibilities];
  }

  getRuleSet(): RuleSet {
    return RuleSets.resolve(
      PlayerCountHelpers.fromSeatCount(this.players.length),
      this.ruleId,
      this.ruleVersion,
    );
  }

  get currentPlayer(): Player {
    const player = this.players[Number(this.currentPlayerIndex)];
    if (!player) {
      throw new Error(
        `Current player index ${this.currentPlayerIndex} out of range`,
      );
    }
    return player;
  }

  /** The id of the dealer's seat. */
  get dealerId(): UdonInt {
    const dealer = this.players[Number(this.dealerIndex)];
    if (!dealer) {
      throw new Error(`Dealer index ${this.dealerIndex} out of range`);
    }
    return dealer.id;
  }

  /**
   * Advance to the next player's turn.
   *
   * NOTE: This method detects first turn end for NORMAL turn progression only.
   * Calls disrupt turn order, so the methods that apply them end the first
   * turn themselves.
   */
  nextTurn(): Round {
    const nextIndex =
      (Number(this.currentPlayerIndex) + 1) % this.players.length;
    // First turn ends when we complete a full rotation back to dealer
    // This only works for normal turn progression (no calls)
    let shouldEndFirstTurn = false;
    if (this.isFirstTurn && nextIndex === Number(this.dealerIndex)) {
      // Check if all players have discarded (indicates full rotation)
      let allDiscarded = true;
      for (const player of this.players) {
        if (player.discardPool.count === 0n) {
          allDiscarded = false;
          break;
        }
      }
      if (allDiscarded) {
        shouldEndFirstTurn = true;
      }
    }
    this.currentPlayerIndex = UdonTypeConverters.toUdonInt(nextIndex);
    if (shouldEndFirstTurn) {
      this.isFirstTurn = false;
    }
    return this;
  }

  drawTile(): Tile | null {
    const tile = this.wall.draw();
    if (!tile) {
      return null;
    }

    this.currentPlayer.draw(tile);
    return tile;
  }

  drawReplacement(): Tile | null {
    const tile = this.wall.drawReplacement();
    if (!tile) {
      return null;
    }

    this.currentPlayer.draw(tile);
    return tile;
  }

  // Built with push: an array of objects made by new Array(length) has holes, which the
  // compiler refuses to store where an array of objects is held.
  private static blankDiscardWinds(count: number): (Tile | null)[] {
    const winds: (Tile | null)[] = [];
    for (let i = 0; i < count; i += 1) {
      winds.push(null);
    }
    return winds;
  }

  private static allCandidates(count: number): boolean[] {
    const candidates: boolean[] = [];
    for (let i = 0; i < count; i += 1) {
      candidates.push(true);
    }
    return candidates;
  }

  discardTile(tile: Tile, isTsumogiri: boolean = false): Round {
    this.currentPlayer.discard(tile, isTsumogiri);
    if (this.currentPlayer.discardPool.count === 1n) {
      // Rebuilt with push: an indexed store leaves the array's density unproven, and the
      // compiler refuses to copy an array that may have holes.
      const seat = Number(this.currentPlayerIndex);
      const winds: (Tile | null)[] = [];
      for (let i = 0; i < this.firstDiscardWinds.length; i += 1) {
        winds.push(i === seat ? tile : (this.firstDiscardWinds[i] ?? null));
      }
      this.firstDiscardWinds = winds;
    }
    if (!tile.isTerminal() && !tile.isHonor()) {
      const seat = Number(this.currentPlayerIndex);
      const candidates: boolean[] = [];
      for (let i = 0; i < this.nagashiCandidates.length; i += 1) {
        candidates.push(
          i === seat ? false : (this.nagashiCandidates[i] ?? false),
        );
      }
      this.nagashiCandidates = candidates;
    }
    return this;
  }

  declareKita(tile: Tile): Tile | null {
    // The replacement and replenishment must be available before removing a
    // tile from the hand or recording an extraction.
    if (!this.wall.canDrawReplacement()) return null;
    this.currentPlayer.declareKita(tile);

    const replacementTile = this.wall.drawReplacement();
    if (replacementTile) {
      this.currentPlayer.draw(replacementTile);
    }

    this.isFirstTurn = false;

    return replacementTile;
  }

  declareRiichi(): Round {
    const isDouble =
      this.isFirstTurn && this.currentPlayer.discardPool.count === 0n;
    this.currentPlayer.declareRiichi(
      isDouble,
      this.getRuleSet().riichiStickPoints,
    );
    this.riichiSticks = UdonTypeConverters.toUdonInt(this.riichiSticks + 1n);
    this.isIppatsu = true;
    return this;
  }

  refundRiichiStick(playerId: UdonInt): Round {
    let target: Player | null = null;
    for (let i = 0; i < this.players.length; i += 1) {
      const candidate = this.players[i];
      if (candidate && candidate.id === playerId) {
        target = candidate;
        break;
      }
    }
    if (!target) {
      throw new Error(`Player ${playerId} not found`);
    }
    target.cancelRiichi(this.getRuleSet().riichiStickPoints);
    this.riichiSticks = UdonTypeConverters.toUdonInt(
      Math.max(0, Number(this.riichiSticks) - 1),
    );
    return this;
  }

  breakNagashiCandidate(playerId: UdonInt): Round {
    const seat = Number(playerId);
    const candidates: boolean[] = [];
    for (let i = 0; i < this.nagashiCandidates.length; i += 1) {
      candidates.push(
        i === seat ? false : (this.nagashiCandidates[i] ?? false),
      );
    }
    this.nagashiCandidates = candidates;
    return this;
  }

  revealPendingKanDora(): Round {
    if (this.pendingKanCount === 0n) return this;
    this.kanCount = UdonTypeConverters.toUdonInt(
      this.kanCount + this.pendingKanCount,
    );
    this.pendingKanCount = UdonTypeConverters.toUdonInt(0);
    return this;
  }

  recordKan(event: KanEvent): Round {
    if (RankedKanRules.immediateReveal(event.type)) {
      // Ankan: Reveal immediately (Soku-nori)
      this.kanCount = UdonTypeConverters.toUdonInt(this.kanCount + 1n);
      this.kanHistory.push(event);
      this.isFirstTurn = false;
    } else {
      // Minkan/Kakan: Reveal after discard or before next Kan (Ato-mekuri)
      this.pendingKanCount = UdonTypeConverters.toUdonInt(
        this.pendingKanCount + 1n,
      );
      this.kanHistory.push(event);
      this.isFirstTurn = false;
    }
    return this;
  }

  addPaoResponsibility(responsibility: PaoResponsibility): Round {
    for (const entry of this.paoResponsibilities) {
      if (
        entry.type === responsibility.type &&
        entry.targetId === responsibility.targetId
      )
        return this;
    }
    this.paoResponsibilities = [...this.paoResponsibilities, responsibility];
    return this;
  }

  clearPaoForTarget(targetId: UdonInt): Round {
    let hasTarget = false;
    for (const entry of this.paoResponsibilities) {
      if (entry.targetId === targetId) {
        hasTarget = true;
        break;
      }
    }
    if (!hasTarget) return this;
    const remaining: PaoResponsibility[] = [];
    for (const entry of this.paoResponsibilities) {
      if (entry.targetId !== targetId) {
        remaining.push(entry);
      }
    }
    this.paoResponsibilities = remaining;
    return this;
  }

  getDoraIndicators(): Tile[] {
    return this.wall.getVisibleDoraIndicators(this.kanCount);
  }

  /**
   * Get seat wind for a player based on their position relative to dealer
   */
  getSeatWindFor(playerId: UdonInt): "E" | "S" | "W" | "N" {
    const offset = MahjongConstants.relativeSeatOffset(
      Number(playerId),
      Number(this.dealerIndex),
      this.players.length,
    );
    const wind = MahjongConstants.windAtOffset(offset);
    if (wind === undefined) {
      throw new Error(`No seat wind for offset ${offset}`);
    }
    return wind;
  }

  /** The same bonus sources used to score the accepted winning hand. */
  getDoraBreakdown(
    hand: Hand,
    kitaCount: UdonInt,
    includeUraDora = false,
  ): DoraBreakdown {
    const isThreePlayer = this.getRuleSet().reducedManzu;
    return {
      normal: DoraCalculator.countDora(
        hand,
        this.getDoraIndicators(),
        isThreePlayer,
        kitaCount,
      ),
      red: DoraCalculator.countRedDora(hand),
      ura: includeUraDora
        ? DoraCalculator.countDora(
            hand,
            this.wall.getVisibleUraDoraIndicators(this.kanCount),
            isThreePlayer,
            kitaCount,
          )
        : UdonTypeConverters.toUdonInt(0),
      kita: kitaCount,
    };
  }

  getDoraCount(
    hand: Hand,
    kitaCount: UdonInt,
    includeUraDora = false,
  ): UdonInt {
    return DoraCalculator.total(
      this.getDoraBreakdown(hand, kitaCount, includeUraDora),
    );
  }

  withState(overrides: RoundStateOverrides): Round {
    if (overrides.roundWind !== undefined) this.roundWind = overrides.roundWind;
    if (overrides.roundNumber !== undefined)
      this.roundNumber = overrides.roundNumber;
    if (overrides.honba !== undefined) this.honba = overrides.honba;
    if (overrides.riichiSticks !== undefined)
      this.riichiSticks = overrides.riichiSticks;
    if (overrides.wall !== undefined) this.wall = overrides.wall;
    if (overrides.players !== undefined) {
      if (overrides.players.length !== this.players.length)
        throw new Error("Cannot change match seat count");
      this.players = overrides.players;
    }
    if (overrides.dealerIndex !== undefined)
      this.dealerIndex = overrides.dealerIndex;
    if (overrides.currentPlayerIndex !== undefined)
      this.currentPlayerIndex = overrides.currentPlayerIndex;
    if (overrides.isIppatsu !== undefined) this.isIppatsu = overrides.isIppatsu;
    if (overrides.isFirstTurn !== undefined)
      this.isFirstTurn = overrides.isFirstTurn;
    if (overrides.kanCount !== undefined) this.kanCount = overrides.kanCount;
    if (overrides.pendingKanCount !== undefined)
      this.pendingKanCount = overrides.pendingKanCount;
    if (overrides.kanHistory !== undefined)
      this.kanHistory = overrides.kanHistory;
    if (overrides.firstDiscardWinds !== undefined)
      this.firstDiscardWinds = overrides.firstDiscardWinds;
    if (overrides.nagashiCandidates !== undefined)
      this.nagashiCandidates = overrides.nagashiCandidates;
    if (overrides.paoResponsibilities !== undefined)
      this.paoResponsibilities = overrides.paoResponsibilities;
    return this;
  }
}
