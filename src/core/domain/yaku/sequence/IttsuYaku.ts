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
 * Ittsu (一気通貫) - Straight
 * 2 han (menzen) / 1 han (open)
 * 123, 456, 789 of same suit
 */
export class IttsuYaku extends BaseYaku {
  readonly name = "Ittsu";
  readonly japaneseName = "一気通貫";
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

    // Check each suit (0=m, 1=p, 2=s) for 1-4-7 pattern
    for (let suitIdx = 0; suitIdx < 3; suitIdx += 1) {
      let has1 = false;
      let has4 = false;
      let has7 = false;
      for (const seq of sequences) {
        if (Number(seq.suitIndex) === suitIdx) {
          if (seq.startRank === 1n) has1 = true;
          if (seq.startRank === 4n) has4 = true;
          if (seq.startRank === 7n) has7 = true;
        }
      }
      if (has1 && has4 && has7) return { isValid: true };
    }

    return { isValid: false };
  }
}
