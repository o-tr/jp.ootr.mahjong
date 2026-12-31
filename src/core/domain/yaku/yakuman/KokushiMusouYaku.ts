import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { WinningShapeHelpers } from "../helpers/WinningShapeHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Kokushi Musou (国士無双) - Thirteen Orphans
 * 13 han (normal) / 26 han (13-sided wait)
 * All 13 unique terminals and honors, one pair
 */
export class KokushiMusouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Kokushi Musou";
  readonly japaneseName = "国士無双";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, winTile } = context;

    if (
      !(
        context.winningShape?.kokushi ??
        WinningShapeHelpers.isKokushi(hand, context.tileCounts)
      )
    ) {
      return { isValid: false };
    }

    // 13-sided wait: winTile appears twice (double yakuman)
    const winTileKind = Number(winTile.kind);
    let winTileCount = 0;
    for (const tile of hand.tiles) {
      if (Number(tile.kind) === winTileKind) {
        winTileCount += 1;
      }
    }

    if (winTileCount >= 2) {
      return {
        isValid: true,
        han: UdonTypeConverters.toUdonInt(26),
        isYakuman: true,
        name: this.name,
        hanConfig: this.hanConfig,
        metadata: { is13SidedWait: true },
      };
    }

    return { isValid: true };
  }

  getHan(_isOpen: boolean): UdonInt {
    return UdonTypeConverters.toUdonInt(13);
  }
}
