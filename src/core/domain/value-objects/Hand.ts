import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Meld } from "./Meld";
import { Tile } from "./Tile";

export class Hand {
  private _tiles: Tile[];
  private _melds: Meld[];
  private readonly _lastAddedTile?: Tile;
  private _cacheKey?: string;
  private _waitShapeKey?: string;
  private _tenpaiShapeKey?: string;

  constructor(
    tiles: readonly Tile[] = [],
    melds: readonly Meld[] = [],
    lastAddedTile?: Tile,
    preSorted: boolean = false,
  ) {
    this._tiles = preSorted ? [...tiles] : Tile.sortTiles(tiles);
    this._melds = [...melds];
    this._lastAddedTile = lastAddedTile;
  }

  get tiles(): readonly Tile[] {
    return this._tiles;
  }

  get melds(): readonly Meld[] {
    return this._melds;
  }

  get lastAddedTile(): Tile | null {
    return this._lastAddedTile ?? null;
  }

  clone(): Hand {
    return new Hand(this._tiles, this._melds, this._lastAddedTile, true);
  }

  addTile(tile: Tile): Hand {
    // Binary search for insertion position in already-sorted array
    let lo = 0;
    let hi = this._tiles.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const other = this._tiles[mid];
      if (other === undefined) break;
      if (Tile.compare(other, tile) <= 0n) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    this._tiles.splice(lo, 0, tile);
    this.invalidateCacheKeys();
    return this;
  }

  removeTile(tile: Tile): Hand {
    let index = -1;
    for (let i = 0; i < this._tiles.length; i += 1) {
      if (this._tiles[i]?.equals(tile) === true) {
        index = i;
        break;
      }
    }
    if (index === -1) return this;

    this._tiles.splice(index, 1);
    this.invalidateCacheKeys();
    return this;
  }

  /**
   * Create an independent Hand with the first matching physical tile removed.
   */
  removeTileNew(tile: Tile): Hand {
    return this.clone().removeTile(tile);
  }

  tileCount(): UdonInt {
    let meldTiles = 0;
    for (const meld of this._melds) {
      meldTiles += meld.tiles.length;
    }
    return UdonTypeConverters.toUdonInt(this._tiles.length + meldTiles);
  }

  addMeld(meld: Meld): Hand {
    this._melds.push(meld);
    this.invalidateCacheKeys();
    return this;
  }

  private invalidateCacheKeys(): void {
    this._cacheKey = undefined;
    this._waitShapeKey = undefined;
    this._tenpaiShapeKey = undefined;
  }

  /** Physical tile codes and declared meld order are observable in readings. */
  getCacheKey(): string {
    const cached = this._cacheKey;
    if (cached !== undefined) return cached;
    let key = "";
    for (const tile of this._tiles) {
      key = `${key}${String(tile.code)},`;
    }
    for (const meld of this._melds) {
      key = `${key}|${meld.type}:`;
      for (const tile of meld.tiles) {
        key = `${key}${String(tile.code)},`;
      }
      key = `${key}:${meld.isOpen}:${meld.kanType || ""}`;
    }
    this._cacheKey = key;
    return key;
  }

  /** Raw wait shapes depend on concealed kind counts and the number of melds. */
  getWaitShapeKey(): string {
    const cached = this._waitShapeKey;
    if (cached !== undefined) return cached;
    // Hand keeps concealed tiles in kind order (red before normal five).
    // Repeated kind tokens are a sparse count representation; no 34-slot
    // vector or per-call sort is necessary.
    let key = "";
    for (const tile of this._tiles) {
      key = `${key}${String(tile.kind)},`;
    }
    const result = `${key}|${this._melds.length}`;
    this._waitShapeKey = result;
    return result;
  }

  /** Legal waits additionally depend on the number of copies used in melds. */
  getTenpaiShapeKey(): string {
    const cached = this._tenpaiShapeKey;
    if (cached !== undefined) return cached;
    const waitKey = this.getWaitShapeKey();
    if (this._melds.length === 0) {
      this._tenpaiShapeKey = waitKey;
      return waitKey;
    }
    const meldTiles: Tile[] = [];
    for (const meld of this._melds) {
      for (const tile of meld.tiles) {
        meldTiles.push(tile);
      }
    }
    const counts = Tile.countFromTiles(meldTiles);
    let key = `${waitKey}|`;
    for (const count of counts) {
      key = `${key}${String(count)},`;
    }
    this._tenpaiShapeKey = key;
    return key;
  }
}
