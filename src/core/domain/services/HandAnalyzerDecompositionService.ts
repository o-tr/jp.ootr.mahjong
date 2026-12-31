import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { LRUCache } from "../utils/LRUCache";
import type { Hand } from "../value-objects/Hand";
import type { Meld } from "../value-objects/Meld";
import { PlayerCount } from "../value-objects/PlayerCount";
import { Tile, type TileCounts } from "../value-objects/Tile";
import { HandDecompositionHelpers } from "../yaku/helpers/HandDecompositionHelpers";
import { WinningShapeHelpers } from "../yaku/helpers/WinningShapeHelpers";
import type { MeldAnalysis } from "../yaku/types";
import type {
  CheckWinContext,
  TenpaiResult,
  WinDecomposition,
} from "./HandAnalyzer";
import { HandAnalyzerHelpers } from "./HandAnalyzerHelpers";
import { SuitFilterOptimizer } from "./optimizations/SuitFilterOptimizer";

export type DiscardTenpaiCandidate = {
  discard: Tile;
  waits: Tile[];
};

export type WaitShape =
  | WinDecomposition["waitType"]
  | "chiitoitsu"
  | "kokushi"
  | "kokushi-13";

type SuitTotals = {
  man: number;
  pin: number;
  sou: number;
  honor: number;
};

type DiscardWorkspace = {
  counts: TileCounts;
  meldCounts: TileCounts;
  meldsNeeded: UdonInt;
  totals: SuitTotals;
};

type ExtractedMelds = WinDecomposition["melds"][number][];

type WaitFacts = {
  preTsumoHand: Hand;
  uniqueWaits: Tile[];
  winTileCountBefore: UdonInt;
  winTileInWaits: boolean;
  // Worked out by the first reading that reaches them: most readings are
  // decided before either is needed.
  isShanpon: boolean | null;
  sequenceWaitType: "ryanmen" | "kanchan" | "penchan" | null;
};

/** A meld plan holds one step per meld: a triplet is its kind (0-33), a sequence is SHUNTSU_STEP plus its lowest kind. */
const SHUNTSU_STEP = 34;
const PLAN_STEP_COUNT = 68;
/** A hand has at most four melds besides the pair. */
const MAX_PLAN_MELDS = 4;

export class HandAnalyzerDecompositionService {
  private analysisHelpers: HandAnalyzerHelpers;
  private waitingTilesCache: LRUCache<Tile[]>;
  private standardDecompositionsCache: LRUCache<WinDecomposition[]>;
  private tenpaiCache: LRUCache<TenpaiResult>;

  constructor() {
    this.analysisHelpers = new HandAnalyzerHelpers();
    this.waitingTilesCache = new LRUCache<Tile[]>(500);
    this.standardDecompositionsCache = new LRUCache<WinDecomposition[]>(64);
    this.tenpaiCache = new LRUCache<TenpaiResult>(500);
  }

  clearCaches(): void {
    this.waitingTilesCache.clear();
    this.standardDecompositionsCache.clear();
    this.tenpaiCache.clear();
  }

  checkChiitoitsu(hand: Hand, precomputedCounts?: TileCounts): boolean {
    const tiles = hand.tiles;
    if (tiles.length !== 14) return false;
    if (hand.melds.length > 0) return false;
    const counts =
      precomputedCounts ??
      this.analysisHelpers.countTilesWithRedNormalization(tiles);
    return WinningShapeHelpers.isChiitoitsu(hand, counts);
  }

  checkStandardForm(
    tiles: readonly Tile[],
    meldsNeeded: UdonInt = UdonTypeConverters.toUdonInt(4),
    precomputedCounts?: TileCounts,
  ): boolean {
    const counts =
      precomputedCounts ??
      this.analysisHelpers.countTilesWithRedNormalization(tiles);

    return this.checkStandardFormFromCounts(counts, meldsNeeded);
  }

  findWaitingTiles(hand: Hand): Tile[] {
    return [...this.getCachedWaitingTiles(hand)];
  }

  private getCachedWaitingTiles(hand: Hand): Tile[] {
    const cacheKey = hand.getWaitShapeKey();
    const cached = this.waitingTilesCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const counts = this.analysisHelpers.countTilesWithRedNormalization(
      hand.tiles,
    );
    const waits = this.waitsFromCounts(
      counts,
      this.suitTotals(counts),
      UdonTypeConverters.toUdonInt(4 - hand.melds.length),
      this.analysisHelpers.getRelevantWaitTiles(hand),
    );
    this.waitingTilesCache.set(cacheKey, waits);
    return waits;
  }

  private waitsFromCounts(
    baseCounts: TileCounts,
    totals: SuitTotals,
    meldsNeeded: UdonInt,
    relevantTiles: readonly Tile[],
    meldCounts: TileCounts = [],
    firstOnly: boolean = false,
    playerCount: PlayerCount = PlayerCount.Four,
  ): Tile[] {
    const waits: Tile[] = [];
    const man = totals.man;
    const pin = totals.pin;
    const sou = totals.sou;
    const honor = totals.honor;
    // Every added tile of a given suit has the same pair-suit constraint.
    // Reject impossible suits before borrowing counts or doing shape checks.
    const validSize =
      man + pin + sou + honor + 1 === 3 * Number(meldsNeeded) + 2;
    const pairSuits = [
      validSize ? this.pairSuitFromTotals(man + 1, pin, sou, honor) : -1,
      validSize ? this.pairSuitFromTotals(man, pin + 1, sou, honor) : -1,
      validSize ? this.pairSuitFromTotals(man, pin, sou + 1, honor) : -1,
      validSize ? this.pairSuitFromTotals(man, pin, sou, honor + 1) : -1,
    ];
    const chiitoitsuWait =
      meldsNeeded === 4n ? this.chiitoitsuWaitKind(baseCounts) : -1;
    if (
      chiitoitsuWait === -1 &&
      pairSuits[0] === -1 &&
      pairSuits[1] === -1 &&
      pairSuits[2] === -1 &&
      pairSuits[3] === -1
    ) {
      return waits;
    }
    const limitCopies = meldCounts.length > 0;
    const threePlayer = playerCount === PlayerCount.Three;
    // Work out untouched-suit verdicts only when a standard shape is possible.
    let suitsFormMelds: boolean[] = [];

    for (const tile of relevantTiles) {
      const kindIndex = Number(tile.kind);
      // Every Tile has kind 0-33 and the count arrays have 34 slots; the branch
      // states that bound so the VRChat port can prove the indexed accesses.
      if (kindIndex < 0 || kindIndex > 33) {
        throw new Error(`Invalid TileKind: ${kindIndex}`);
      }
      const suit = this.suitOfKind(kindIndex);
      const pairSuit = pairSuits[suit];
      let isWinShape = kindIndex === chiitoitsuWait;
      if (!isWinShape && (pairSuit === undefined || pairSuit === -1)) continue;
      if (threePlayer && kindIndex >= 1 && kindIndex <= 7) continue;
      const current = baseCounts[kindIndex];
      if (current === undefined) {
        throw new Error(`Missing tile count: ${kindIndex}`);
      }
      if (limitCopies && current + Tile.countAt(meldCounts, kindIndex) >= 4n) {
        continue;
      }
      if (!isWinShape && pairSuit !== undefined) {
        if (suitsFormMelds.length === 0) {
          suitsFormMelds = this.suitsFormingMelds(baseCounts);
        }
        // The existing form checks restore the counts they borrow.
        baseCounts[kindIndex] = UdonTypeConverters.toUdonInt(current + 1n);
        isWinShape = this.checkStandardFormInSuit(
          baseCounts,
          pairSuit,
          suitsFormMelds,
          suit,
        );
        baseCounts[kindIndex] = current;
      }
      if (isWinShape) {
        waits.push(tile);
        if (firstOnly) return waits;
      }
    }
    return waits;
  }

