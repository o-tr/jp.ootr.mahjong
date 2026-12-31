/**
 * Display order of a hand: every tile sorted by kind.
 *
 * The renderer and the input controller must order the same tiles the same way,
 * because a clicked tile's index selects the tile at that position of the
 * controller's list. The two lists come from different sources (the synchronized
 * state and the turn context). Both sort by exact tile code within a kind.
 * When identical codes include the drawn tile, the input bridge treats the last
 * equal slot as drawn; red and ordinary fives never share that slot group.
 */

import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../core/domain/value-objects/Tile";

export function orderHandCodes(codes: readonly UdonInt[]): UdonInt[] {
  const tiles: Tile[] = [];
  for (const code of codes) {
    if (code === undefined) continue;
    tiles.push(Tile.fromCode(code));
  }
  const ordered: UdonInt[] = [];
  for (const tile of Tile.sortTiles(tiles)) {
    ordered.push(UdonTypeConverters.toUdonInt(tile.code));
  }
  return ordered;
}
