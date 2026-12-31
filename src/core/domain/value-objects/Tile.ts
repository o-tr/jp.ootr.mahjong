import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { type Honor, MahjongConstants, type Suit } from "../../config/mahjong";

// --- ID type aliases ---
export type TileKind = UdonInt; // 0-33: red-normalized tile identity
export type TileCode = UdonInt; // 0-36: tile identity distinguishing red 5
export type TileCounts = UdonInt[]; // length-34 array indexed by TileKind

// Physical wall inventory shared by kind membership, copies, and total size.
const LAST_WALL_KIND = 33;
const FIRST_REMOVED_MANZU_KIND = 1;
const LAST_REMOVED_MANZU_KIND = 7;
const COPIES_PER_KIND = 4;

// --- Lookup tables ---

/** Honor tile names indexed by (kind - 27) */
const HONOR_NAMES: readonly Honor[] = ["E", "S", "W", "N", "Wh", "G", "R"];

// Internal parser failures are disjoint from every physical code (0-36).
const INVALID_TILE_STRING = -1;
const INVALID_HONOR = -2;
const INVALID_SUIT = -3;
const INVALID_RANK = -4;

/** TileCode → string lookup table */
const ID_TO_STRING: string[] = [
  "1m",
  "2m",
  "3m",
  "4m",
  "5m",
  "6m",
  "7m",
  "8m",
  "9m", // 0-8: man
  "1p",
  "2p",
  "3p",
  "4p",
  "5p",
  "6p",
  "7p",
  "8p",
  "9p", // 9-17: pin
  "1s",
  "2s",
  "3s",
  "4s",
  "5s",
  "6s",
  "7s",
  "8s",
  "9s", // 18-26: sou
  "1z",
  "2z",
  "3z",
  "4z",
  "5z",
  "6z",
  "7z", // 27-33: honors
  "0m",
  "0p",
  "0s", // 34-36: red 5
];

export class Tile {
  readonly kind: TileKind;
  readonly code: TileCode;
  readonly isRed: boolean;

  private constructor(kind: TileKind, code: TileCode, isRed: boolean) {
    this.kind = kind;
    this.code = code;
    this.isRed = isRed;
  }

  // --- Computed getters (derived from kind) ---

  get suit(): Suit | Honor {
    const k = Number(this.kind);
    if (k < 9) return "m";
    if (k < 18) return "p";
    if (k < 27) return "s";
    // Every Tile is built by _getInstances with kind 0-33, so this never
    // throws; the branch states the upper bound the index depends on.
    const honor = HONOR_NAMES[k - 27];
    if (honor === undefined) {
      throw new Error(`Invalid TileKind: ${k}`);
    }
    return honor;
  }

  get rank(): string | null {
    return Number(this.kind) < 27 ? String((Number(this.kind) % 9) + 1) : null;
  }

  equals(other: Tile): boolean {
    return this.code === other.code;
  }

  /** Number of canonical physical codes, including the red-five codes. */
  static physicalCodeCount(): number {
    return ID_TO_STRING.length;
  }

  /** Canonical physical tile name, excluding non-tile codes and invalid numbers. */
  static stringForCode(code: number): string | null {
    if (!Number.isInteger(code) || code < 0 || code >= ID_TO_STRING.length) {
      return null;
    }
    const name = ID_TO_STRING[code];
    return name === undefined ? null : name;
  }

  toString(): string {
    const c = Number(this.code);
    // Unreachable for the same reason as in `suit`: codes are 0-36.
    const name = Tile.stringForCode(c);
    if (name === null) {
      throw new Error(`Invalid TileCode: ${c}`);
    }
    return name;
  }

  /** Physical tile code for the exact canonical spelling, or null. */
  static codeForString(str: string): number | null {
    const code = Tile.parsePhysicalCode(str);
    return code < 0 ? null : code;
  }

  private static parsePhysicalCode(str: string): number {
    if (str.length < 2) return INVALID_TILE_STRING;

    // Preserve the single-digit grammar without constructing rank/suit strings.
    const rank = str.length === 2 ? str.charCodeAt(0) - 48 : -1;
    const suit = str.charCodeAt(str.length - 1);
    if (suit === 122) {
      // z
      return rank >= 1 && rank <= 7 ? 26 + rank : INVALID_HONOR;
    }

    let base = -1;
    if (suit === 109)
      base = 0; // m
    else if (suit === 112)
      base = 9; // p
    else if (suit === 115) base = 18; // s
    if (base < 0) return INVALID_SUIT;
    if (rank === 0) return Tile.redCodeForKind(base + 4);
    return rank >= 1 && rank <= 9 ? base + rank - 1 : INVALID_RANK;
  }