  private discardWorkspace(
    tiles: readonly Tile[],
    melds: readonly Meld[],
  ): DiscardWorkspace {
    const meldCounts = Tile.countFromTiles([]);
    for (const meld of melds) {
      for (const tile of meld.tiles) {
        const kind = Number(tile.kind);
        meldCounts[kind] = UdonTypeConverters.toUdonInt(
          Tile.countAt(meldCounts, kind) + 1n,
        );
      }
    }
    const counts = this.analysisHelpers.countTilesWithRedNormalization(tiles);
    return {
      counts,
      totals: this.suitTotals(counts),
      meldCounts,
      meldsNeeded: UdonTypeConverters.toUdonInt(4 - melds.length),
    };
  }

  /** All inputs are borrowed; only the local count workspace is mutated. */
  private discardWaits(
    workspace: DiscardWorkspace,
    discard: Tile,
    playerCount: PlayerCount,
    firstOnly: boolean,
  ): Tile[] {
    const kind = Number(discard.kind);
    const counts = workspace.counts;
    const count = Tile.countAt(counts, kind);
    if (count === 0n) return [];
    counts[kind] = UdonTypeConverters.toUdonInt(count - 1n);
    const waits = this.waitsFromCounts(
      counts,
      {
        man: workspace.totals.man - (kind < 9 ? 1 : 0),
        pin: workspace.totals.pin - (kind >= 9 && kind < 18 ? 1 : 0),
        sou: workspace.totals.sou - (kind >= 18 && kind < 27 ? 1 : 0),
        honor: workspace.totals.honor - (kind >= 27 ? 1 : 0),
      },
      workspace.meldsNeeded,
      SuitFilterOptimizer.getAllTiles(),
      workspace.meldCounts,
      firstOnly,
      playerCount,
    );
    if (workspace.meldsNeeded === 4n && (!firstOnly || waits.length === 0)) {
      for (const tile of this.kokushiWaits(counts, firstOnly)) {
        waits.push(tile);
      }
    }
    counts[kind] = count;
    return waits;
  }

  /**
   * Evaluate each physical discard code in input order, sharing work between
   * normal and red copies of the same kind. This is shape, not riichi legality.
   * Results include only discards that leave tenpai.
   */
  analyzeDiscards(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    playerCount: PlayerCount = PlayerCount.Four,
  ): DiscardTenpaiCandidate[] {
    return this.discardCandidates(tiles, melds, playerCount, false);
  }

  private discardCandidates(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    playerCount: PlayerCount,
    firstWaitOnly: boolean,
  ): DiscardTenpaiCandidate[] {
    const results: DiscardTenpaiCandidate[] = [];
    if (tiles.length + melds.length * 3 !== 14) return results;
    const workspace = this.discardWorkspace(tiles, melds);
    const seen = new Set<UdonInt>();
    const byKind = new Map<UdonInt, Tile[]>();
    for (const tile of tiles) {
      if (seen.has(tile.code)) continue;
      seen.add(tile.code);
      let waits = byKind.get(tile.kind);
      if (waits === undefined) {
        waits = this.discardWaits(workspace, tile, playerCount, firstWaitOnly);
        byKind.set(tile.kind, waits);
      }
      if (waits.length > 0) results.push({ discard: tile, waits: [...waits] });
    }
    return results;
  }

  /** Tenpai-producing physical codes, without computing unused wait lists. */
  tenpaiDiscardCodes(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    playerCount: PlayerCount,
  ): UdonInt[] {
    const codes: UdonInt[] = [];
    for (const candidate of this.discardCandidates(
      tiles,
      melds,
      playerCount,
      true,
    )) {
      codes.push(candidate.discard.code);
    }
    return codes;
  }

  /** First tenpai-producing discard, respecting caller-provided physical order. */
  firstTenpaiDiscard(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    playerCount: PlayerCount = PlayerCount.Four,
  ): Tile | null {
    if (tiles.length + melds.length * 3 !== 14) return null;
    const workspace = this.discardWorkspace(tiles, melds);
    const seen = new Set<UdonInt>();
    for (const tile of tiles) {
      if (seen.has(tile.kind)) continue;
      seen.add(tile.kind);
      if (this.discardWaits(workspace, tile, playerCount, true).length > 0) {
        return tile;
      }
    }
    return null;
  }

  /** A single requested physical code must actually be held, including red status. */
  canDiscardToTenpai(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    discard: Tile,
    playerCount: PlayerCount = PlayerCount.Four,
  ): boolean {
    if (tiles.length + melds.length * 3 !== 14) return false;
    for (const tile of tiles) {
      if (tile.code === discard.code) {
        return (
          this.discardWaits(
            this.discardWorkspace(tiles, melds),
            tile,
            playerCount,
            true,
          ).length > 0
        );
      }
    }
    return false;
  }

