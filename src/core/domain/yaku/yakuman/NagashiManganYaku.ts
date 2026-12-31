import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Nagashi Mangan (流し満貫) - Discard Mangan
 * 5 han (treated as mangan)
 * Awarded at exhaustion from unclaimed river history, not the shape of the hand.
 * Note: This is a special yakuman category but worth 5 han
 */
export class NagashiManganYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name = "Nagashi Mangan";
  readonly japaneseName = "流し満貫";
  readonly hanConfig: YakuHanConfig = {
    type: "yakuman", // Treated as yakuman for convenience here, though technically separate
    yakumanMultiplier: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = true;
  readonly category: YakuCategory = "situational";

  check(_context: YakuCheckContext): YakuCheckResult {
    // Nagashi Mangan is a special case that requires game state information
    // that is not available in YakuCheckContext. This would need to be
    // checked separately in the game logic.
    // For now, return false as this cannot be determined from hand alone.
    // TODO: FIXME
    return { isValid: false };
  }

  getHan(_isOpen: boolean): UdonInt {
    return UdonTypeConverters.toUdonInt(5);
  }
}
