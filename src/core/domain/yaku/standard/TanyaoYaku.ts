import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { HandPropertyHelpers } from "../helpers/HandPropertyHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Tanyao (断么九) - All Simples
 * 1 han
 * All tiles must be simples (2-8, no honors)
 */
export class TanyaoYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Tanyao";
  readonly japaneseName = "断么九";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "standard";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    // Get all tiles (hand + melds)
    const allTiles = HandPropertyHelpers.getAllTiles(hand);

    // All tiles must be simples (2-8, no honors)
    let isValid = true;
    for (const tile of allTiles) {
      if (tile.isHonor() || tile.isTerminal()) {
        isValid = false;
        break;
      }
    }

    return { isValid };
  }
}
