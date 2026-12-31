import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import { RuleSets } from "../../config/RuleSet";
import { LRUCache } from "../utils/LRUCache";
import type { Hand } from "../value-objects/Hand";
import type { Meld } from "../value-objects/Meld";
import type { PlayerCount } from "../value-objects/PlayerCount";
import { Tile, type TileCounts } from "../value-objects/Tile";
import { MeldAnalysisHelpers } from "../yaku/helpers/MeldAnalysisHelpers";
import { WinningShapeHelpers } from "../yaku/helpers/WinningShapeHelpers";
import type {
  MeldAnalysis,
  WinningShapeFacts,
  YakuCheckContext,
} from "../yaku/types";
import { YakuConflictResolver } from "../yaku/YakuConflictResolver";
import { type HandLevelVerdicts, YakuEvaluator } from "../yaku/YakuEvaluator";
import { YakuRegistry } from "../yaku/YakuRegistry";
import { HandAnalyzerDecompositionService } from "./HandAnalyzerDecompositionService";
import { HandAnalyzerHelpers } from "./HandAnalyzerHelpers";
import { ScoringService } from "./ScoringService";

export type CheckWinContext = {
  isRiichi: boolean;
  isTsumo: boolean;
  wind: Wind;
  roundWind: Wind;
  winTile: Tile;
  isIppatsu: boolean;
  isRinshan: boolean;
  isChankan: boolean;
  isHaitei: boolean;
  isHoutei: boolean;
  isDoubleRiichi: boolean;
  isFirstTurn: boolean; // For Tenhou/Chiihou
  doraIndicators: Tile[];
  kitaDoraCount: UdonInt;
  isDealer: boolean; // Dealer status (default: false)
  playerCount: PlayerCount; // Number of players (default: 4)
  ruleId?: UdonInt;
  ruleVersion?: UdonInt;
  honba: UdonInt; // Honba count (default: 0)
};

export type WinDecomposition = {
  readonly pair: readonly Tile[];
  readonly melds: readonly {
    readonly type: "shuntsu" | "koutsu" | "kantsu";
    readonly tiles: readonly Tile[];
    readonly isOpen: boolean;
  }[];
  readonly waitType:
    | "ryanmen"
    | "kanchan"
    | "penchan"
    | "tanki"
    | "shanpon"
    | "single";
  readonly winTile: Tile;
};

/** Call-local readings and ordinary (non-pinfu) fu, in matching order. */
type WinReadingWorkspace = {
  candidates: readonly WinDecomposition[] | null;
  baseFu: UdonInt[];
};

type EvaluationCacheEntry = {
  decomposition: WinDecomposition;
  yaku: string[];
  han: UdonInt;
  fu: UdonInt;
  points: number;
};

export type WinResultWin = {
  isWin: true;
  yaku: string[];
  han: UdonInt;
  fu: UdonInt;
  isYakuman: boolean;
  isDoubleYakuman: boolean;
  /** Han from the selected yakuman verdict, in the same order as yaku. */
  yakumanHan?: readonly UdonInt[];
  decomposition: WinDecomposition | null;
};

export type WinResultNotWin = {
  isWin: false;
};
export type WinResult = WinResultWin | WinResultNotWin;

export type TenpaiResult = {
  isTenpai: boolean;
  waits: Tile[];
};

export class HandAnalyzer {
  private scoringService: ScoringService;
  private yakuRegistry: YakuRegistry;
  private yakuEvaluator: YakuEvaluator;
  private conflictResolver: YakuConflictResolver;
  private meldAnalysisHelpers: MeldAnalysisHelpers;
  private analysisHelpers: HandAnalyzerHelpers;
  private decompositionCache: LRUCache<WinDecomposition | null>;
  private evaluationCache: LRUCache<EvaluationCacheEntry | null>;
  private decompositionService: HandAnalyzerDecompositionService;

