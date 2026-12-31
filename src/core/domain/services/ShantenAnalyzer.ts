import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { LRUCache } from "../utils/LRUCache";
import type { Meld } from "../value-objects/Meld";
import { PlayerCount } from "../value-objects/PlayerCount";
import { Tile, type TileCode, type TileCounts } from "../value-objects/Tile";
import { TileCountingHelpers } from "../yaku/helpers/TileCountingHelpers";
import { hasMeldTileShape } from "./MeldTileShape";
import { SHANTEN_SUIT_TRANSITIONS } from "./ShantenSuitTransitions";

/** A fixed meld (including a closed kan) makes the two special forms unavailable. */
export const SHANTEN_UNAVAILABLE = 99;

export type ShantenResult = {
  shanten: number;
  standard: number;
  chiitoitsu: number;
  kokushi: number;
};

export type EffectiveTile = {
  /** Normalized kind; red and ordinary copies share the remaining count. */
  tile: Tile;
  remaining: number;
};

export type UkeireResult = {
  shape: ShantenResult;
  effectiveTiles: EffectiveTile[];
  ukeire: number;
};

export type DiscardUkeireResult = {
  discard: Tile;
  analysis: UkeireResult;
};

type Workspace = {
  counts: TileCounts;
  capacity: TileCounts;
  remaining: TileCounts;
  meldsNeeded: number;
};

type ShapeProfile = {
  cost: number;
  masks: number[];
};

// A suit profile stores minimum missing tiles and the union of missing ranks
// across all equally good complete targets. Nine rank bits fit below bit 9.
const MASK = 511;
const INFINITY = 8192; // 16 missing tiles; a complete target has at most 14.
const STATE_COUNT = 256;

export class ShantenAnalyzer {
  // Only immutable suit profiles enter this instance-owned bounded cache.
  // Keys include normalized counts, target capacity, and remaining meld count.
  private suitCache = new LRUCache<number[]>(128);

  /** A post-draw or post-call hand has 14 equivalent tiles to choose a discard. */
  static hasDiscardShape(tileCount: number, meldCount: number): boolean {
    return meldCount <= 4 && tileCount + meldCount * 3 === 14;
  }

  clearCaches(): void {
    this.suitCache.clear();
  }

  /**
   * Analyze a 13- or 14-equivalent-tile hand. On a 14-tile hand the result
   * includes shape only (no next draw); use analyzeDiscard for ukeire.
   *
   * visibleTiles contains additional known physical tiles, excluding one's
   * concealed tiles and melds. Include rivers (except tiles moved to melds),
   * other players' exposed melds, indicators and extracted norths as known.
   * Never supply a hidden wall or opponents' concealed tiles.
   */
  analyze(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    playerCount: PlayerCount = PlayerCount.Four,
  ): UkeireResult {
    return this.run(
      this.beginAnalysis(tiles, melds, visibleTiles, playerCount),
    );
  }

  /** Snapshot only supplied information, then advance by one rank per call. */
  beginAnalysis(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    playerCount: PlayerCount = PlayerCount.Four,
  ): ShantenWork {
    const workspace = this.workspace(tiles, melds, visibleTiles, playerCount);
    return this.work(
      workspace.counts,
      workspace,
      tiles.length + melds.length * 3 === 13,
    );
  }

  /** Start a snapshot for a held physical discard; retain the discard in the caller. */
  beginDiscard(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    discard: Tile,
    playerCount: PlayerCount = PlayerCount.Four,
  ): ShantenWork {
    const workspace = this.workspace(tiles, melds, visibleTiles, playerCount);
    if (!ShantenAnalyzer.hasDiscardShape(tiles.length, melds.length)) {
      throw new Error("Discard analysis requires 14 equivalent tiles");
    }
    for (const tile of tiles) {
      if (tile.code === discard.code) {
        return this.work(
          Tile.countsWith(workspace.counts, Number(discard.kind), -1),
          workspace,
          true,
        );
      }
    }
    throw new Error("Discard tile is not held");
  }

  /** Stable unique physical discard codes, keeping red/ordinary distinct. */
  discardCandidates(tiles: readonly Tile[]): Tile[] {
    const result: Tile[] = [];
    const seen = new Set<UdonInt>();
    for (const tile of tiles) {
      if (seen.has(tile.code)) continue;
      seen.add(tile.code);
      result.push(tile);
    }
    return result;
  }

  /**
   * Synchronous convenience. Use beginDiscard and advance in Udon frame loops.
   * The caller chooses legal discards (riichi/kuikae etc. remain game rules).
   * A discarded tile remains known, so available inventory is unchanged.
   */
  analyzeDiscard(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    discard: Tile,
    playerCount: PlayerCount = PlayerCount.Four,
  ): DiscardUkeireResult {
    return {
      discard,
      analysis: this.run(
        this.beginDiscard(tiles, melds, visibleTiles, discard, playerCount),
      ),
    };
  }

