import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { WinDecomposition } from "@/domain/services/HandAnalyzer";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Pinfu (平和) - All Sequences
 * 1 han
 * Must be menzen, 4 sequences + non-yakuhai pair, Ryanmen wait only
 */
export class PinfuYaku extends BaseYaku {
  readonly name = "Pinfu";
  readonly japaneseName = "平和";
  readonly hanConfig: YakuHanConfig = {
    type: "variable",
    menzen: UdonTypeConverters.toUdonInt(1),
    open: UdonTypeConverters.toUdonInt(0), // Menzen only
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "standard";

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, wind, roundWind, decomposition } = context;
    if (!decomposition) {
      return { isValid: false };
    }

    // 1. Must be Menzen (Closed)
    if (hand.melds.length > 0) {
      return { isValid: false };
    }

    // 2. Check wait type: Pinfu requires ryanmen wait only
    if (decomposition.waitType !== "ryanmen") {
      return { isValid: false };
    }

    return {
      isValid: this.checkPinfuFromDecomposition(decomposition, {
        wind,
        roundWind,
      }),
    };
  }

  /**
   * Check if decomposition represents a valid Pinfu hand
   */
  private checkPinfuFromDecomposition(
    decomposition: WinDecomposition,
    context: { wind: string; roundWind: string },
  ): boolean {
    // 1. All melds must be sequences (shuntsu)
    for (const meld of decomposition.melds) {
      if (meld.type !== "shuntsu") {
        return false;
      }
    }

    // 2. Must have exactly 4 melds
    if (decomposition.melds.length !== 4) {
      return false;
    }

    // 3. Pair must not be Yakuhai
    if (decomposition.pair.length === 0) {
      return false;
    }
    const pairTile = decomposition.pair[0];
    // 配列要素の存在を typeudon は証明できないので、無ければ平和ではない。
    if (pairTile === undefined) {
      return false;
    }

    if (pairTile.isHonor()) {
      // Dragons are always valued
      if (pairTile.isDragon()) {
        return false;
      }
      const pairKind = Number(pairTile.kind);
      const seatWindKind = Tile.kindFromWind(context.wind);
      const roundWindKind = Tile.kindFromWind(context.roundWind);

      if (pairKind === seatWindKind || pairKind === roundWindKind) {
        return false;
      }
    }

    return true;
  }
}