  constructor(shapeService?: HandAnalyzerDecompositionService) {
    if (shapeService === undefined) {
      this.decompositionService = new HandAnalyzerDecompositionService();
    } else {
      this.decompositionService = shapeService;
    }
    this.yakuRegistry = YakuRegistry.createDefault();
    this.yakuEvaluator = new YakuEvaluator(this.yakuRegistry);
    this.scoringService = new ScoringService();
    // Initialize LRU caches with appropriate sizes
    this.decompositionCache = new LRUCache<WinDecomposition | null>(500);
    this.evaluationCache = new LRUCache<EvaluationCacheEntry | null>(500);
    this.conflictResolver = new YakuConflictResolver(this.scoringService);
    this.meldAnalysisHelpers = new MeldAnalysisHelpers();
    this.analysisHelpers = new HandAnalyzerHelpers();
  }

  /**
   * Clear all caches
   * Should be called when starting a new round to prevent memory leaks
   */
  clearCaches(): void {
    this.decompositionCache.clear();
    this.evaluationCache.clear();
    this.decompositionService.clearCaches();
  }

  checkWin(hand: Hand, context: CheckWinContext): WinResult {
    // Reject invalid profile identity even on yakuman/special-form early returns.
    RuleSets.forContext(
      context.playerCount,
      context.ruleId,
      context.ruleVersion,
    );
    return this.copyWinResult(this.checkWinCached(hand, context));
  }

  /** Select a scoring interpretation without changing the physical draw. */
  checkWinForScoring(hand: Hand, context: CheckWinContext): WinResult {
    const rules = RuleSets.forContext(
      context.playerCount,
      context.ruleId,
      context.ruleVersion,
    );
    const actual = this.checkWinCached(hand, context);
    if (
      !actual.isWin ||
      !context.isDealer ||
      !context.isTsumo ||
      !context.isFirstTurn ||
      context.isRinshan ||
      context.kitaDoraCount !== 0n ||
      hand.melds.length !== 0 ||
      !actual.yaku.includes("Tenhou")
    ) {
      return this.copyWinResult(actual);
    }

    let best = actual;
    let bestTile = context.winTile;
    let bestPoints = this.scoringService.calculateWinPoints(
      actual,
      actual.fu,
      true,
      true,
      context.playerCount,
      context.honba,
      rules,
    );
    const seen = new Set<UdonInt>();
    seen.add(context.winTile.code);
    for (const tile of hand.tiles) {
      if (seen.has(tile.code)) continue;
      seen.add(tile.code);
      const result = this.checkWinCached(hand, { ...context, winTile: tile });
      if (!result.isWin || !result.yaku.includes("Tenhou")) continue;

      // Yakuman payments ignore dora and fu. Prefer the physical draw on a
      // tied maximum; then use tile code rather than enumeration order.
      const points = this.scoringService.calculateWinPoints(
        result,
        result.fu,
        true,
        true,
        context.playerCount,
        context.honba,
        rules,
      );
      if (
        points > bestPoints ||
        (points === bestPoints &&
          bestTile.code !== context.winTile.code &&
          tile.code < bestTile.code)
      ) {
        best = result;
        bestTile = tile;
        bestPoints = points;
      }
    }
    return this.copyWinResult(best);
  }

  private copyWinResult(result: WinResult): WinResult {
    if (!result.isWin) return result;
    return {
      isWin: true,
      yaku: [...result.yaku],
      han: result.han,
      fu: result.fu,
      isYakuman: result.isYakuman,
      isDoubleYakuman: result.isDoubleYakuman,
      yakumanHan:
        result.yakumanHan === undefined ? undefined : [...result.yakumanHan],
      decomposition: this.copyDecomposition(result.decomposition),
    };
  }

  private copyDecomposition(
    value: WinDecomposition | null,
  ): WinDecomposition | null {
    if (value === null) return null;
    const melds: WinDecomposition["melds"][number][] = [];
    for (const meld of value.melds) {
      melds.push({
        type: meld.type,
        tiles: [...meld.tiles],
        isOpen: meld.isOpen,
      });
    }
    return {
      pair: [...value.pair],
      melds,
      waitType: value.waitType,
      winTile: value.winTile,
    };
  }

  private winningShapeOf(
    hand: Hand,
    tileCounts: TileCounts,
  ): WinningShapeFacts {
    return {
      standard: this.decompositionService.checkStandardForm(
        hand.tiles,
        UdonTypeConverters.toUdonInt(4 - hand.melds.length),
        tileCounts,
      ),
      chiitoitsu: WinningShapeHelpers.isChiitoitsu(hand, tileCounts),
      kokushi: WinningShapeHelpers.isKokushi(hand, tileCounts),
    };
  }