  static parse(str: string): Tile {
    const code = Tile.parsePhysicalCode(str);
    if (code === INVALID_TILE_STRING) {
      throw new Error(`Invalid tile string: ${str}`);
    }
    if (code === INVALID_HONOR) {
      throw new Error(`Invalid honor tile: ${str}`);
    }
    if (code === INVALID_SUIT) {
      throw new Error(`Invalid suit: ${str.slice(-1)}`);
    }
    if (code === INVALID_RANK) {
      throw new Error(
        `Invalid rank for suit ${str.slice(-1)}: ${str.slice(0, -1)}`,
      );
    }
    return Tile.fromCode(UdonTypeConverters.toUdonInt(code));
  }

  // --- Factory methods ---

  /** Physical red code for a normalized kind, or -1 when no red tile exists. */
  static redCodeForKind(kind: number): number {
    if (kind === 4) return 34;
    if (kind === 13) return 35;
    if (kind === 22) return 36;
    return -1;
  }

  static fromKind(kind: TileKind, isRed?: boolean): Tile {
    const k = Number(kind);
    if (k < 0 || k > 33) {
      throw new Error(`Invalid TileKind: ${k}`);
    }
    if (isRed) {
      const code = Tile.redCodeForKind(k);
      if (code < 0) {
        throw new Error(`Only 5m/5p/5s can be red, got kind=${k}`);
      }
      return Tile.instanceAt(code);
    }
    return Tile.instanceAt(k);
  }

  static fromCode(code: TileCode | undefined): Tile {
    // 配列の要素は behaviour 間を穴ごと運ばれうるので、型 TileCode のままだと
    // typeudon が for-of の要素を渡すことを断る。
    if (code === undefined) {
      throw new Error("Tile code is missing");
    }
    const c = Number(code);
    if (c < 0 || c > 36) {
      throw new Error(`Invalid TileCode: ${c}`);
    }
    return Tile.instanceAt(c);
  }

  // --- Flyweight instances (lazy) ---

  private static instanceAt(code: number): Tile {
    const instances = Tile._getInstances();
    if (code < 0 || code >= instances.length) {
      throw new Error(`Invalid TileCode: ${code}`);
    }
    const tile = instances[code];
    if (tile === undefined) {
      throw new Error(`Missing tile instance: ${code}`);
    }
    return tile;
  }

  private static _instances: Tile[] | null = null;

  private static _getInstances(): Tile[] {
    if (Tile._instances !== null) return Tile._instances;
    const instances: Tile[] = [];
    // Codes 0-33: non-red tiles
    for (let i = 0; i < 34; i += 1) {
      instances.push(
        new Tile(
          UdonTypeConverters.toUdonInt(i),
          UdonTypeConverters.toUdonInt(i),
          false,
        ),
      );
    }
    // Codes 34-36: red 5m, 5p, 5s
    for (let suitIdx = 0; suitIdx < 3; suitIdx += 1) {
      const kind = UdonTypeConverters.toUdonInt(suitIdx * 9 + 4);
      instances.push(
        new Tile(kind, UdonTypeConverters.toUdonInt(34 + suitIdx), true),
      );
    }
    Tile._instances = instances;
    return instances;
  }

  // --- Instance predicates ---

  isTerminal(): boolean {
    return Tile.isTerminalKind(this.kind);
  }

  isSimple(): boolean {
    return Tile.isNumberKind(this.kind) && !Tile.isTerminalKind(this.kind);
  }

  isNumber(): boolean {
    return Tile.isNumberKind(this.kind);
  }

  isHonor(): boolean {
    return Tile.isHonorKind(this.kind);
  }

  isWind(): boolean {
    return Tile.isWindKind(this.kind);
  }

  isDragon(): boolean {
    return Tile.isDragonKind(this.kind);
  }

  // --- Static ID arithmetic helpers ---

  static isNumberKind(kind: TileKind): boolean {
    return Number(kind) < 27;
  }

  static isHonorKind(kind: TileKind): boolean {
    return Number(kind) >= 27;
  }

  static rankFromKind(kind: TileKind): UdonInt {
    if (Number(kind) >= 27) {
      throw new Error(`rankFromKind called on honor kind: ${kind}`);
    }
    return UdonTypeConverters.toUdonInt((Number(kind) % 9) + 1);
  }

