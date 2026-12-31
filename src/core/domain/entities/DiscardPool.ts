import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Tile } from "../value-objects/Tile";

type DiscardEntry = {
  tile: Tile;
  isTsumogiri: boolean;
  isRiichi: boolean;
  called?: boolean;
};

export class DiscardPool {
  private _entries: DiscardEntry[];

  constructor(entries: DiscardEntry[] = []) {
    this._entries = [...entries];
  }

  get discards(): Tile[] {
    const tiles: Tile[] = [];
    for (const entry of this._entries) {
      tiles.push(entry.tile);
    }
    return tiles;
  }

  get entries(): readonly DiscardEntry[] {
    return [...this._entries];
  }

  get count(): UdonInt {
    return UdonTypeConverters.toUdonInt(this._entries.length);
  }

  add(
    tile: Tile,
    isTsumogiri: boolean = false,
    isRiichi: boolean = false,
  ): DiscardPool {
    this._entries.push({ tile, isTsumogiri, isRiichi });
    return this;
  }

  // Retain every discard for permanent furiten and first-discard checks.
  // Replace the record, rather than mutating one shared with a cloned pool.
  markLastCalled(tile: Tile): void {
    const index = this._entries.length - 1;
    const last = this._entries[index];
    if (last && last.tile.code === tile.code) {
      this._entries[index] = {
        tile: last.tile,
        isTsumogiri: last.isTsumogiri,
        isRiichi: last.isRiichi,
        called: true,
      };
    }
  }

  clone(): DiscardPool {
    return new DiscardPool([...this._entries]);
  }
}
