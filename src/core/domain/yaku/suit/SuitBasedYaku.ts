import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import { HandPropertyHelpers } from "../helpers/HandPropertyHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Abstract base class for suit-based yaku (Honitsu, Chinitsu)
 */
export abstract class SuitBasedYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  abstract readonly name: string;
  abstract readonly japaneseName: string;
  abstract readonly hanConfig: YakuHanConfig;
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "suit";

  /**
   * Whether honors are allowed in this yaku
   */
  abstract readonly allowHonors: boolean;

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    const suitIndex = HandPropertyHelpers.identifyHandSuit(hand);
    if (suitIndex === null) {
      return { isValid: false };
    }

    const allTiles = HandPropertyHelpers.getAllTiles(hand);

    for (const t of allTiles) {
      if (t.isHonor()) {
        if (!this.allowHonors) {
          return { isValid: false };
        }
        continue;
      }
      if (Tile.suitIndexFromKind(t.kind) !== suitIndex) {
        return { isValid: false };
      }
    }

    return { isValid: true };
  }
}