  private checkWinCached(hand: Hand, context: CheckWinContext): WinResult {
    const tiles = hand.tiles;
    const winTile = context.winTile;
    if (tiles.length + hand.melds.length * 3 !== 14) return { isWin: false };

    // Pre-compute tile counts once to avoid repeated iterations
    const tileCounts = this.analysisHelpers.countTilesWithRedNormalization(
      hand.tiles,
    );
    const winningShape = this.winningShapeOf(hand, tileCounts);
    if (
      !winningShape.standard &&
      !winningShape.chiitoitsu &&
      !winningShape.kokushi
    ) {
      return { isWin: false };
    }
    if (!WinningShapeHelpers.hasWinningTile(hand, winTile))
      return { isWin: false };
    const meldAnalysis = this.meldAnalysisHelpers.analyzeMelds(hand);
    // Yaku that ignore how the hand is split are checked once for all readings.
    const handVerdicts: HandLevelVerdicts = new Map();
    const readings: WinReadingWorkspace = { candidates: null, baseFu: [] };

    // 0. Check Yakuman using registry
    const yakumanDecomposition = this.getCachedWinDecomposition(
      hand,
      winTile,
      tileCounts,
      meldAnalysis,
      context,
      winningShape,
      readings,
    );
    const yakumanContext: YakuCheckContext = {
      hand,
      winningShape,
      winTile,
      decomposition: yakumanDecomposition,
      isTsumo: context.isTsumo,
      isRiichi: context.isRiichi,
      isDoubleRiichi: context.isDoubleRiichi,
      isIppatsu: context.isIppatsu,
      isRinshan: context.isRinshan,
      isChankan: context.isChankan,
      isHaitei: context.isHaitei,
      isHoutei: context.isHoutei,
      isFirstTurn: context.isFirstTurn,
      wind: context.wind,
      roundWind: context.roundWind,
      tileCounts,
      meldAnalysis,
    };

    const yakumanList: string[] = [];
    const yakumanHan: UdonInt[] = [];
    let doubleYakumanCount = 0;

    const foundYakuman = this.yakuEvaluator.checkYakumanVerdicts(
      yakumanContext,
      handVerdicts,
    );
    // Check if Suuankou Tanki is found (it should exclude Suuankou)
    let hasSuuankouTanki = false;
    for (const { yaku, result } of foundYakuman) {
      if (yaku.name === "Suuankou Tanki") {
        if (result.isValid) {
          hasSuuankouTanki = true;
          yakumanList.push(yaku.name);
          yakumanHan.push(UdonTypeConverters.toUdonInt(26));
          doubleYakumanCount++;
        }
      }
    }

    // Process other yakuman, excluding Suuankou if Suuankou Tanki is found
    for (const { yaku, result } of foundYakuman) {
      if (yaku.name === "Suuankou Tanki") continue; // Already processed
      if (hasSuuankouTanki && yaku.name === "Suuankou") continue; // Exclude Suuankou if Tanki is found

      if (result.isValid) {
        yakumanList.push(yaku.name);
        // Check if it's a double yakuman
        // Double yakuman is determined by:
        // 1. result.han === 26 (explicitly returned from check method, e.g., Suuankou Tanki)
        // 2. yakumanMultiplier === 2 (configured in yaku class, e.g., Daisuushii)
        const han = result.han ?? yaku.getHan(false);
        const multiplier =
          yaku.hanConfig.yakumanMultiplier ?? UdonTypeConverters.toUdonInt(1);
        if (han === 26n || multiplier === 2n) {
          yakumanHan.push(UdonTypeConverters.toUdonInt(26));
          doubleYakumanCount++;
        } else {
          yakumanHan.push(UdonTypeConverters.toUdonInt(13));
        }
      }
    }

    if (yakumanList.length > 0) {
      // Keep contributions from this interpretation with the existing names.
      // Shape-dependent doubles share a name with a single yakuman.
      let han = 0;
      for (const contribution of yakumanHan) {
        han += Number(contribution);
      }
      return {
        isWin: true,
        yaku: yakumanList,
        han: UdonTypeConverters.toUdonInt(han),
        fu: UdonTypeConverters.toUdonInt(0),
        isYakuman: true,
        isDoubleYakuman: doubleYakumanCount > 0,
        yakumanHan,
        decomposition: yakumanDecomposition,
      }; // Fu irrelevant for Yakuman
    }

    // Check Standard Form
    const standardWin = winningShape.standard
      ? this.checkStandardWin(
          hand,
          context,
          tileCounts,
          meldAnalysis,
          handVerdicts,
          winningShape,
          readings,
          yakumanDecomposition,
        )
      : null;

    // Check if Ryanpeikou is present (needed for Chiitoitsu check)
    let hasRyanpeikou = false;
    if (standardWin?.isWin) {
      hasRyanpeikou = standardWin.yaku.includes("Ryanpeikou");
    }

    // Check Chiitoitsu (7 pairs)
    const chiitoitsuWin = winningShape.chiitoitsu
      ? this.checkChiitoitsuWin(
          hand,
          context,
          tileCounts,
          meldAnalysis,
          hasRyanpeikou,
          winningShape,
          handVerdicts,
        )
      : null;

    // Compare and return best result
    return this.selectBestWin(standardWin, chiitoitsuWin);
  }

