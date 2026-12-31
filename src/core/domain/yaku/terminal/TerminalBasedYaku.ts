import type { WinDecomposition } from "../../services/HandAnalyzer";
import type { Hand } from "../../value-objects/Hand";
import { BaseYaku } from "../BaseYaku";
import { MeldAnalysisHelpers } from "../helpers/MeldAnalysisHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Abstract base class for terminal-based yaku (Chanta, Junchan)
 */
export abstract class TerminalBasedYaku extends BaseYaku {
  abstract readonly name: string;
  abstract readonly japaneseName: string;
  abstract readonly hanConfig: YakuHanConfig;
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "terminal";

  /**
   * Whether honors are allowed in this yaku
   */
  abstract readonly allowHonors: boolean;

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, decomposition } = context;

    if (!decomposition) {
      return { isValid: false };
    }

    if (decomposition.pair.length !== 2) {
      return { isValid: false };
    }

    const pairTile = decomposition.pair[0];
    // 配列要素の存在を typeudon は証明できないので、無ければ成立しない。
    if (pairTile === undefined) {
      return { isValid: false };
    }
    const isValidPair = this.allowHonors
      ? pairTile.isTerminal() || pairTile.isHonor()
      : pairTile.isNumber() && pairTile.isTerminal();
    if (!isValidPair) {
      return { isValid: false };
    }

    for (const meld of decomposition.melds) {
      const isValid = this.allowHonors
        ? MeldAnalysisHelpers.meldContainsTerminalOrHonor(meld.tiles)
        : MeldAnalysisHelpers.meldContainsTerminal(meld.tiles);
      if (!isValid) {
        return { isValid: false };
      }
    }

    // Chanta requires at least one sequence across open melds or decomposition melds
    if (this.allowHonors && !this.hasSequenceMeld(hand, decomposition)) {
      return { isValid: false };
    }

    return { isValid: true };
  }

  private hasSequenceMeld(
    hand: Hand,
    decomposition: WinDecomposition,
  ): boolean {
    for (const meld of hand.melds) {
      if (meld.type === "chi") {
        return true;
      }
    }
    for (const meld of decomposition.melds) {
      if (meld.type === "shuntsu") {
        return true;
      }
    }
    return false;
  }
}
