import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import { MeldAnalysisHelpers } from "../helpers/MeldAnalysisHelpers";
import { TileCountingHelpers } from "../helpers/TileCountingHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Sanshoku Doujun (三色同順) - Three Color Straight
 * 2 han (menzen) / 1 han (open)
 * Same sequence in all three suits
 */
export class SanshokuDoujunYaku extends BaseYaku {
  readonly name = "Sanshoku Doujun";
  readonly japaneseName = "三色同順";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(2),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "sequence";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, decomposition } = context;

    let sequences: Array<{ suitIndex: UdonInt; startRank: UdonInt }> = [];

    if (decomposition && decomposition.melds.length > 0) {
      for (const meld of decomposition.melds) {
        if (
          meld.type === "shuntsu" &&
          meld.tiles.length > 0 &&
          !Tile.firstTile(meld.tiles).isHonor()
        ) {
          const suitIndex = Tile.suitIndexFromKind(
            Tile.firstTile(meld.tiles).kind,
          );
          const startRank = TileCountingHelpers.getShuntsuStartRank(meld.tiles);
          sequences.push({ suitIndex, startRank });
        }
      }
    } else {
      sequences = MeldAnalysisHelpers.getAllSequences(hand);
    }

    // For each rank (1-7), check if all 3 suits have a sequence starting there
    for (let rank = 1; rank <= 7; rank += 1) {
      let suitCount = 0;
      const seenSuit: boolean[] = [false, false, false];
      for (const seq of sequences) {
        const suit = Number(seq.suitIndex);
        // 色の添字が 0..2 に入ることを typeudon は証明できないので、明示する。
        if (suit < 0 || suit > 2) {
          throw new Error(`Invalid suit index: ${suit}`);
        }
        if (Number(seq.startRank) === rank && !seenSuit[suit]) {
          seenSuit[suit] = true;
          suitCount += 1;
        }
      }
      if (suitCount === 3) return { isValid: true };
    }

    return { isValid: false };
  }
}
