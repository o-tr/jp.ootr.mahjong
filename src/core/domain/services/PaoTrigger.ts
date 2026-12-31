import type { MeldType } from "../value-objects/Meld";
import type { Tile } from "../value-objects/Tile";
import { hasMeldTileShape } from "./MeldTileShape";

export type PaoKind = "daisangen" | "daisuushi";

/** A kakan replaces an earlier pon in place. Its index still denotes that pon. */
export function paoTrigger(
  melds: readonly {
    readonly type: MeldType;
    readonly tiles: readonly Tile[];
    readonly isOpen: boolean;
  }[],
): { kind: PaoKind; meldIndex: number } | null {
  if (melds.length < 3) return null;
  // Compatibility rules count only declared, open sets. A concealed kan
  // neither contributes to this threshold nor supplies a payer.
  const dragons: number[] = [];
  const winds: number[] = [];
  let index = -1;
  for (const meld of melds) {
    index++;
    if (!meld.isOpen || (meld.type !== "pon" && meld.type !== "kan")) continue;
    const first = meld.tiles[0];
    if (first === undefined || (!first.isDragon() && !first.isWind())) continue;
    if (!hasMeldTileShape(meld.type, meld.tiles)) return null;
    const kind = Number(first.kind);
    if (first.isDragon()) {
      if (dragons.includes(kind)) return null;
      dragons.push(kind);
      if (dragons.length === 3) return { kind: "daisangen", meldIndex: index };
    } else {
      if (winds.includes(kind)) return null;
      winds.push(kind);
      if (winds.length === 4) return { kind: "daisuushi", meldIndex: index };
    }
  }
  return null;
}