  private checkStandardWin(
    hand: Hand,
    context: CheckWinContext,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    handVerdicts: HandLevelVerdicts,
    winningShape: WinningShapeFacts,
    readings: WinReadingWorkspace,
    checkedYakumanReading: WinDecomposition | null,
  ): WinResult | null {
    const evaluation = this.evaluateStandardDecompositions(
      hand,
      context,
      tileCounts,
      meldAnalysis,
      handVerdicts,
      winningShape,
      readings,
      checkedYakumanReading,
    );

    if (!evaluation) return null;

    return {
      isWin: true,
      yaku: evaluation.yaku,
      han: evaluation.han,
      fu: evaluation.fu,
      isYakuman: false,
      isDoubleYakuman: false,
      decomposition: evaluation.decomposition,
    };
  }

  private checkChiitoitsuWin(
    hand: Hand,
    context: CheckWinContext,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    hasRyanpeikou: boolean,
    winningShape: WinningShapeFacts,
    handVerdicts: HandLevelVerdicts,
  ): WinResult | null {
    const winTile = context.winTile;

    const chiitoitsuContext: YakuCheckContext = {
      hand,
      winningShape,
      winTile,
      isTsumo: context.isTsumo,
      isRiichi: context.isRiichi,
      isDoubleRiichi: context.isDoubleRiichi,
      isIppatsu: context.isIppatsu,
      isRinshan: context.isRinshan,
      isChankan: context.isChankan,
      isHaitei: context.isHaitei,
      isHoutei: context.isHoutei,
      isFirstTurn: context.isFirstTurn,
      wind: context.wind,
      roundWind: context.roundWind,
      decomposition: {
        pair: [],
        melds: [],
        waitType: "single",
        winTile,
      },
      tileCounts,
      meldAnalysis,
    };

    // 二盃口が成立する場合は、チートイツと同時に成立しないためスキップ
    if (hasRyanpeikou) {
      return null;
    }

    // Check all yaku using registry (Chiitoitsu is already included)
    const allYaku = this.yakuEvaluator.checkAllYaku(
      chiitoitsuContext,
      false,
      handVerdicts,
    );

    // Resolve conflicts (Chiitoitsu context doesn't need scoring service for conflicts)
    const resolved = this.conflictResolver.resolve(allYaku, chiitoitsuContext);

    return {
      isWin: true,
      yaku: resolved.yakuNames,
      han: UdonTypeConverters.toUdonInt(resolved.totalHan),
      fu: UdonTypeConverters.toUdonInt(25),
      isYakuman: false,
      isDoubleYakuman: false,
      decomposition: {
        pair: [],
        melds: [],
        waitType: "single",
        winTile,
      },
    };
  }