  /**
   * Callers only read the result. checkWin asks twice for the same hand (once
   * to pick the decomposition for yakuman checks, once to score), and building
   * the list is the most expensive step of an evaluation.
   */
  generateStandardFormDecompositions(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    _meldAnalysis: MeldAnalysis,
    checkWinContext: CheckWinContext,
  ): readonly WinDecomposition[] {
    return this.standardReadings(
      hand,
      winTile,
      tileCounts,
      checkWinContext.isTsumo,
    );
  }

  /** Current-hand guidance only. Scoring chooses a preferred winning position,
   * but a single reading may complete more than one concealed group. */
  waitShapes(hand: Hand, winTile: Tile): WaitShape[] {
    const complete = hand.clone().addTile(winTile);
    const counts = this.analysisHelpers.countTilesWithRedNormalization(
      complete.tiles,
    );
    if (WinningShapeHelpers.isKokushi(complete, counts)) {
      return [
        Number(counts[Number(winTile.kind)]) === 2 ? "kokushi-13" : "kokushi",
      ];
    }
    const shapes: WaitShape[] = [];
    if (WinningShapeHelpers.isChiitoitsu(complete, counts))
      shapes.push("chiitoitsu");
    for (const reading of this.standardReadings(
      complete,
      winTile,
      counts,
      true,
    )) {
      const pair = Tile.firstTile(reading.pair);
      if (pair.kind === winTile.kind && !shapes.includes("tanki"))
        shapes.push("tanki");
      // Existing melds are prefixed to each reading. Neither called groups
      // nor a declared closed kan can consume the waiting tile.
      for (const meld of reading.melds.slice(hand.melds.length)) {
        if (!this.meldContainsWinTileIgnoringRed(meld.tiles, winTile)) continue;
        const shape = this.determineWaitType(pair, [meld], winTile);
        if (!shapes.includes(shape)) shapes.push(shape);
      }
    }
    return shapes;
  }

  private standardReadings(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    isTsumo: boolean,
  ): readonly WinDecomposition[] {
    const cacheKey = `${hand.getCacheKey()}|${String(winTile.code)}|${isTsumo}`;
    const cached = this.standardDecompositionsCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const built = this.buildStandardFormDecompositions(
      hand,
      winTile,
      tileCounts,
      isTsumo,
    );
    this.standardDecompositionsCache.set(cacheKey, built);
    return built;
  }

  private buildStandardFormDecompositions(
    hand: Hand,
    winTile: Tile,
    tileCounts: TileCounts,
    isTsumo: boolean,
  ): WinDecomposition[] {
    const preTsumoHand = hand.removeTileNew(winTile);
    const preTsumoTiles = preTsumoHand.tiles;

    if (preTsumoTiles.length < 1) {
      return [];
    }

    const waits = this.getCachedWaitingTiles(preTsumoHand);
    const waitFacts = this.buildWaitFacts(preTsumoHand, waits, winTile);
    const counts = tileCounts;
    const meldsNeeded = UdonTypeConverters.toUdonInt(4 - hand.melds.length);
    const allDecompositions: WinDecomposition[] = [];

    // If we already have all melds, only need to find the pair
    if (meldsNeeded === 0n) {
      for (let kind = 0; kind < 34; kind += 1) {
        if (Number(counts[kind]) >= 2) {
          const pairTile = Tile.fromKind(UdonTypeConverters.toUdonInt(kind));
          const extractedMelds: {
            type: "shuntsu" | "koutsu" | "kantsu";
            tiles: readonly Tile[];
            isOpen: boolean;
          }[] = [];

          for (const m of hand.melds) {
            extractedMelds.push({
              type:
                m.type === "chi"
                  ? "shuntsu"
                  : m.type === "kan"
                    ? "kantsu"
                    : "koutsu",
              tiles: [...m.tiles],
              isOpen: m.isOpen,
            });
          }

          const waitType = this.determineWaitTypeFromWaits(
            waitFacts,
            winTile,
            pairTile,
            extractedMelds,
            this.isMenzen(hand.melds),
            UdonTypeConverters.toUdonInt(hand.melds.length),
          );

          // hand.meldsから抽出されたメルドの牌をSetに保存（正規化済み）
          const handMeldKinds = new Array<boolean>(34).fill(false);
          for (const m of hand.melds) {
            for (const tile of m.tiles) {
              handMeldKinds[Number(tile.kind)] = true;
            }
          }

          const correctedMelds: typeof extractedMelds = [];
          for (const meld of extractedMelds) {
            let isFromHandMelds = true;
            for (const tile of meld.tiles) {
              if (!handMeldKinds[Number(tile.kind)]) {
                isFromHandMelds = false;
                break;
              }
            }

            let containsWinTile = false;
            for (const tile of meld.tiles) {
              if (tile.kind === winTile.kind) {
                containsWinTile = true;
                break;
              }
            }

            if (
              !isFromHandMelds &&
              meld.type === "koutsu" &&
              meld.isOpen &&
              containsWinTile &&
              ["ryanmen", "kanchan", "penchan"].includes(waitType)
            ) {
              correctedMelds.push({ ...meld, isOpen: false });
            } else {
              correctedMelds.push(meld);
            }
          }

          allDecompositions.push({
            pair: [pairTile, pairTile],
            melds: correctedMelds,
            waitType,
            winTile,
          });
        }
      }

      return allDecompositions;
    }

    // Try other tiles first, then winTile
    const winKind = Number(winTile.kind);
    const potentialPairKinds: number[] = [];

    for (let kind = 0; kind < 34; kind += 1) {
      if (kind !== winKind && Number(counts[kind]) >= 2) {
        potentialPairKinds.push(kind);
      }
    }

    if (Number(counts[winKind]) >= 2) {
      potentialPairKinds.push(winKind);
    }

    // Hoist loop-invariant computations
    const baseMelds: {
      type: "shuntsu" | "koutsu" | "kantsu";
      tiles: readonly Tile[];
      isOpen: boolean;
    }[] = [];
    for (const m of hand.melds) {
      baseMelds.push({
        type:
          m.type === "chi" ? "shuntsu" : m.type === "kan" ? "kantsu" : "koutsu",
        tiles: [...m.tiles],
        isOpen: m.isOpen,
      });
    }

    const handMeldKinds = new Array<boolean>(34).fill(false);
    for (const m of hand.melds) {
      for (const tile of m.tiles) {
        handMeldKinds[Number(tile.kind)] = true;
      }
    }

    let suitsFormMelds: boolean[] = [];
    for (const pairKind of potentialPairKinds) {
      if (suitsFormMelds.length === 0) {
        suitsFormMelds = this.suitsFormingMelds(counts);
      }
      // Most pair kinds leave tiles that cannot form melds; the per-suit test
      // rules them out without enumerating anything.
      const pairSuit = this.suitOfKind(pairKind);
      let formsOk = true;
      for (let suit = 0; suit < 4; suit += 1) {
        const forms =
          suit === pairSuit
            ? HandDecompositionHelpers.suitFormsMelds(counts, suit, pairKind)
            : suitsFormMelds[suit] === true;
        if (!forms) {
          formsOk = false;
          break;
        }
      }
      if (!formsOk) {
        continue;
      }
      const remaining = Tile.countsWith(counts, pairKind, -2);
      const allMeldCombinations = this.extractAllMelds(
        remaining,
        0,
        meldsNeeded,
        winTile,
        isTsumo,
      );

      for (const meldCombination of allMeldCombinations) {
        const extractedMelds = [...baseMelds, ...meldCombination];
        const pairTile = Tile.fromKind(UdonTypeConverters.toUdonInt(pairKind));
        const waitType = this.determineWaitTypeFromWaits(
          waitFacts,
          winTile,
          pairTile,
          extractedMelds,
          this.isMenzen(hand.melds),
          UdonTypeConverters.toUdonInt(hand.melds.length),
        );

        const correctedMelds: typeof extractedMelds = [];
        for (const meld of extractedMelds) {
          let isFromHandMelds = true;
          for (const tile of meld.tiles) {
            if (!handMeldKinds[Number(tile.kind)]) {
              isFromHandMelds = false;
              break;
            }
          }

          let containsWinTile = false;
          for (const tile of meld.tiles) {
            if (tile.kind === winTile.kind) {
              containsWinTile = true;
              break;
            }
          }

          if (
            !isFromHandMelds &&
            meld.type === "koutsu" &&
            meld.isOpen &&
            containsWinTile &&
            ["ryanmen", "kanchan", "penchan"].includes(waitType)
          ) {
            correctedMelds.push({ ...meld, isOpen: false });
          } else {
            correctedMelds.push(meld);
          }
        }

        allDecompositions.push({
          pair: [pairTile, pairTile],
          melds: correctedMelds,
          waitType,
          winTile,
        });
      }
    }

    return allDecompositions;
  }

