import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../core/domain/value-objects/Tile";
import { lobbyWindLabel } from "./LobbyLabels";

/** Preserve the renderer's tile order. Red fives must not need color to identify. */
export function tileReading(
  ordered: readonly UdonInt[],
  large = false,
  english = false,
): string {
  const columns = large ? 5 : 7;
  let text = "";
  for (let i = 0; i < ordered.length; i++) {
    const tile = Tile.fromCode(ordered[i]);
    const kind = Number(tile.kind);
    if (i > 0) text += i % columns === 0 ? "\n" : " ";
    if (english) {
      if (kind < 27) {
        text += tile.isRed ? `red-5${tile.suit}` : tile.toString();
      } else if (kind < 31) {
        text += lobbyWindLabel(kind - 27, true);
      } else {
        text += kind === 31 ? "White" : kind === 32 ? "Green" : "Red";
      }
    } else if (kind >= 27) {
      text += "東南西北白發中".charAt(kind - 27);
    } else {
      if (tile.isRed) text += "赤";
      text += String((kind % 9) + 1);
      text += kind < 9 ? "萬" : kind < 18 ? "筒" : "索";
    }
  }
  return text;
}
