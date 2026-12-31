import type { Meld } from "../../domain/value-objects/Meld";
import { StateSerializer } from "../../network/utils/StateSerializer";

/** Physical melds declared in the completed hand, not the scorer's groups. */
export type PhysicalWinMeld = {
  readonly type: string;
  readonly tiles: readonly string[];
  readonly isOpen: boolean;
  readonly kanType?: Meld["kanType"];
};

/** Copy the actual melds and exact physical tile codes of the validated hand. */
export function physicalWinMelds(
  source: readonly Meld[],
): readonly PhysicalWinMeld[] {
  const melds: PhysicalWinMeld[] = [];
  for (const meld of source) {
    const tiles = StateSerializer.serializeTiles(meld.tiles);
    if (meld.type === "kan" && meld.kanType !== undefined) {
      melds.push({
        type: meld.type,
        tiles,
        isOpen: meld.isOpen,
        kanType: meld.kanType,
      });
    } else {
      melds.push({ type: meld.type, tiles, isOpen: meld.isOpen });
    }
  }
  return melds;
}

export function physicalWinMeldLabel(
  type: string,
  open: boolean,
  kanType: PhysicalWinMeld["kanType"],
  english: boolean,
): string {
  if (type === "chi") return english ? "Chi" : "チー";
  if (type === "pon") return english ? "Pon" : "ポン";
  if (type === "kan") {
    if (kanType === "kakan") return english ? "Added kan" : "加槓";
    if (kanType === "minkan") return english ? "Open kan" : "大明槓";
    if (kanType === "ankan") return english ? "Closed kan" : "暗槓";
    if (open) return english ? "Open kan" : "明槓";
    return english ? "Closed kan" : "暗槓";
  }
  return english ? "Meld" : "副露";
}
