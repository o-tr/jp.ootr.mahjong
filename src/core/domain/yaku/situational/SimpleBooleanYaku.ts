import { BaseYaku } from "../BaseYaku";
import type { YakuCheckContext, YakuCheckResult } from "../types";

/**
 * Abstract base class for yaku that only check a single boolean flag
 * from YakuCheckContext
 */
export abstract class SimpleBooleanYaku extends BaseYaku {
  /**
   * Return true when the yaku condition is satisfied.
   */
  protected abstract isSatisfied(context: YakuCheckContext): boolean;

  /**
   * Check if the yaku is satisfied by checking the boolean flag
   */
  check(context: YakuCheckContext): YakuCheckResult {
    return { isValid: this.isSatisfied(context) };
  }
}