  checkTenpai(hand: Hand): TenpaiResult {
    // 槓は 4 枚でも 1 面子なので、Hand.tileCount() では槓のある手牌が 14 枚になる
    if (hand.tiles.length + hand.melds.length * 3 !== 13) {
      return { isTenpai: false, waits: [] };
    }

    const cacheKey = hand.getTenpaiShapeKey();
    const cached = this.tenpaiCache.get(cacheKey);
    if (cached !== undefined) {
      return { isTenpai: cached.isTenpai, waits: [...cached.waits] };
    }

    // The shape search is the same one findWaitingTiles runs for checkWin, so
    // the two share its cache instead of each paying for the search.
    const counts = this.analysisHelpers.countTilesWithRedNormalization(
      hand.tiles,
    );
    const meldCounts = new Array<number>(34).fill(0);
    for (const meld of hand.melds) {
      for (const meldTile of meld.tiles) {
        meldCounts[Number(meldTile.kind)] =
          (meldCounts[Number(meldTile.kind)] ?? 0) + 1;
      }
    }

    const waits: Tile[] = [];
    for (const tile of this.getCachedWaitingTiles(hand)) {
      const kindIndex = Number(tile.kind);
      if (kindIndex < 0 || kindIndex > 33) {
        throw new Error(`Invalid TileKind: ${kindIndex}`);
      }
      // 自分で 4 枚使っている牌は和了れないので待ちに数えない
      if (Number(counts[kindIndex]) + (meldCounts[kindIndex] ?? 0) >= 4) {
        continue;
      }
      waits.push(tile);
    }

    if (hand.melds.length === 0) {
      for (const tile of this.kokushiWaits(counts)) {
        waits.push(tile);
      }
    }

    const result: TenpaiResult = {
      isTenpai: waits.length > 0,
      waits,
    };

    this.tenpaiCache.set(cacheKey, result);
    return { isTenpai: result.isTenpai, waits: [...result.waits] };
  }

  /**
   * 国士無双の待ち。13 種が 1 枚ずつなら 13 面待ち、1 種が対子なら欠けた 1 種を待つ
   */
  private kokushiWaits(counts: TileCounts, firstOnly: boolean = false): Tile[] {
    const orphanKinds = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    let orphanTiles = 0;
    let missingKind = -1;
    let missing = 0;
    for (const kind of orphanKinds) {
      const count = Number(counts[kind]);
      if (count > 2) return [];
      orphanTiles += count;
      if (count === 0) {
        missing += 1;
        missingKind = kind;
      }
    }
    if (orphanTiles !== 13 || missing > 1) return [];

    const waits: Tile[] = [];
    if (missing === 1) {
      waits.push(Tile.fromKind(UdonTypeConverters.toUdonInt(missingKind)));
      return waits;
    }
    for (const kind of orphanKinds) {
      waits.push(Tile.fromKind(UdonTypeConverters.toUdonInt(kind)));
      if (firstOnly) break;
    }
    return waits;
  }

  /**
   * The one tile that completes seven pairs, or -1: the hand must hold six
   * pairs and a single tile, nothing else.
   */
  private chiitoitsuWaitKind(counts: TileCounts): number {
    let pairs = 0;
    let single = -1;
    for (let i = 0; i < 34; i += 1) {
      const c = Tile.countAt(counts, i);
      if (c === 2n) {
        pairs++;
      } else if (c === 1n && single === -1) {
        single = i;
      } else if (c > 0n) {
        return -1;
      }
    }
    return pairs === 6 ? single : -1;
  }

  private suitTotals(counts: TileCounts): SuitTotals {
    return {
      man: this.suitTotal(counts, 0, 9),
      pin: this.suitTotal(counts, 9, 18),
      sou: this.suitTotal(counts, 18, 27),
      honor: this.suitTotal(counts, 27, 34),
    };
  }

  private suitTotal(counts: TileCounts, from: number, to: number): number {
    let total = 0;
    for (let kind = from; kind < to; kind += 1) {
      total += Number(Tile.countAt(counts, kind));
    }
    return total;
  }