  static suitIndexFromKind(kind: TileKind): UdonInt {
    return Number(kind) < 27
      ? UdonTypeConverters.toUdonInt(Math.floor(Number(kind) / 9))
      : UdonTypeConverters.toUdonInt(3);
  }

  static isTerminalKind(kind: TileKind): boolean {
    const k = Number(kind);
    return k < 27 && (k % 9 === 0 || k % 9 === 8);
  }

  /** A wind name's red-normalized tile kind, following the canonical wind order. */
  static kindFromWind(wind: string | null): number | undefined {
    if (wind === null) return undefined;
    const winds: readonly string[] = MahjongConstants.getWinds();
    const index = winds.indexOf(wind);
    return index < 0 ? undefined : 27 + index;
  }

  static isWindKind(kind: TileKind): boolean {
    const k = Number(kind);
    return k >= 27 && k <= 30;
  }

  static isDragonKind(kind: TileKind): boolean {
    return Number(kind) >= 31;
  }

  /** Whether this red-normalized kind exists in the selected wall inventory. */
  static isKindInWall(kind: TileKind, reducedManzu: boolean): boolean {
    const k = Number(kind);
    return (
      k >= 0 &&
      k <= LAST_WALL_KIND &&
      (!reducedManzu ||
        k < FIRST_REMOVED_MANZU_KIND ||
        k > LAST_REMOVED_MANZU_KIND)
    );
  }

  /** Physical copies of this normalized kind; red five is part of its four copies. */
  static copiesInWall(kind: TileKind, reducedManzu: boolean): number {
    return Tile.isKindInWall(kind, reducedManzu) ? COPIES_PER_KIND : 0;
  }

  static redCopiesInWall(
    kind: TileKind,
    reducedManzu: boolean,
    redFives: boolean,
  ): number {
    return redFives &&
      Tile.redCodeForKind(Number(kind)) >= 0 &&
      Tile.isKindInWall(kind, reducedManzu)
      ? 1
      : 0;
  }

  /** Count one exact physical code in the declared wall, without building it. */
  static physicalCopiesInWall(
    tile: Tile,
    reducedManzu: boolean,
    redFives: boolean,
  ): number {
    const red = Tile.redCopiesInWall(tile.kind, reducedManzu, redFives);
    return tile.isRed ? red : Tile.copiesInWall(tile.kind, reducedManzu) - red;
  }

  /**
   * A publicly committed quartet reveals its kind and all four copies.
   * Its red count follows only from the declared inventory, not meld details.
   * Keep four observations even for a forbidden kind so stock validation can
   * reject it instead of silently losing the invalid evidence.
   */
  static appendKnownQuartet(
    visible: Tile[],
    kind: TileKind,
    reducedManzu: boolean,
    redFives: boolean,
  ): void {
    const red = Tile.redCopiesInWall(kind, reducedManzu, redFives);
    for (let i = 0; i < 4; i++)
      visible.push(Tile.fromKind(kind, i < red || undefined));
  }

  /** Total physical wall copies, including the dead wall and red fives. */
  static totalWallCopies(reducedManzu: boolean): number {
    const omittedKinds = reducedManzu
      ? LAST_REMOVED_MANZU_KIND - FIRST_REMOVED_MANZU_KIND + 1
      : 0;
    return (LAST_WALL_KIND + 1 - omittedKinds) * COPIES_PER_KIND;
  }

  /**
   * Dora kind for an indicator. In three-player games 2m-8m are not in the
   * wall, so a 1m indicator points at 9m (and 9m at 1m).
   */
  static nextDoraKind(kind: TileKind, isThreePlayer = false): TileKind {
    const k = Number(kind);
    if (isThreePlayer && k === 0) {
      return UdonTypeConverters.toUdonInt(8);
    }
    if (k < 27) {
      // Number tile: wrap 9→1 within same suit
      return UdonTypeConverters.toUdonInt(k % 9 === 8 ? k - 8 : k + 1);
    }
    if (k <= 30) {
      // Wind: E→S→W→N→E
      return UdonTypeConverters.toUdonInt(((k - 27 + 1) % 4) + 27);
    }
    // Dragon: Wh→G→R→Wh
    return UdonTypeConverters.toUdonInt(((k - 31 + 1) % 3) + 31);
  }

  // --- TileCounts utilities ---

  static createCounts(): TileCounts {
    // Allocated at full length and filled in one call: growing an empty array
    // element by element costs about twenty times as many Udon instructions.
    return new Array<UdonInt>(34).fill(
      UdonTypeConverters.toUdonInt(0),
    ) as TileCounts;
  }

