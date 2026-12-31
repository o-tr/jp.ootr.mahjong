import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

// Green tiles: 2s(19), 3s(20), 4s(21), 6s(23), 8s(25), 6z/發(32)
const GREEN_KINDS: boolean[] = [];
for (let i = 0; i < 34; i += 1) {
  GREEN_KINDS[i] = false;
}
GREEN_KINDS[19] = true;
GREEN_KINDS[20] = true;
GREEN_KINDS[21] = true;
GREEN_KINDS[23] = true;
GREEN_KINDS[25] = true;
GREEN_KINDS[32] = true;

/**
 * Ryuuiisou (緑一色) - All Green
 * 13 han
 * All tiles are green (2s, 3s, 4s, 6s, 8s, 6z)
 */
export class RyuuiisouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Ryuuiisou";
  readonly japaneseName = "緑一色";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    for (const t of hand.tiles) {
      if (!GREEN_KINDS[Number(t.kind)]) {
        return { isValid: false };
      }
    }
    for (const meld of hand.melds) {
      for (const t of meld.tiles) {
        if (!GREEN_KINDS[Number(t.kind)]) {
          return { isValid: false };
        }
      }
    }
    return {
      isValid: true,
      han: UdonTypeConverters.toUdonInt(13),
      isYakuman: true,
      name: this.name,
      hanConfig: this.hanConfig,
    };
  }
}