  /**
   * Synchronous convenience for Node/review; Udon callers should use beginDiscard.
   * If supplied, legalDiscards limits work to held physical codes approved by turn rules.
   */
  analyzeDiscards(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    playerCount: PlayerCount = PlayerCount.Four,
    legalDiscards?: readonly TileCode[],
  ): DiscardUkeireResult[] {
    const workspace = this.workspace(tiles, melds, visibleTiles, playerCount);
    if (!ShantenAnalyzer.hasDiscardShape(tiles.length, melds.length)) {
      throw new Error("Discard analysis requires 14 equivalent tiles");
    }
    const results: DiscardUkeireResult[] = [];
    const kinds = new Map<UdonInt, UkeireResult>();
    for (const discard of this.discardCandidates(tiles)) {
      if (
        legalDiscards !== undefined &&
        !legalDiscards.includes(discard.code)
      ) {
        continue;
      }
      let analysis = kinds.get(discard.kind);
      if (analysis === undefined) {
        const result = this.discardFromWorkspace(workspace, discard);
        analysis = result.analysis;
        kinds.set(discard.kind, analysis);
      }
      // Do not expose a shared mutable result for red/ordinary discards.
      const effectiveTiles: EffectiveTile[] = [];
      for (const entry of analysis.effectiveTiles) {
        effectiveTiles.push({ tile: entry.tile, remaining: entry.remaining });
      }
      results.push({
        discard,
        analysis: {
          shape: {
            shanten: analysis.shape.shanten,
            standard: analysis.shape.standard,
            chiitoitsu: analysis.shape.chiitoitsu,
            kokushi: analysis.shape.kokushi,
          },
          effectiveTiles,
          ukeire: analysis.ukeire,
        },
      });
    }
    return results;
  }

  private discardFromWorkspace(
    workspace: Workspace,
    discard: Tile,
  ): DiscardUkeireResult {
    const counts = Tile.countsWith(workspace.counts, Number(discard.kind), -1);
    return { discard, analysis: this.run(this.work(counts, workspace, true)) };
  }

  private workspace(
    tiles: readonly Tile[],
    melds: readonly Meld[],
    visibleTiles: readonly Tile[],
    playerCount: PlayerCount,
  ): Workspace {
    const size = tiles.length + melds.length * 3;
    if (melds.length > 4 || (size !== 13 && size !== 14)) {
      throw new Error("Shanten requires 13 or 14 equivalent tiles");
    }
    if (playerCount !== PlayerCount.Three && playerCount !== PlayerCount.Four) {
      throw new Error("Invalid player count");
    }
    const meldCounts = Tile.createCounts();
    for (const meld of melds) {
      if (meld.type === "pair" || !hasMeldTileShape(meld.type, meld.tiles)) {
        throw new Error("Invalid fixed meld");
      }
      for (const tile of meld.tiles) {
        const kind = Number(tile.kind);
        if (kind < 0 || kind >= 34) throw new Error("Invalid tile kind");
        meldCounts[kind] = UdonTypeConverters.toUdonInt(
          Tile.countAt(meldCounts, kind) + 1n,
        );
      }
    }
    const counts = TileCountingHelpers.countTilesWithRedNormalization(tiles);
    const visible =
      TileCountingHelpers.countTilesWithRedNormalization(visibleTiles);
    const capacity = Tile.createCounts();
    const remaining = Tile.createCounts();
    for (let kind = 0; kind < 34; kind++) {
      const inventory = Tile.copiesInWall(
        UdonTypeConverters.toUdonInt(kind),
        playerCount === PlayerCount.Three,
      );
      const cap = inventory - Number(Tile.countAt(meldCounts, kind));
      const left =
        cap -
        Number(Tile.countAt(counts, kind)) -
        Number(Tile.countAt(visible, kind));
      if (left < 0) throw new Error("Known tiles exceed legal inventory");
      capacity[kind] = UdonTypeConverters.toUdonInt(cap);
      remaining[kind] = UdonTypeConverters.toUdonInt(left);
    }
    return { counts, capacity, remaining, meldsNeeded: 4 - melds.length };
  }

  private work(
    counts: TileCounts,
    workspace: Workspace,
    includeDraws: boolean,
  ): ShantenWork {
    return new ShantenWork(
      counts,
      workspace.capacity,
      workspace.remaining,
      workspace.meldsNeeded,
      includeDraws,
      this.suitCache,
    );
  }

  private run(work: ShantenWork): UkeireResult {
    while (!work.advance()) {
      // The same bounded step is available to frame-based consumers.
    }
    return work.result();
  }
}