  /**
   * The suit (0-2 number suits, 3 honors) that must hold the pair of a
   * standard form, or -1 when no pair placement can work: melds take tiles in
   * threes within one suit, so exactly one suit may leave a remainder of 2
   * when its tile count is divided by 3 and every other suit must leave 0.
   */
  private pairSuitFromTotals(
    man: number,
    pin: number,
    sou: number,
    honor: number,
  ): number {
    if (man % 3 === 1 || pin % 3 === 1 || sou % 3 === 1 || honor % 3 === 1) {
      return -1;
    }
    let pairSuit = -1;
    if (man % 3 === 2) pairSuit = 0;
    if (pin % 3 === 2) {
      if (pairSuit !== -1) return -1;
      pairSuit = 1;
    }
    if (sou % 3 === 2) {
      if (pairSuit !== -1) return -1;
      pairSuit = 2;
    }
    if (honor % 3 === 2) {
      if (pairSuit !== -1) return -1;
      pairSuit = 3;
    }
    return pairSuit;
  }

  private checkStandardFormFromCounts(
    counts: TileCounts,
    meldsNeeded: UdonInt,
  ): boolean {
    const man = this.suitTotal(counts, 0, 9);
    const pin = this.suitTotal(counts, 9, 18);
    const sou = this.suitTotal(counts, 18, 27);
    const honor = this.suitTotal(counts, 27, 34);
    if (man + pin + sou + honor !== 3 * Number(meldsNeeded) + 2) return false;
    return this.checkStandardFormInSuit(
      counts,
      this.pairSuitFromTotals(man, pin, sou, honor),
    );
  }

  /**
   * Per suit: whether its tiles form only melds with no pair set aside.
   * checkStandardFormInSuit takes it for suits an added tile did not touch.
   */
  private suitsFormingMelds(counts: TileCounts): boolean[] {
    const forms: boolean[] = [];
    for (let suit = 0; suit < 4; suit += 1) {
      forms.push(HandDecompositionHelpers.suitFormsMelds(counts, suit, -1));
    }
    return forms;
  }

  private suitOfKind(kind: number): number {
    return kind < 9 ? 0 : kind < 18 ? 1 : kind < 27 ? 2 : 3;
  }

  /**
   * Whether the pair can sit in `pairSuit` with every other tile in melds.
   * The suits without the pair are checked once, before any pair is tried.
   */
  private checkStandardFormInSuit(
    counts: TileCounts,
    pairSuit: number,
    knownSuitsFormMelds: readonly boolean[] = [],
    changedSuit: number = -1,
  ): boolean {
    if (pairSuit === -1) return false;
    for (let suit = 0; suit < 4; suit += 1) {
      if (suit === pairSuit) continue;
      if (suit !== changedSuit && knownSuitsFormMelds[suit] === true) continue;
      if (!HandDecompositionHelpers.suitFormsMelds(counts, suit, -1)) {
        return false;
      }
    }
    const pairFrom = pairSuit * 9;
    const pairTo = pairSuit === 3 ? 34 : pairFrom + 9;
    for (let kind = pairFrom; kind < pairTo; kind += 1) {
      if (
        Tile.countAt(counts, kind) >= 2n &&
        HandDecompositionHelpers.suitFormsMelds(counts, pairSuit, kind)
      ) {
        return true;
      }
    }
    return false;
  }

  private extractAllMelds(
    counts: TileCounts,
    start: number,
    needed: UdonInt,
    winTile?: Tile,
    isTsumo: boolean = true,
  ): ExtractedMelds[] {
    const plans: number[] = [];
    this.collectMeldPlans(counts, start, Number(needed), plans);
    const results: ExtractedMelds[] = [];
    for (const plan of plans) {
      const melds: ExtractedMelds = [];
      let place = PLAN_STEP_COUNT ** (Number(needed) - 1);
      let rest = plan;
      for (let i = 0; i < Number(needed); i += 1) {
        const step = Math.floor(rest / place);
        rest -= step * place;
        place /= PLAN_STEP_COUNT;
        if (step >= SHUNTSU_STEP) {
          const kind = step - SHUNTSU_STEP;
          melds.push({
            type: "shuntsu" as const,
            tiles: [
              Tile.fromKind(UdonTypeConverters.toUdonInt(kind)),
              Tile.fromKind(UdonTypeConverters.toUdonInt(kind + 1)),
              Tile.fromKind(UdonTypeConverters.toUdonInt(kind + 2)),
            ],
            isOpen: false,
          });
        } else {
          const tile = Tile.fromKind(UdonTypeConverters.toUdonInt(step));
          const tiles = [tile, tile, tile];
          melds.push({
            type: "koutsu" as const,
            tiles,
            isOpen: this.meldContainsWinTile(tiles, winTile, isTsumo),
          });
        }
      }
      results.push(melds);
    }
    return results;
  }

