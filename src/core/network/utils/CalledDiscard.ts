import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { SyncMeld } from "../types/SyncState";

/**
 * A resolved open call removes the discard from its source river and puts it
 * first in the synchronized meld. Added kan keeps that first tile. Ankan
 * cannot carry a discard, even if malformed input happens to carry a source.
 */
export function calledDiscardCode(
  meld: SyncMeld,
  discarder: UdonInt,
): string | undefined {
  if (meld.concealed || meld.source !== discarder) return undefined;
  return meld.tiles[0];
}
