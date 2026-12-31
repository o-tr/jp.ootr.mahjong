import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import { TileCountingHelpers } from "../helpers/TileCountingHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Daisangen (大三元) - Big Three Dragons
 * 13 han
 * All three dragon triplets/kans
 */
export class DaisangenYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Daisangen";
  readonly japaneseName = "大三元";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "yakuman";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, tileCounts } = context;

    const { counts } = TileCountingHelpers.countHonorSets(hand, tileCounts, [
      UdonTypeConverters.toUdonInt(31),
      UdonTypeConverters.toUdonInt(32),
      UdonTypeConverters.toUdonInt(33),
    ]);
    // 要素は typeudon に存在を証明できないので、無ければ 0 枚として扱う。
    const whCount = counts[0] ?? 0n;
    const gCount = counts[1] ?? 0n;
    const rCount = counts[2] ?? 0n;
    return {
      isValid: whCount >= 3n && gCount >= 3n && rCount >= 3n,
      han: UdonTypeConverters.toUdonInt(13),
      isYakuman: true,
      name: this.name,
      hanConfig: this.hanConfig,
    };
  }
}
