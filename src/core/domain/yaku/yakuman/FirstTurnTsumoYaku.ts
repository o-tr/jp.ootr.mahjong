import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { HandAnalyzerDecompositionService } from "../../services/HandAnalyzerDecompositionService";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import { WinningShapeHelpers } from "../helpers/WinningShapeHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Abstract base class for first turn tsumo yakuman (Tenhou, Chihou)
 */
export abstract class FirstTurnTsumoYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  abstract readonly name: string;
  abstract readonly japaneseName: string;
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman",
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "yakuman";

  /**
   * Validate wind condition (dealer vs non-dealer)
   */
  abstract validateWind(context: YakuCheckContext): boolean;

  getHan(): UdonInt {
    return UdonTypeConverters.toUdonInt(13);
  }

  check(context: YakuCheckContext): YakuCheckResult {
    const { isFirstTurn, isTsumo, hand, winTile } = context;

    // 基本条件の確認
    if (!isFirstTurn || !isTsumo || !this.validateWind(context)) {
      return { isValid: false };
    }

    if (
      hand.tiles.length + hand.melds.length * 3 !== 14 ||
      !WinningShapeHelpers.hasWinningTile(hand, winTile)
    )
      return { isValid: false };

    // The completed shape proves that removing and restoring this physical
    // tile completes the hand. The only additional legal-wait restriction
    // is the four-copy limit (including declared melds).
    if (context.winningShape !== undefined) {
      const shape = context.winningShape;
      if (!shape.standard && !shape.chiitoitsu && !shape.kokushi) {
        return { isValid: false };
      }
      let copies = Number(
        Tile.countAt(context.tileCounts, Number(winTile.kind)),
      );
      for (const meld of hand.melds) {
        for (const tile of meld.tiles) {
          if (tile.kind === winTile.kind) copies += 1;
        }
      }
      return { isValid: copies <= 4 };
    }

    // Standalone yaku callers need not supply precomputed shape facts.
    const handBeforeTsumo = hand.removeTileNew(winTile);
    const shapeService = new HandAnalyzerDecompositionService();
    const tenpaiResult = shapeService.checkTenpai(handBeforeTsumo);
    for (const wait of tenpaiResult.waits) {
      if (wait.kind === winTile.kind) return { isValid: true };
    }
    return { isValid: false };
  }
}
