import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import { TileCountingHelpers } from "../helpers/TileCountingHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Ryanpeikou (二盃口) - Two Sets of Identical Sequences
 * 3 han
 * Must be menzen, two sets of identical sequences
 */
export class RyanpeikouYaku extends BaseYaku {
  readonly name = "Ryanpeikou";
  readonly japaneseName = "二盃口";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(3),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "sequence";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, decomposition } = context;

    if (hand.melds.length > 0 || !decomposition) {
      return { isValid: false };
    }

    // Fewer than 4 sequences cannot qualify; skip building the key counts.
    let shuntsuMelds = 0;
    for (const meld of decomposition.melds) {
      if (meld.type === "shuntsu") shuntsuMelds += 1;
    }
    if (shuntsuMelds < 4) {
      return { isValid: false };
    }

    // Use startKind array to count sequence occurrences
    // Allocated at full length: growing an empty array by index costs about
    // twenty times as many Udon instructions.
    const sequenceCounts = new Array<number>(27).fill(0);

    let totalSequences = 0;
    for (const meld of decomposition.melds) {
      if (
        meld.type === "shuntsu" &&
        meld.tiles.length > 0 &&
        !Tile.firstTile(meld.tiles).isHonor()
      ) {
        const suitIdx = Number(
          Tile.suitIndexFromKind(Tile.firstTile(meld.tiles).kind),
        );
        const startRank = Number(
          TileCountingHelpers.getShuntsuStartRank(meld.tiles),
        );
        const startKind = suitIdx * 9 + (startRank - 1);
        // 開始牌の種類が 0..26 に入ることを typeudon は証明できないので、明示する。
        if (startKind < 0 || startKind > 26) {
          throw new Error(`Invalid sequence start kind: ${startKind}`);
        }
        sequenceCounts[startKind] = (sequenceCounts[startKind] ?? 0) + 1;
        totalSequences += 1;
      }
    }

    // Ryanpeikou requires exactly 2 pairs of identical sequences (4 sequences total)
    let pairCount = 0;
    for (let i = 0; i < 27; i += 1) {
      pairCount += ((sequenceCounts[i] ?? 0) / 2) | 0;
    }

    if (pairCount === 2 && totalSequences === 4) {
      return { isValid: true };
    }

    return { isValid: false };
  }
}
