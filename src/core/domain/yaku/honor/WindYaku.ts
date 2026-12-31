import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Abstract base class for wind-based yaku (Seat Wind, Round Wind, Double Wind)
 */
export abstract class WindYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  abstract readonly name: string;
  abstract readonly japaneseName: string;
  abstract readonly hanConfig: YakuHanConfig;
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "honor";

  /**
   * Get the wind to check from context
   */
  abstract getWind(context: YakuCheckContext): string | null;

  /**
   * Validate wind condition (e.g., must be different from round wind for seat wind)
   */
  abstract validateWindCondition(context: YakuCheckContext): boolean;

  /**
   * Get display name prefix (e.g., "Seat Wind", "Round Wind", "Double Wind")
   */
  abstract getDisplayNamePrefix(): string;

  check(context: YakuCheckContext): YakuCheckResult {
    const wind = this.getWind(context);
    if (!wind || !this.validateWindCondition(context)) {
      return { isValid: false };
    }
    return { isValid: this.checkWindCount(context.hand, wind, context) };
  }

  getDisplayName(context: YakuCheckContext): string {
    const wind = this.getWind(context);
    return `${this.getDisplayNamePrefix()} (${wind})`;
  }
}