  /**
   * Depth-first search for every way to split `counts` into `needed` melds
   * (at most 4). A split is one number, one base-PLAN_STEP_COUNT digit per
   * meld, first meld most significant: a triplet is its tile kind, a
   * sequence is SHUNTSU_STEP plus its lowest kind.
   *
   * The search keeps its own stack instead of recursing: a call costs about
   * 3,000 Udon instructions here, more than the counting a node does, and the
   * search of one hand has a dozen nodes.
   */
  private collectMeldPlans(
    counts: TileCounts,
    start: number,
    needed: number,
    plans: number[],
  ): void {
    if (needed < 1 || needed > MAX_PLAN_MELDS) {
      throw new Error(`Invalid meld count: ${needed}`);
    }
    // Per depth (one more than the melds, for the leaf): the lowest kind with
    // tiles left, the next option to try (0 triplet, 1 sequence, 2 none) and
    // the step currently applied to `counts` (-1 for none).
    const kinds = new Array<number>(MAX_PLAN_MELDS + 1).fill(-1);
    const nextOption = new Array<number>(MAX_PLAN_MELDS + 1).fill(0);
    const applied = new Array<number>(MAX_PLAN_MELDS + 1).fill(-1);
    let depth = 0;
    let arriving = true;
    while (depth >= 0) {
      if (depth > MAX_PLAN_MELDS) {
        throw new Error(`Invalid search depth: ${depth}`);
      }
      if (arriving) {
        arriving = false;
        if (depth === needed) {
          let plan = 0;
          for (let i = 0; i < needed; i += 1) {
            plan = plan * PLAN_STEP_COUNT + this.numberAt(applied, i);
          }
          plans.push(plan);
          depth -= 1;
          continue;
        }
        // Find first non-zero kind; kinds below the parent's are already empty
        let firstKind = -1;
        const searchFrom =
          depth === 0 ? start : this.numberAt(kinds, depth - 1);
        for (let i = searchFrom; i < 34; i += 1) {
          if (Number(Tile.countAt(counts, i)) > 0) {
            firstKind = i;
            break;
          }
        }
        kinds[depth] = firstKind;
        nextOption[depth] = firstKind === -1 ? 2 : 0;
        applied[depth] = -1;
      }

      // Take back the step this depth applied before trying its next option.
      const firstKind = this.numberAt(kinds, depth) | 0;
      const step = this.numberAt(applied, depth);
      if (step >= SHUNTSU_STEP) {
        // Only a sequence start (a number tile of rank 1-7) applies this step.
        if (firstKind < 0 || firstKind > 26) {
          throw new Error(`Invalid sequence start: ${firstKind}`);
        }
        const c1 = Tile.countAt(counts, firstKind);
        const c2 = Tile.countAt(counts, firstKind + 1);
        const c3 = Tile.countAt(counts, firstKind + 2);
        counts[firstKind] = UdonTypeConverters.toUdonInt(c1 + 1n);
        counts[firstKind + 1] = UdonTypeConverters.toUdonInt(c2 + 1n);
        counts[firstKind + 2] = UdonTypeConverters.toUdonInt(c3 + 1n);
      } else if (step >= 0) {
        if (firstKind < 0 || firstKind > 33) {
          throw new Error(`Invalid TileKind: ${firstKind}`);
        }
        const c1 = Tile.countAt(counts, firstKind);
        counts[firstKind] = UdonTypeConverters.toUdonInt(c1 + 3n);
      }
      applied[depth] = -1;

      const option = this.numberAt(nextOption, depth);
      nextOption[depth] = option + 1;
      if (option === 0) {
        if (firstKind < 0 || firstKind > 33) {
          throw new Error(`Invalid TileKind: ${firstKind}`);
        }
        const c1 = Tile.countAt(counts, firstKind);
        if (c1 >= 3n) {
          counts[firstKind] = UdonTypeConverters.toUdonInt(c1 - 3n);
          applied[depth] = firstKind;
          depth += 1;
          arriving = true;
        }
      } else if (option === 1) {
        if (firstKind >= 0 && firstKind < 27 && firstKind % 9 <= 6) {
          const c1 = Tile.countAt(counts, firstKind);
          const c2 = Tile.countAt(counts, firstKind + 1);
          const c3 = Tile.countAt(counts, firstKind + 2);
          if (c2 > 0n && c3 > 0n) {
            counts[firstKind] = UdonTypeConverters.toUdonInt(c1 - 1n);
            counts[firstKind + 1] = UdonTypeConverters.toUdonInt(c2 - 1n);
            counts[firstKind + 2] = UdonTypeConverters.toUdonInt(c3 - 1n);
            applied[depth] = SHUNTSU_STEP + firstKind;
            depth += 1;
            arriving = true;
          }
        }
      } else {
        depth -= 1;
      }
    }
  }

  /** Reads one slot of a search stack; the branches state its bounds. */
  private numberAt(list: number[], index: number): number {
    if (index < 0 || index > MAX_PLAN_MELDS) {
      throw new Error(`Invalid search depth: ${index}`);
    }
    const value = list[index];
    if (value === undefined) {
      throw new Error(`Missing search state: ${index}`);
    }
    return value;
  }

  /**
   * What the waits say about the win tile, the same for every reading of the
   * hand; only the wait a reading's own melds point to differs.
   */
  private buildWaitFacts(
    preTsumoHand: Hand,
    waits: Tile[],
    winTile: Tile,
  ): WaitFacts {
    let winTileInWaits = false;
    for (const wait of waits) {
      if (wait.kind === winTile.kind) {
        winTileInWaits = true;
        break;
      }
    }
    return {
      preTsumoHand,
      uniqueWaits: this.getUniqueWaitTiles(waits),
      winTileCountBefore: this.countTilesMatchingIgnoringRed(
        preTsumoHand.tiles,
        winTile,
      ),
      winTileInWaits,
      isShanpon: null,
      sequenceWaitType: null,
    };
  }

  private determineWaitTypeFromWaits(
    facts: WaitFacts,
    winTile: Tile,
    pair: Tile,
    melds: {
      type: "shuntsu" | "koutsu" | "kantsu";
      tiles: readonly Tile[];
      isOpen: boolean;
    }[],
    preferRyanmen: boolean = true,
    handMeldCount: UdonInt = UdonTypeConverters.toUdonInt(0),
  ): "ryanmen" | "kanchan" | "penchan" | "tanki" | "shanpon" | "single" {
    const preferRyanmenForWait =
      preferRyanmen && this.areAllClosedShuntsu(melds);
    const meldsForWait = melds.slice(Number(handMeldCount));

    const waitTypeFromDecomposition = this.determineWaitType(
      pair,
      meldsForWait,
      winTile,
      preferRyanmenForWait,
    );

    if (
      this.isTankiWait(pair, winTile, facts, preferRyanmenForWait, meldsForWait)
    ) {
      return "tanki";
    }

    for (const meld of meldsForWait) {
      if (
        meld.type === "shuntsu" &&
        this.meldContainsWinTileIgnoringRed(meld.tiles, winTile)
      ) {
        return waitTypeFromDecomposition;
      }
    }

    if (facts.isShanpon === null) {
      facts.isShanpon = this.isShanponWait(
        facts.uniqueWaits,
        facts.preTsumoHand,
        winTile,
      );
    }
    if (facts.isShanpon) {
      return "shanpon";
    }

    if (facts.sequenceWaitType === null) {
      // The single-wait shortcut below needs the reading's own wait, so it is
      // left out of what the readings share.
      facts.sequenceWaitType = this.determineSequenceWaitType(
        facts.uniqueWaits,
        facts.preTsumoHand,
        "single",
      );
    }
    let sequenceWaitType = facts.sequenceWaitType;
    if (
      facts.uniqueWaits.length === 1 &&
      (waitTypeFromDecomposition === "ryanmen" ||
        waitTypeFromDecomposition === "kanchan" ||
        waitTypeFromDecomposition === "penchan")
    ) {
      sequenceWaitType = waitTypeFromDecomposition;
    }

    if (!facts.winTileInWaits) {
      return this.determineWaitType(pair, meldsForWait, winTile, preferRyanmen);
    }

    return sequenceWaitType;
  }