/**
 * An isolated snapshot. Each advance visits at most 201 transitions (one rank)
 * or uses one cached suit. Call result only after advance returns true.
 */
export class ShantenWork {
  private suit = 0;
  private rank = 0;
  private key = "";
  private state: number[] = [];
  private man: number[] = [];
  private pin: number[] = [];
  private sou: number[] = [];
  private honor: number[] = [];

  constructor(
    private readonly counts: TileCounts,
    private readonly capacity: TileCounts,
    private readonly remaining: TileCounts,
    private readonly needed: number,
    private readonly includeDraws: boolean,
    private readonly cache: LRUCache<number[]>,
  ) {}

  advance(): boolean {
    if (this.suit === 4) return true;
    const suit = this.suit;
    const length = suit === 3 ? 7 : 9;
    const offset = suit * 9;
    if (this.rank === 0) {
      let key = `${length}:${this.needed}:`;
      for (let rank = 0; rank < length; rank++) {
        key += `${String(Tile.countAt(this.counts, offset + rank))}${String(Tile.countAt(this.capacity, offset + rank))}`;
      }
      const cached = this.cache.get(key);
      if (cached !== undefined) {
        this.acceptProfile(cached);
        return this.suit === 4;
      }
      this.key = key;
      const initial = new Array<number>(STATE_COUNT).fill(INFINITY);
      initial[0] = 0;
      this.state = initial;
    }
    const rank = this.rank;
    const held = Number(Tile.countAt(this.counts, offset + rank));
    const cap = Number(Tile.countAt(this.capacity, offset + rank));
    const allowStarts = suit !== 3 && rank < length - 2;
    const next = this.advanceRank(
      this.state,
      held,
      cap,
      1 << rank,
      allowStarts,
    );
    this.state = next;
    this.rank = rank + 1;
    if (this.rank === length) {
      const profile = new Array<number>(10).fill(INFINITY);
      for (let index = 0; index < 10; index++) {
        const value = next[index * 25];
        if (value === undefined) throw new Error("Missing final suit state");
        profile[index] = value;
      }
      this.cache.set(this.key, profile);
      this.acceptProfile(profile);
    }
    return this.suit === 4;
  }

  private acceptProfile(profile: number[]): void {
    if (this.suit === 0) this.man = profile;
    else if (this.suit === 1) this.pin = profile;
    else if (this.suit === 2) this.sou = profile;
    else this.honor = profile;
    this.suit++;
    this.rank = 0;
  }

  /** Propagate min cost and union of deficit ranks through the fixed transition graph. */
  private advanceRank(
    current: number[],
    held: number,
    cap: number,
    bit: number,
    allowStarts: boolean,
  ): number[] {
    const next = new Array<number>(STATE_COUNT).fill(INFINITY);
    const limit = (this.needed + 1) * 50;
    for (const encoded of SHANTEN_SUIT_TRANSITIONS) {
      if (!allowStarts && encoded >= 524288) continue;
      const target = (encoded >>> 16) & 7;
      if (target > cap) continue;
      const to = (encoded >>> 8) & 255;
      if (to >= limit) continue;
      const from = encoded & 255;
      const old = current[from];
      if (old === undefined) throw new Error("Missing previous suit state");
      if (old === INFINITY) continue;
      const deficit = target > held ? target - held : 0;
      const cost = (old >>> 9) + deficit;
      const mask = (old & MASK) | (deficit > 0 ? bit : 0);
      if (to < 0 || to >= STATE_COUNT)
        throw new Error("Invalid suit transition");
      const before = next[to];
      if (before === undefined) throw new Error("Missing next suit state");
      if (cost < before >>> 9) {
        next[to] = (cost << 9) | mask;
      } else if (cost === before >>> 9) {
        next[to] = before | mask;
      }
    }
    return next;
  }

  /** Fresh result; callers cannot mutate memoized profiles or another result. */
  result(): UkeireResult {
    if (this.suit !== 4) throw new Error("Shanten analysis is incomplete");
    const counts = this.counts;
    const standard = this.standardProfile(this.needed);
    const chiitoitsu = this.chiitoitsuProfile(counts, this.needed);
    const kokushi = this.kokushiProfile(counts, this.needed);
    const best = Math.min(standard.cost, chiitoitsu.cost, kokushi.cost);
    const effectiveTiles: EffectiveTile[] = [];
    let ukeire = 0;
    if (this.includeDraws && best > 0) {
      for (let suit = 0; suit < 4; suit++) {
        let mask = 0;
        if (standard.cost === best) mask |= standard.masks[suit] ?? 0;
        if (chiitoitsu.cost === best) mask |= chiitoitsu.masks[suit] ?? 0;
        if (kokushi.cost === best) mask |= kokushi.masks[suit] ?? 0;
        const length = suit === 3 ? 7 : 9;
        for (let rank = 0; rank < length; rank++) {
          if ((mask & (1 << rank)) === 0) continue;
          const kind = suit * 9 + rank;
          const remaining = Number(Tile.countAt(this.remaining, kind));
          if (remaining <= 0) continue;
          effectiveTiles.push({
            tile: Tile.fromKind(UdonTypeConverters.toUdonInt(kind)),
            remaining,
          });
          ukeire += remaining;
        }
      }
    }
    return {
      shape: {
        shanten: best - 1,
        standard: standard.cost - 1,
        chiitoitsu: chiitoitsu.cost - 1,
        kokushi: kokushi.cost - 1,
      },
      effectiveTiles,
      ukeire,
    };
  }