  private selectBestWin(
    standardWin: WinResult | null,
    chiitoitsuWin: WinResult | null,
  ): WinResult {
    if (standardWin?.isWin && chiitoitsuWin?.isWin) {
      const standardHan = standardWin.han;
      const chiitoitsuHan =
        chiitoitsuWin.han ?? UdonTypeConverters.toUdonInt(0);
      return standardHan >= chiitoitsuHan ? standardWin : chiitoitsuWin;
    }
    if (standardWin?.isWin) {
      return standardWin;
    }
    if (chiitoitsuWin?.isWin) {
      return chiitoitsuWin;
    }
    return { isWin: false };
  }

  /**
   * Generate cache key for evaluation results
   */
  private generateEvaluationKey(hand: Hand, context: CheckWinContext): string {
    // The registry/scoring policy is fixed for this analyzer instance. Context
    // changes must not reuse a selected score, including conflict resolution.
    let doraKey = "";
    for (const indicator of context.doraIndicators) {
      doraKey = `${doraKey}${String(indicator.kind)},`;
    }
    return `${this.generateDecompositionKey(hand, context.winTile, context)}|${context.isRiichi}|${context.isDoubleRiichi}|${context.isIppatsu}|${context.isRinshan}|${context.isChankan}|${context.isHaitei}|${context.isHoutei}|${context.isFirstTurn}|${context.isDealer}|${String(context.playerCount)}|${String(context.honba)}|${String(context.kitaDoraCount)}|${doraKey}|${String(context.ruleId)}|${String(context.ruleVersion)}`;
  }

  /** Evaluate all standard readings, preserving the established score and tie-break policy. */
  private evaluateStandardDecompositions(
    hand: Hand,
    context: CheckWinContext,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    handVerdicts: HandLevelVerdicts,
    winningShape: WinningShapeFacts,
    readings: WinReadingWorkspace,
    checkedYakumanReading: WinDecomposition | null,
  ): EvaluationCacheEntry | null {
    // Optimization 4: Check evaluation cache first
    const rules = RuleSets.forContext(
      context.playerCount,
      context.ruleId,
      context.ruleVersion,
    );
    const cacheKey = this.generateEvaluationKey(hand, context);
    const cached = this.evaluationCache.get(cacheKey);
    if (cached !== undefined) {
      if (cached === null) {
        return null;
      }
      return cached;
    }

    const decompositions = this.readingsFor(
      hand,
      context.winTile,
      tileCounts,
      meldAnalysis,
      context,
      readings,
    );

    if (decompositions.length === 0) {
      this.evaluationCache.set(cacheKey, null);
      return null;
    }

    let best: EvaluationCacheEntry | null = null;

    const evaluated: WinDecomposition[] = [];
    let readingIndex = -1;
    for (const decomposition of decompositions) {
      readingIndex += 1;
      // Several split orders can produce the same reading; scoring it twice
      // cannot change the result.
      if (this.containsSameReading(evaluated, decomposition)) {
        continue;
      }
      evaluated.push(decomposition);
      const yakuContext: YakuCheckContext = {
        hand,
        winningShape,
        winTile: context.winTile,
        isTsumo: context.isTsumo,
        isRiichi: context.isRiichi,
        isDoubleRiichi: context.isDoubleRiichi,
        isIppatsu: context.isIppatsu,
        isRinshan: context.isRinshan,
        isChankan: context.isChankan,
        isHaitei: context.isHaitei,
        isHoutei: context.isHoutei,
        isFirstTurn: context.isFirstTurn,
        wind: context.wind,
        roundWind: context.roundWind,
        decomposition,
        tileCounts,
        meldAnalysis,
      };

      const isOpen = this.hasOpenMelds(hand.melds);
      const allYakuRaw = this.yakuEvaluator.checkAllYaku(
        yakuContext,
        isOpen,
        handVerdicts,
      );
      const allYaku = [];
      for (const item of allYakuRaw) {
        if (item.yaku.name !== "Chiitoitsu") {
          allYaku.push(item);
        }
      }

      const resolved = this.conflictResolver.resolve(
        allYaku,
        yakuContext,
        hand,
        {
          doraIndicators: context.doraIndicators,
          kitaDoraCount: context.kitaDoraCount,
          isDealer: context.isDealer,
          isTsumo: context.isTsumo,
          playerCount: context.playerCount,
          ruleId: rules.id,
          ruleVersion: rules.version,
          honba: context.honba,
          wind: context.wind,
          roundWind: context.roundWind,
        },
      );

      if (resolved.yakuNames.length === 0) {
        continue; // Must have at least one yaku
      }

      // Selection used ordinary fu for the same reading and winds. Only pinfu
      // changes that calculation here (seven pairs are excluded above).
      const baseFu = readings.baseFu[readingIndex];
      let fu: UdonInt;
      if (
        baseFu !== undefined &&
        baseFu >= 0n &&
        !resolved.yakuNames.includes("Pinfu")
      ) {
        fu = baseFu;
      } else {
        fu = this.scoringService.calculateFuForDecomposition(
          decomposition,
          hand,
          context.isTsumo,
          resolved.yakuNames,
          { wind: context.wind, roundWind: context.roundWind },
        ).fu;
      }
      const han = UdonTypeConverters.toUdonInt(resolved.totalHan);
      // Preserve the existing alternate-reading early return policy. The
      // first selected reading and all hand-level yakuman were already checked.
      if (
        decomposition !== checkedYakumanReading &&
        this.yakuEvaluator.hasDecompositionYakuman(yakuContext)
      ) {
        return {
          decomposition,
          yaku: resolved.yakuNames,
          han,
          fu,
          points: 0,
        };
      }

      // Calculate points (without dora) for comparison
      const tempWin: WinResultWin = {
        isWin: true,
        yaku: resolved.yakuNames,
        han,
        fu,
        isYakuman: false,
        isDoubleYakuman: false,
        decomposition,
      };

      const points = this.scoringService.calculateWinPoints(
        tempWin,
        fu,
        context.isDealer,
        context.isTsumo,
        context.playerCount,
        context.honba,
        rules,
      );
      const candidate = {
        decomposition,
        yaku: resolved.yakuNames,
        han,
        fu,
        points,
      };

      if (best === null) {
        best = candidate;
        continue;
      }

      if (candidate.points > best.points) {
        best = candidate;
        continue;
      }

      if (candidate.points === best.points) {
        if (candidate.han > best.han) {
          best = candidate;
          continue;
        }
        if (candidate.han === best.han) {
          if (candidate.fu > best.fu) {
            best = candidate;
            continue;
          }
          if (
            candidate.fu === best.fu &&
            candidate.decomposition.waitType === "ryanmen" &&
            best.decomposition.waitType !== "ryanmen"
          ) {
            best = candidate;
          }
        }
      }
    }

    // Cache the result
    this.evaluationCache.set(cacheKey, best);
    return best;
  }