  private determineWaitType(
    pair: Tile,
    melds: {
      type: "shuntsu" | "koutsu" | "kantsu";
      tiles: readonly Tile[];
      isOpen: boolean;
    }[],
    winTile: Tile,
    preferRyanmen: boolean = true,
  ): "ryanmen" | "kanchan" | "penchan" | "tanki" | "shanpon" | "single" {
    let bestWaitType:
      | "ryanmen"
      | "kanchan"
      | "penchan"
      | "tanki"
      | "shanpon"
      | "single"
      | null = null;

    for (const meld of melds) {
      if (meld.type === "koutsu") {
        if (Tile.firstTile(meld.tiles).kind === winTile.kind) {
          if (!bestWaitType) bestWaitType = "shanpon";
        }
      }

      if (meld.type === "shuntsu") {
        if (this.meldContainsWinTileIgnoringRed(meld.tiles, winTile)) {
          // 順子は必ず3枚。要素の存在と配列長は typeudon に証明できないので、
          // 取り出して長さ3のリテラルに詰め直してから並べ替える。
          const t0: Tile | undefined = meld.tiles[0];
          const t1: Tile | undefined = meld.tiles[1];
          const t2: Tile | undefined = meld.tiles[2];
          if (t0 === undefined || t1 === undefined || t2 === undefined) {
            throw new Error("Shuntsu must have three tiles");
          }
          const sorted = Tile.sortThreeTiles([t0, t1, t2]);
          let idx = -1;
          for (let i = 0; i < sorted.length; i += 1) {
            if (sorted[i]?.kind === winTile.kind) {
              idx = i;
              break;
            }
          }
          const rank = this.analysisHelpers.getNumericRank(winTile);

          let waitType: "ryanmen" | "kanchan" | "penchan";

          if (idx === 1) {
            waitType = "kanchan";
          } else if (idx === 0) {
            waitType = rank === 7n ? "penchan" : "ryanmen";
          } else {
            waitType = rank === 3n ? "penchan" : "ryanmen";
          }

          if (
            bestWaitType === null ||
            this.getWaitPriority(waitType, preferRyanmen) >
              this.getWaitPriority(bestWaitType, preferRyanmen)
          ) {
            bestWaitType = waitType;
            if (preferRyanmen && waitType === "ryanmen") {
              break;
            }
          }
        }
      }
    }

    if (bestWaitType) return bestWaitType;

    if (pair.kind === winTile.kind) return "tanki";

    return "ryanmen";
  }

  private determineSequenceWaitType(
    waits: Tile[],
    preTsumoHand: Hand,
    waitTypeFromDecomposition:
      | "ryanmen"
      | "kanchan"
      | "penchan"
      | "tanki"
      | "shanpon"
      | "single",
  ): "ryanmen" | "kanchan" | "penchan" {
    const uniqueWaits = this.getUniqueWaitTiles(waits);

    if (uniqueWaits.length === 1) {
      if (
        waitTypeFromDecomposition === "ryanmen" ||
        waitTypeFromDecomposition === "kanchan" ||
        waitTypeFromDecomposition === "penchan"
      ) {
        return waitTypeFromDecomposition;
      }
    }

    if (uniqueWaits.length >= 2) {
      const waitsBySuit = new Map<string, Tile[]>();
      for (const wait of uniqueWaits) {
        if (wait.isNumber()) {
          const bucket = waitsBySuit.get(wait.suit);
          if (bucket === undefined) {
            waitsBySuit.set(wait.suit, [wait]);
          } else {
            bucket.push(wait);
          }
        }
      }

      const suitNames = ["m", "p", "s"];
      for (const suit of suitNames) {
        const suitBucket = waitsBySuit.get(suit);
        if (suitBucket === undefined) {
          continue;
        }
        const suitWaits = Tile.sortTiles(suitBucket);
        if (suitWaits.length >= 2) {
          const unsortedRanks: UdonInt[] = [];
          for (const tile of suitWaits) {
            unsortedRanks.push(this.analysisHelpers.getNumericRank(tile));
          }
          const ranks = this.sortedNumbersAscending(unsortedRanks);

          let hasPreviousRank = false;
          let previousRank = UdonTypeConverters.toUdonInt(0);
          for (const rank of ranks) {
            const before = previousRank;
            previousRank = rank;
            if (!hasPreviousRank) {
              hasPreviousRank = true;
              continue;
            }
            const diff = Number(rank) - Number(before);
            if (diff === 3) {
              return "ryanmen";
            }
            if (diff === 2) {
              return "kanchan";
            }
            if (diff === 1) {
              const minRank = this.minNumber(ranks);
              const maxRank = this.maxNumber(ranks);
              if (minRank === 1n || maxRank === 9n) {
                const preTsumoTiles = preTsumoHand.tiles;
                const suitTiles: Tile[] = [];
                for (const tile of preTsumoTiles) {
                  if (tile.suit === suit) {
                    suitTiles.push(tile);
                  }
                }
                const unsortedSuitRanks: UdonInt[] = [];
                for (const tile of suitTiles) {
                  unsortedSuitRanks.push(
                    this.analysisHelpers.getNumericRank(tile),
                  );
                }
                const suitRanks =
                  this.sortedNumbersAscending(unsortedSuitRanks);

                if (
                  (minRank === 1n &&
                    suitRanks.includes(UdonTypeConverters.toUdonInt(1)) &&
                    suitRanks.includes(UdonTypeConverters.toUdonInt(2))) ||
                  (maxRank === 9n &&
                    suitRanks.includes(UdonTypeConverters.toUdonInt(8)) &&
                    suitRanks.includes(UdonTypeConverters.toUdonInt(9)))
                ) {
                  return "penchan";
                }
              }
            }
          }
        }
      }

      if (uniqueWaits.length === 2) {
        const wait1: Tile | undefined = uniqueWaits[0];
        const wait2: Tile | undefined = uniqueWaits[1];
        if (
          wait1 !== undefined &&
          wait2 !== undefined &&
          wait1.isNumber() &&
          wait2.isNumber() &&
          wait1.suit === wait2.suit
        ) {
          const rank1 = this.analysisHelpers.getNumericRank(wait1);
          const rank2 = this.analysisHelpers.getNumericRank(wait2);
          const diff = Math.abs(Number(rank1) - Number(rank2));
          if (diff === 3) {
            return "ryanmen";
          }
          if (diff === 2) {
            return "kanchan";
          }
        }
      }
    }

    return "ryanmen";
  }

