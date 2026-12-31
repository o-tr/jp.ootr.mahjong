import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Tsuuiisou (字一色) - All Honors
 * 13 han
 * All tiles are honors
 */
export class TsuuiisouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Tsuuiisou";
  readonly japaneseName = "字一色";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  getHan(): UdonInt {
    return UdonTypeConverters.toUdonInt(13);
  }

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    for (const t of hand.tiles) {
      if (!t.isHonor()) {
        return { isValid: false };
      }
    }
    for (const meld of hand.melds) {
      if (!Tile.firstTile(meld.tiles).isHonor()) {
        return { isValid: false };
      }
    }
    return { isValid: true };
  }
}