  /**
   * Get decomposition for standard form only (excluding Chiitoitsu)
   * This is used when checking standard form wins to ensure the decomposition
   * matches the actual hand structure used for yaku evaluation.
   */
  private readingsFor(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    context: CheckWinContext,
    readings: WinReadingWorkspace,
  ): readonly WinDecomposition[] {
    if (readings.candidates !== null) return readings.candidates;
    const candidates =
      this.decompositionService.generateStandardFormDecompositions(
        hand,
        winTile,
        tileCounts,
        meldAnalysis,
        context,
      );
    readings.candidates = candidates;
    return candidates;
  }

  private getStandardFormDecomposition(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    checkWinContext: CheckWinContext,
    readings: WinReadingWorkspace,
  ): WinDecomposition | null {
    const decompositions = this.readingsFor(
      hand,
      winTile,
      tileCounts,
      meldAnalysis,
      checkWinContext,
      readings,
    );
    if (decompositions.length === 0) {
      return null;
    }

    return this.selectBestDecompositionByFu(
      decompositions,
      hand,
      checkWinContext.isTsumo,
      {
        wind: checkWinContext.wind,
        roundWind: checkWinContext.roundWind,
      },
      readings.baseFu,
    );
  }

  /**
   * Choose a decomposition by fu (with ryanmen bias for Pinfu compatibility).
   */
  private selectBestDecompositionByFu(
    decompositions: readonly WinDecomposition[],
    hand: Hand,
    isTsumo: boolean,
    context?: { wind?: string; roundWind?: string },
    baseFu: UdonInt[] = [],
  ): WinDecomposition | null {
    let bestDecomposition: WinDecomposition | null = null;
    let maxFu = -1;
    let bestRyanmenDecomposition: WinDecomposition | null = null;
    let maxRyanmenFu = -1;

    for (const decomposition of decompositions) {
      try {
        const { fu } = this.scoringService.calculateFuForDecomposition(
          decomposition,
          hand,
          isTsumo,
          [], // yaku is not needed for fu calculation
          context,
        );

        baseFu.push(fu);

        if (decomposition.waitType === "ryanmen") {
          if (Number(fu) > maxRyanmenFu) {
            maxRyanmenFu = Number(fu);
            bestRyanmenDecomposition = decomposition;
          }
        }

        if (Number(fu) > maxFu) {
          maxFu = Number(fu);
          bestDecomposition = decomposition;
        }
      } catch {
        baseFu.push(UdonTypeConverters.toUdonInt(-1));
        // ignore invalid decomposition
      }
    }

    const isMenzenHand = this.isMenzen(hand.melds);
    let ryanmenAllClosedShuntsu = false;
    if (bestRyanmenDecomposition !== null) {
      ryanmenAllClosedShuntsu = true;
      for (const meld of bestRyanmenDecomposition.melds) {
        if (meld.type !== "shuntsu" || meld.isOpen) {
          ryanmenAllClosedShuntsu = false;
          break;
        }
      }
    }
    // 先頭の要素は typeudon に存在を証明できないので、取り出して確かめる。
    let ryanmenPairTile: Tile | undefined;
    if (bestRyanmenDecomposition !== null) {
      ryanmenPairTile = bestRyanmenDecomposition.pair[0];
    }
    const isPinfuCandidate =
      bestRyanmenDecomposition !== null &&
      isMenzenHand &&
      ryanmenAllClosedShuntsu &&
      ryanmenPairTile !== undefined &&
      !this.isValuedPair(ryanmenPairTile, context);

    let isAllShuntsuBest = false;
    if (bestDecomposition) {
      isAllShuntsuBest = this.allMeldsAreType(
        bestDecomposition.melds,
        "shuntsu",
      );
    }

    if (
      bestRyanmenDecomposition !== null &&
      isPinfuCandidate &&
      isAllShuntsuBest &&
      maxRyanmenFu >= maxFu - 10
    ) {
      return bestRyanmenDecomposition;
    }

    return bestDecomposition;
  }

