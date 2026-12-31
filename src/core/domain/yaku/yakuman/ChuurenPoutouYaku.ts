import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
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
 * Chuuren Poutou (九蓮宝燈) - Nine Gates
 * 13 han (normal) / 26 han (pure)
 * 1112345678999 of one suit + one extra tile
 */
export class ChuurenPoutouYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Chuuren Poutou";
  readonly japaneseName = "九蓮宝燈";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand } = context;

    if (hand.melds.length > 0) {
      return { isValid: false };
    }
    const suitIndex = HandPropertyHelpers.identifyHandSuit(hand);
    if (suitIndex === null) {
      return { isValid: false };
    }

    const suitBase = Number(suitIndex) * 9;

    const winningKind = Number(context.winTile.kind);
    let remaining = 0;
    let remainingAtWin = 0;
    // Required: 1112345678999 (3 of rank 1, 1 each of 2-8, 3 of rank 9)
    for (let i = 0; i < 34; i += 1) {
      const rank = i - suitBase + 1;
      const required =
        rank === 1 || rank === 9 ? 3 : rank > 1 && rank < 9 ? 1 : 0;
      const extra = Number(context.tileCounts[i]) - required;
      if (required > 0 && extra < 0) {
        return { isValid: false };
      }
      remaining += extra;
      if (i === winningKind) {
        remainingAtWin = extra;
      }
    }
    if (remaining !== 1) {
      return { isValid: false };
    }

    // Pure form: the hand without the winning tile is exactly 1112345678999,
    // i.e. the extra tile is the winning tile (nine-sided wait).
    if (remainingAtWin === 1) {
      return {
        isValid: true,
        han: UdonTypeConverters.toUdonInt(26),
        metadata: { is9SidedWait: true },
      };
    }
    return { isValid: true };
  }

  getHan(_isOpen: boolean): UdonInt {
    return UdonTypeConverters.toUdonInt(13);
  }
}
