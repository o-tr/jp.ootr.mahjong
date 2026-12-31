import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { IRandomGenerator } from "../../application/ports/IRandomGenerator";
import { type RuleSet, RuleSets } from "../../config/RuleSet";
import {
  canTakeWallReplacement,
  takeWallReplacement,
} from "../services/WallReplacement";
import type { PlayerCount } from "../value-objects/PlayerCount";
import { Tile } from "../value-objects/Tile";

export class Wall {
  private readonly _tiles: Tile[];
  private readonly _deadWall: Tile[]; // Add dead wall storage
  private readonly _doraIndicators: Tile[];
  private readonly _uraDoraIndicators: Tile[];

  constructor(
    tiles: Tile[],
    deadWall: Tile[],
    doraIndicators: Tile[] = [],
    uraDoraIndicators: Tile[] = [],
  ) {
    this._tiles = [...tiles];
    this._deadWall = [...deadWall];
    this._doraIndicators = [...doraIndicators];
    this._uraDoraIndicators = [...uraDoraIndicators];
  }

  static createShuffled(playerCount: PlayerCount, rng: IRandomGenerator): Wall {
    return Wall.createForRules(RuleSets.forPlayerCount(playerCount), rng);
  }

  static createForRules(rules: RuleSet, rng: IRandomGenerator): Wall {
    let tiles: Tile[] = [];

    // Add number tiles (suitIdx: 0=m, 1=p, 2=s)
    for (let suitIdx = 0; suitIdx < 3; suitIdx += 1) {
      for (let rankNum = 1; rankNum <= 9; rankNum += 1) {
        const kind = UdonTypeConverters.toUdonInt(suitIdx * 9 + (rankNum - 1));
        const copies = Tile.copiesInWall(kind, rules.reducedManzu);
        const redCopies = Tile.redCopiesInWall(
          kind,
          rules.reducedManzu,
          rules.redFives,
        );
        for (let i = 0; i < copies; i++) {
          const isRed = i < redCopies;
          tiles.push(Tile.fromKind(kind, isRed || undefined));
        }
      }
    }

    // Add honors (kind 27-33)
    for (let i = 0; i < 7; i += 1) {
      const kind = UdonTypeConverters.toUdonInt(27 + i);
      const copies = Tile.copiesInWall(kind, rules.reducedManzu);
      for (let j = 0; j < copies; j++) {
        tiles.push(Tile.fromKind(kind));
      }
    }

    // The generator shuffles a list of positions: only values of one numeric type travel
    // through its call.
    const positions: UdonInt[] = [];
    for (let i = 0; i < tiles.length; i++) {
      positions.push(UdonTypeConverters.toUdonInt(i));
    }
    const order = rng.shuffle(positions);
    const unshuffled = tiles;
    tiles = [];
    for (const position of order) {
      tiles.push(Wall.tileAt(unshuffled, Number(position)));
    }

    // Extract dead wall (14 tiles = 7 stacks × 2 tiles)
    const deadWallTiles = tiles.splice(0, 14);

    /**
     * Dead wall structure (14 tiles arranged in 7 stacks of 2):
     *
     * Stack:  [1]    [2]    [3]    [4]    [5]    [6]    [7]
     * Upper:  [T0]   [T2]   [T4]   [T6]   [T8]   [T10]  [T12]
     * Lower:  [T1]   [T3]   [T5]   [T7]   [T9]   [T11]  [T13]
     *
     * Layout from left to right:
     * - Stacks 1-2: Rinshan tiles (replacement tiles for kan)
     * - Stacks 3-7: Dora indicator area
     *
     * Dora indicators (upper tiles):
     *   1st dora: T4  (stack 3, upper)
     *   2nd dora: T6  (stack 4, upper) - revealed after 1st kan
     *   3rd dora: T8  (stack 5, upper) - revealed after 2nd kan
     *   4th dora: T10 (stack 6, upper) - revealed after 3rd kan
     *   5th dora: T12 (stack 7, upper) - revealed after 4th kan
     *
     * Ura-dora indicators (lower tiles, same stacks):
     *   1st ura: T5  (stack 3, lower)
     *   2nd ura: T7  (stack 4, lower)
     *   3rd ura: T9  (stack 5, lower)
     *   4th ura: T11 (stack 6, lower)
     *   5th ura: T13 (stack 7, lower)
     */
    const doraIndicators = [
      Wall.tileAt(deadWallTiles, 4), // 1st dora (stack 3, upper)
      Wall.tileAt(deadWallTiles, 6), // 2nd dora (stack 4, upper)
      Wall.tileAt(deadWallTiles, 8), // 3rd dora (stack 5, upper)
      Wall.tileAt(deadWallTiles, 10), // 4th dora (stack 6, upper)
      Wall.tileAt(deadWallTiles, 12), // 5th dora (stack 7, upper)
    ];

    const uraDoraIndicators = [
      Wall.tileAt(deadWallTiles, 5), // 1st ura-dora (stack 3, lower)
      Wall.tileAt(deadWallTiles, 7), // 2nd ura-dora (stack 4, lower)
      Wall.tileAt(deadWallTiles, 9), // 3rd ura-dora (stack 5, lower)
      Wall.tileAt(deadWallTiles, 11), // 4th ura-dora (stack 6, lower)
      Wall.tileAt(deadWallTiles, 13), // 5th ura-dora (stack 7, lower)
    ];

    return new Wall(tiles, deadWallTiles, doraIndicators, uraDoraIndicators);
  }

  /**
   * 添字読み出しは要素の存在を typeudon に証明できないので、ここで確かめる。
   */
  private static tileAt(tiles: Tile[], index: number): Tile {
    const tile: Tile | undefined = tiles[index];
    if (tile === undefined) {
      throw new Error(`Missing wall tile: ${index}`);
    }
    return tile;
  }

  // Every deal, local or networked, takes its starting hands through here.
  dealHand(): Tile[] {
    const tiles: Tile[] = [];
    for (let i = 0; i < 13; i += 1) {
      const tile = this.draw();
      if (tile) tiles.push(tile);
    }
    return tiles;
  }

  draw(): Tile | null {
    if (this._tiles.length === 0) return null;
    const tile = this._tiles.pop();
    return tile ?? null;
  }

  get remainingCount(): UdonInt {
    return UdonTypeConverters.toUdonInt(this._tiles.length);
  }

  get tiles(): readonly Tile[] {
    return this._tiles;
  }

  get deadWall(): readonly Tile[] {
    return this._deadWall;
  }

  canDrawReplacement(): boolean {
    return canTakeWallReplacement(this._deadWall, this._tiles);
  }

  drawReplacement(): Tile | null {
    if (!this.canDrawReplacement()) return null;
    return takeWallReplacement(this._deadWall, this._tiles);
  }
  get doraIndicators(): Tile[] {
    return this._doraIndicators;
  }

  getVisibleDoraIndicators(kanCount: UdonInt): Tile[] {
    // Base 1 indicator + 1 for each Kan
    // Max 5 indicators (initial + 4 kans)
    const count = Math.min(1 + Number(kanCount), 5);
    return this._doraIndicators.slice(0, count);
  }

  getVisibleUraDoraIndicators(kanCount: UdonInt): Tile[] {
    // Same count as Omote Dora
    const count = Math.min(1 + Number(kanCount), 5);
    return this._uraDoraIndicators.slice(0, count);
  }
}