  private standardProfile(needed: number): ShapeProfile {
    const man = this.man;
    const pin = this.pin;
    const sou = this.sou;
    const honor = this.honor;
    let best = SHANTEN_UNAVAILABLE + 1;
    let manMask = 0;
    let pinMask = 0;
    let souMask = 0;
    let honorMask = 0;
    // Partition the remaining melds and exactly one pair across four suits.
    for (let m = 0; m <= needed; m++) {
      for (let p = 0; p <= needed - m; p++) {
        for (let s = 0; s <= needed - m - p; s++) {
          const h = needed - m - p - s;
          for (let head = 0; head < 4; head++) {
            const a = man[m * 2 + (head === 0 ? 1 : 0)];
            const b = pin[p * 2 + (head === 1 ? 1 : 0)];
            const c = sou[s * 2 + (head === 2 ? 1 : 0)];
            const d = honor[h * 2 + (head === 3 ? 1 : 0)];
            if (
              a === undefined ||
              b === undefined ||
              c === undefined ||
              d === undefined ||
              a === INFINITY ||
              b === INFINITY ||
              c === INFINITY ||
              d === INFINITY
            )
              continue;
            const cost = (a >>> 9) + (b >>> 9) + (c >>> 9) + (d >>> 9);
            if (cost < best) {
              best = cost;
              manMask = 0;
              pinMask = 0;
              souMask = 0;
              honorMask = 0;
            }
            if (cost === best) {
              manMask |= a & MASK;
              pinMask |= b & MASK;
              souMask |= c & MASK;
              honorMask |= d & MASK;
            }
          }
        }
      }
    }
    return { cost: best, masks: [manMask, pinMask, souMask, honorMask] };
  }

  private chiitoitsuProfile(counts: TileCounts, needed: number): ShapeProfile {
    const masks = new Array<number>(4).fill(0);
    if (needed !== 4) return { cost: SHANTEN_UNAVAILABLE + 1, masks };
    let pairs = 0;
    let singles = 0;
    for (let kind = 0; kind < 34; kind++) {
      const count = Tile.countAt(counts, kind);
      if (count >= 2n) pairs++;
      else if (count === 1n) singles++;
    }
    const missingPairs = Math.max(0, 7 - pairs);
    const cost = missingPairs + Math.max(0, missingPairs - singles);
    // Prefer existing pairs, then singles, then absent kinds. Every tie at
    // the cutoff can participate in an optimal target; illegal kinds have
    // zero remaining inventory and are filtered by the caller.
    if (missingPairs > 0) {
      for (let suit = 0; suit < 4; suit++) {
        let mask = 0;
        for (let rank = 0; rank < (suit === 3 ? 7 : 9); rank++) {
          const count = Tile.countAt(counts, suit * 9 + rank);
          if (count === 1n || (count === 0n && missingPairs > singles)) {
            mask |= 1 << rank;
          }
        }
        masks[suit] = mask;
      }
    }
    return { cost, masks };
  }

  private kokushiProfile(counts: TileCounts, needed: number): ShapeProfile {
    const masks = new Array<number>(4).fill(0);
    if (needed !== 4) return { cost: SHANTEN_UNAVAILABLE + 1, masks };
    let distinct = 0;
    let pair = false;
    for (let suit = 0; suit < 4; suit++) {
      for (let rank = 0; rank < (suit === 3 ? 7 : 9); rank++) {
        if (suit !== 3 && rank !== 0 && rank !== 8) continue;
        const count = Tile.countAt(counts, suit * 9 + rank);
        if (count > 0n) distinct++;
        if (count > 1n) pair = true;
      }
    }
    for (let suit = 0; suit < 4; suit++) {
      let mask = 0;
      for (let rank = 0; rank < (suit === 3 ? 7 : 9); rank++) {
        if (suit !== 3 && rank !== 0 && rank !== 8) continue;
        if (!pair || Tile.countAt(counts, suit * 9 + rank) === 0n) {
          mask |= 1 << rank;
        }
      }
      masks[suit] = mask;
    }
    return { cost: 13 - distinct + (pair ? 0 : 1), masks };
  }
}
