import type { Tile } from "../value-objects/Tile";

type WallTile = Tile | string;

/** A physical wall head. Empty strings are not encoded tiles. */
function replacementHead<T extends WallTile>(tiles: readonly T[]): T | null {
  const head = tiles[0];
  return head ? head : null;
}

/** The replacement and the replenishing live tile must both be present. */
export function canTakeWallReplacement<T extends WallTile>(
  dead: readonly T[],
  live: readonly T[],
): boolean {
  return replacementHead(dead) !== null && replacementHead(live) !== null;
}

/**
 * Mutates only caller-owned arrays. Keep dead-wall indicator stacks at indices
 * 4–13 fixed: draw the first replacement and replenish behind the other three.
 */
export function takeWallReplacement<T extends WallTile>(
  dead: T[],
  live: T[],
): T | null {
  const replacement = replacementHead(dead);
  const replenish = replacementHead(live);
  if (replacement === null || replenish === null) return null;
  dead.shift();
  live.shift();
  dead.splice(3, 0, replenish);
  return replacement;
}
