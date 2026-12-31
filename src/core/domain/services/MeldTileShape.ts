import { Tile } from "../value-objects/Tile";

/** Structural tile composition only, independent of openness, mode or turn. */
export type MeldShapeKind =
  | "chi"
  | "pon"
  | "kan"
  | "ankan"
  | "minkan"
  | "kakan";

export function meldShapeTileCount(kind: MeldShapeKind): number {
  return kind === "chi" || kind === "pon" ? 3 : 4;
}

export function hasMeldTileShape(
  kind: MeldShapeKind,
  tiles: readonly Tile[],
): boolean {
  if (tiles.length !== meldShapeTileCount(kind)) return false;

  const first = tiles[0];
  if (first === undefined) return false;
  if (kind === "chi") {
    const second = tiles[1];
    const third = tiles[2];
    if (second === undefined || third === undefined) return false;
    const a = first.kind;
    const b = second.kind;
    const c = third.kind;
    if (a === b || a === c || b === c) return false;

    // Three distinct consecutive kinds in one numbered suit; input order and
    // red/ordinary spelling do not matter. No temporary kind array or sort.
    let low = a;
    let high = a;
    if (b < low) low = b;
    if (c < low) low = c;
    if (b > high) high = b;
    if (c > high) high = c;
    return (
      Tile.isNumberKind(low) &&
      Tile.suitIndexFromKind(low) === Tile.suitIndexFromKind(high) &&
      high === low + 2n
    );
  }
  if (
    kind !== "pon" &&
    kind !== "kan" &&
    kind !== "ankan" &&
    kind !== "minkan" &&
    kind !== "kakan"
  )
    return false;
  for (let i = 1; i < tiles.length; i++) {
    const tile = tiles[i];
    if (tile === undefined || tile.kind !== first.kind) return false;
  }
  return true;
}