  private isTankiWait(
    pair: Tile,
    winTile: Tile,
    facts: WaitFacts,
    preferRyanmenForWait: boolean,
    meldsForWait: {
      type: "shuntsu" | "koutsu" | "kantsu";
      tiles: readonly Tile[];
      isOpen: boolean;
    }[],
  ): boolean {
    const uniqueWaits = facts.uniqueWaits;
    const winTileCount = facts.winTileCountBefore;

    if (pair.kind === winTile.kind) {
      if (winTileCount === 1n) {
        return true;
      }
      if (
        !(preferRyanmenForWait && uniqueWaits.length > 1 && winTileCount >= 2n)
      ) {
        return true;
      }
    }

    // 要素の存在は typeudon に証明できないので、取り出して存在を確かめる。
    const onlyWait: Tile | undefined = uniqueWaits[0];
    if (
      uniqueWaits.length === 1 &&
      onlyWait !== undefined &&
      pair.kind === onlyWait.kind
    ) {
      return true;
    }

    let winTileInShuntsu = false;
    for (const meld of meldsForWait) {
      if (meld.type === "shuntsu") {
        for (const tile of meld.tiles) {
          if (tile.kind === winTile.kind) {
            winTileInShuntsu = true;
            break;
          }
        }
      }
      if (winTileInShuntsu) {
        break;
      }
    }

    if (pair.kind === winTile.kind && !winTileInShuntsu) {
      return true;
    }

    if (uniqueWaits.length === 1) {
      const wait: Tile | undefined = uniqueWaits[0];
      if (wait !== undefined && pair.kind === wait.kind) {
        return true;
      }
    }

    return false;
  }

  private isShanponWait(
    uniqueWaits: Tile[],
    preTsumoHand: Hand,
    winTile: Tile,
  ): boolean {
    const preTsumoTiles = preTsumoHand.tiles;

    const waitTilesWithPairs: Tile[] = [];
    for (const wait of uniqueWaits) {
      const count = this.countTilesMatchingIgnoringRed(preTsumoTiles, wait);
      if (count >= 2n) {
        waitTilesWithPairs.push(wait);
      }
    }

    for (const wait of waitTilesWithPairs) {
      if (wait.kind !== winTile.kind) {
        return true;
      }
    }
    return false;
  }

  private areAllClosedShuntsu(melds: ExtractedMelds): boolean {
    for (const meld of melds) {
      if (meld.type !== "shuntsu" || meld.isOpen) {
        return false;
      }
    }
    return true;
  }

  private isMenzen(melds: readonly Meld[]): boolean {
    for (const meld of melds) {
      if (meld.isOpen) {
        return false;
      }
    }
    return true;
  }

  private getUniqueWaitTiles(waits: Tile[]): Tile[] {
    const seen = new Array<boolean>(34).fill(false);
    const unique: Tile[] = [];
    for (const wait of waits) {
      if (!seen[Number(wait.kind)]) {
        seen[Number(wait.kind)] = true;
        unique.push(wait);
      }
    }
    return unique;
  }

  private countTilesMatchingIgnoringRed(
    tiles: readonly Tile[],
    target: Tile,
  ): UdonInt {
    let count = 0;
    for (const tile of tiles) {
      if (tile.kind === target.kind) {
        count += 1;
      }
    }
    return UdonTypeConverters.toUdonInt(count);
  }

  private sortedNumbersAscending(values: readonly UdonInt[]): UdonInt[] {
    const result = [...values];
    for (let i = 1; i < result.length; i += 1) {
      const current = result[i];
      if (current === undefined) continue;
      let j = i - 1;
      while (j >= 0) {
        const previous = result[j];
        if (previous === undefined || previous <= current) break;
        result[j + 1] = previous;
        j -= 1;
      }
      result[j + 1] = current;
    }
    return result;
  }

  private minNumber(values: readonly UdonInt[]): UdonInt {
    let min: UdonInt | undefined;
    for (const value of values) {
      if (min === undefined || value < min) {
        min = value;
      }
    }
    if (min === undefined) {
      throw new Error("minNumber requires at least one value");
    }
    return min;
  }

  private maxNumber(values: readonly UdonInt[]): UdonInt {
    let max: UdonInt | undefined;
    for (const value of values) {
      if (max === undefined || value > max) {
        max = value;
      }
    }
    if (max === undefined) {
      throw new Error("maxNumber requires at least one value");
    }
    return max;
  }

  private meldContainsWinTile(
    meldTiles: readonly Tile[],
    winTile: Tile | undefined,
    isTsumo: boolean,
  ): boolean {
    if (!winTile || isTsumo) return false;
    for (const tile of meldTiles) {
      if (tile.kind === winTile.kind) {
        return true;
      }
    }
    return false;
  }

  private meldContainsWinTileIgnoringRed(
    tiles: readonly Tile[],
    winTile: Tile,
  ): boolean {
    for (const tile of tiles) {
      if (tile.kind === winTile.kind) {
        return true;
      }
    }
    return false;
  }

  private getWaitPriority(
    type: Exclude<WinDecomposition["waitType"], "single">,
    preferRyanmen: boolean,
  ): UdonInt {
    if (preferRyanmen) {
      if (type === "ryanmen") return UdonTypeConverters.toUdonInt(5);
      if (type === "penchan") return UdonTypeConverters.toUdonInt(4);
      if (type === "kanchan") return UdonTypeConverters.toUdonInt(3);
      if (type === "shanpon") return UdonTypeConverters.toUdonInt(2);
      return UdonTypeConverters.toUdonInt(1);
    }
    if (type === "penchan") return UdonTypeConverters.toUdonInt(5);
    if (type === "kanchan") return UdonTypeConverters.toUdonInt(4);
    if (type === "tanki") return UdonTypeConverters.toUdonInt(3);
    if (type === "shanpon") return UdonTypeConverters.toUdonInt(2);
    return UdonTypeConverters.toUdonInt(1);
  }
}