  public getWinDecomposition(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    context: CheckWinContext,
  ): WinDecomposition | null {
    if (
      hand.tiles.length + hand.melds.length * 3 !== 14 ||
      !WinningShapeHelpers.hasWinningTile(hand, winTile)
    )
      return null;
    const shape = this.winningShapeOf(hand, tileCounts);
    if (!shape.standard && !shape.chiitoitsu) return null;
    return this.copyDecomposition(
      this.getCachedWinDecomposition(
        hand,
        winTile,
        tileCounts,
        meldAnalysis,
        context,
        shape,
      ),
    );
  }

  private getCachedWinDecomposition(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    meldAnalysis: MeldAnalysis,
    context: CheckWinContext,
    winningShape: WinningShapeFacts,
    readings: WinReadingWorkspace = { candidates: null, baseFu: [] },
  ): WinDecomposition | null {
    // Check cache first
    const cacheKey = this.generateDecompositionKey(hand, winTile, context);
    const cached = this.decompositionCache.get(cacheKey);
    if (cached !== undefined) {
      if (cached === null) {
        return null;
      }
      return cached;
    }

    // Seven pairs retains its historical priority in this public reading API.
    if (winningShape.chiitoitsu) {
      const result = {
        pair: [],
        melds: [],
        waitType: "single" as const,
        winTile,
      };
      this.decompositionCache.set(cacheKey, result);
      return result;
    }

    if (!winningShape.standard) {
      this.decompositionCache.set(cacheKey, null);
      return null;
    }
    // 2. Try standard form decomposition
    const standardDecomposition = this.getStandardFormDecomposition(
      hand,
      winTile,
      tileCounts,
      meldAnalysis,
      context,
      readings,
    );

    if (standardDecomposition !== null) {
      this.decompositionCache.set(cacheKey, standardDecomposition);
      return standardDecomposition;
    }

    this.decompositionCache.set(cacheKey, null);
    return null;
  }