  /**
   * Reads one slot of a TileCounts. The branches state the bounds (34 slots,
   * all present) that the VRChat port needs to prove an indexed read.
   */
  static countAt(counts: TileCounts, kind: number): UdonInt {
    if (kind < 0 || kind > 33) {
      throw new Error(`Invalid TileKind: ${kind}`);
    }
    const count = counts[kind];
    if (count === undefined) {
      throw new Error(`Missing tile count: ${kind}`);
    }
    return count;
  }

  /**
   * The first tile of a non-empty list. Taken with a for-of rather than
   * `tiles[0]`: the VRChat port cannot prove an indexed read in bounds inside
   * try/catch, but it accepts a loop over the elements.
   */
  static firstTile(tiles: readonly Tile[]): Tile {
    for (const tile of tiles) {
      return tile;
    }
    throw new Error("Expected at least one tile");
  }

  /**
   * A copy of `counts` with `delta` added to one slot. Built into a fresh
   * array: the VRChat port cannot prove an indexed write into a TileCounts it
   * received as an argument.
   */
  static countsWith(
    counts: TileCounts,
    kind: number,
    delta: number,
  ): TileCounts {
    const result = Tile.createCounts();
    for (let i = 0; i < 34; i += 1) {
      const count = Tile.countAt(counts, i);
      if (i === kind) {
        result[i] = UdonTypeConverters.toUdonInt(Number(count) + delta);
      } else {
        result[i] = count;
      }
    }
    return result;
  }

  static cloneCounts(c: TileCounts): TileCounts {
    const clone = Tile.createCounts();
    for (let i = 0; i < 34; i += 1) {
      const count = c[i];
      if (count !== undefined) clone[i] = count;
    }
    return clone;
  }

  static countFromTiles(tiles: readonly Tile[]): TileCounts {
    const counts = Tile.createCounts();
    for (let i = 0; i < tiles.length; i += 1) {
      const tile = tiles[i];
      if (tile === undefined) continue;
      const k = Number(tile.kind);
      // Unreachable for the same reason as in `suit`: kinds are 0-33. The
      // branch states the bound the store below depends on.
      if (k < 0 || k > 33) {
        throw new Error(`Invalid TileKind: ${k}`);
      }
      counts[k] = UdonTypeConverters.toUdonInt(Tile.countAt(counts, k) + 1n);
    }
    return counts;
  }

  // --- Compare & sort ---

  static compare(a: Tile, b: Tile): UdonInt {
    const kindDiff = Number(a.kind) - Number(b.kind);
    if (kindDiff !== 0) return UdonTypeConverters.toUdonInt(kindDiff);
    // Same kind: red before non-red
    if (a.isRed === b.isRed) return UdonTypeConverters.toUdonInt(0);
    return a.isRed
      ? UdonTypeConverters.toUdonInt(-1)
      : UdonTypeConverters.toUdonInt(1);
  }

  /**
   * UdonSharp互換のため、比較関数を引数に取る `Array.prototype.sort` を避ける。
   * Tile.compare を用いた挿入ソートで並び替えた新しい配列を返す。
   * ほぼソート済みデータ（麻雀手牌）では O(n) に近い。
   */
  static sortTiles(tiles: readonly Tile[]): Tile[] {
    const result = [...tiles];
    for (let i = 1; i < result.length; i += 1) {
      const current = result[i];
      if (current === undefined) continue;
      let j = i - 1;
      while (j >= 0) {
        const previous = result[j];
        if (previous === undefined || Tile.compare(previous, current) <= 0n) {
          break;
        }
        result[j + 1] = previous;
        j -= 1;
      }
      result[j + 1] = current;
    }
    return result;
  }

  /**
   * Sort exactly three tiles with a fixed compare network.
   */
  static sortThreeTiles(tiles: [Tile, Tile, Tile]): [Tile, Tile, Tile] {
    let a = tiles[0];
    let b = tiles[1];
    let c = tiles[2];
    let t: Tile;
    if (Tile.compare(a, b) > 0n) {
      t = a;
      a = b;
      b = t;
    }
    if (Tile.compare(b, c) > 0n) {
      t = b;
      b = c;
      c = t;
    }
    if (Tile.compare(a, b) > 0n) {
      t = a;
      a = b;
      b = t;
    }
    tiles[0] = a;
    tiles[1] = b;
    tiles[2] = c;
    return tiles;
  }

  isDoraIndicatorFor(tile: Tile): boolean {
    return Tile.nextDoraKind(this.kind) === tile.kind;
  }
}
