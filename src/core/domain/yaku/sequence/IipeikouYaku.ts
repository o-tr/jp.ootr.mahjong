import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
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
 * Iipeikou (一盃口) - Identical Sequences
 * 1 han
 * Must be menzen, two identical sequences
 */
export class IipeikouYaku extends BaseYaku {
  readonly name = "Iipeikou";
  readonly japaneseName = "一盃口";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "sequence";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, decomposition } = context;

    for (const meld of hand.melds) {
      if (meld.isOpen) {
        return { isValid: false };
      }
    }

    if (!decomposition) {
      return { isValid: false };
    }

    // Fewer than 2 sequences cannot qualify; skip building the key counts.
    let shuntsuMelds = 0;
    for (const meld of decomposition.melds) {
      if (meld.type === "shuntsu") shuntsuMelds += 1;
    }
    if (shuntsuMelds < 2) {
      return { isValid: false };
    }

    // Use startKind (suitIndex*9 + startRank-1) as unique sequence key
    // Allocated at full length: growing an empty array by index costs about
    // twenty times as many Udon instructions.
    const sequenceCounts = new Array<UdonInt>(27).fill(
      UdonTypeConverters.toUdonInt(0),
    );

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
        sequenceCounts[startKind] = UdonTypeConverters.toUdonInt(
          Number(sequenceCounts[startKind]) + 1,
        );
      }
    }

    for (let i = 0; i < 27; i += 1) {
      if (Number(sequenceCounts[i]) >= 2) {
        return { isValid: true };
      }
    }

    return { isValid: false };
  }
}