  private containsSameReading(
    list: readonly WinDecomposition[],
    candidate: WinDecomposition,
  ): boolean {
    for (const other of list) {
      if (this.isSameReading(other, candidate)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Same pair, same wait and the same melds (order-insensitive, open flag
   * included): everything the yaku, fu and score depend on.
   */
  private isSameReading(a: WinDecomposition, b: WinDecomposition): boolean {
    if (
      a.waitType !== b.waitType ||
      a.melds.length !== b.melds.length ||
      a.pair.length !== b.pair.length
    ) {
      return false;
    }
    if (
      a.pair.length > 0 &&
      !Tile.firstTile(a.pair).equals(Tile.firstTile(b.pair))
    ) {
      return false;
    }
    const used: boolean[] = [];
    for (let i = 0; i < b.melds.length; i += 1) {
      used.push(false);
    }
    for (const meldA of a.melds) {
      let found = false;
      let j = 0;
      for (const meldB of b.melds) {
        if (
          !used[j] &&
          meldA.type === meldB.type &&
          meldA.isOpen === meldB.isOpen &&
          meldA.tiles.length === meldB.tiles.length &&
          Tile.firstTile(meldA.tiles).equals(Tile.firstTile(meldB.tiles))
        ) {
          used[j] = true;
          found = true;
          break;
        }
        j += 1;
      }
      if (!found) {
        return false;
      }
    }
    return true;
  }

  private hasOpenMelds(melds: readonly Meld[]): boolean {
    for (const meld of melds) {
      if (meld.isOpen) {
        return true;
      }
    }
    return false;
  }

  private isMenzen(melds: readonly Meld[]): boolean {
    for (const meld of melds) {
      if (meld.isOpen) {
        return false;
      }
    }
    return true;
  }

  private allMeldsAreType(
    melds: WinDecomposition["melds"],
    type: "shuntsu",
  ): boolean {
    for (const meld of melds) {
      if (meld.type !== type) {
        return false;
      }
    }
    return true;
  }

  firstTenpaiDiscard(hand: Hand, playerCount: PlayerCount): Tile | null {
    return this.decompositionService.firstTenpaiDiscard(
      hand.tiles,
      hand.melds,
      playerCount,
    );
  }

  canDiscardToTenpai(
    hand: Hand,
    discard: Tile,
    playerCount: PlayerCount,
  ): boolean {
    return this.decompositionService.canDiscardToTenpai(
      hand.tiles,
      hand.melds,
      discard,
      playerCount,
    );
  }

  checkTenpai(hand: Hand): TenpaiResult {
    return this.decompositionService.checkTenpai(hand);
  }

  checkFuriten(hand: Hand, discards: Tile[]): boolean {
    const tenpai = this.checkTenpai(hand);
    if (!tenpai.isTenpai) return false;

    const discardFlags: boolean[] = [];
    for (let i = 0; i < 34; i += 1) {
      discardFlags[i] = false;
    }
    for (const d of discards) {
      discardFlags[Number(d.kind)] = true;
    }
    for (const w of tenpai.waits) {
      if (discardFlags[Number(w.kind)]) return true;
    }
    return false;
  }

  /** Fu and Pinfu-biased selection depend on ron/tsumo and both winds. */
  private generateDecompositionKey(
    hand: Hand,
    winTile: Tile,
    context: CheckWinContext,
  ): string {
    return `${hand.getCacheKey()}|win:${String(winTile.code)}|${context.isTsumo}|${context.wind}|${context.roundWind}`;
  }

  private isValuedPair(
    pairTile: Tile,
    context?: { wind?: string; roundWind?: string },
  ): boolean {
    if (pairTile.isDragon()) return true;
    if (!pairTile.isWind()) return false;

    const isSeatWind = !!(context?.wind && pairTile.suit === context.wind);
    const isRoundWind = !!(
      context?.roundWind && pairTile.suit === context.roundWind
    );

    return isSeatWind || isRoundWind;
  }
}
