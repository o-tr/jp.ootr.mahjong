import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { IYaku, YakuCheckContext, YakuCheckResult } from "./types";
import type { YakuRegistry } from "./YakuRegistry";

/**
 * Verdicts of the yaku that ignore how the hand is split, by yaku name. One
 * map serves every reading of a hand; a reading only pays for the yaku that
 * look at its melds.
 */
export type HandLevelVerdicts = Map<string, YakuCheckResult>;

export class YakuEvaluator {
  private registry: YakuRegistry;
  private orderedNonYakumanYaku: IYaku[] = [];

  constructor(registry: YakuRegistry) {
    this.registry = registry;
    this.orderedNonYakumanYaku = this.buildOrderedYakuList();
  }

  private buildOrderedYakuList(): IYaku[] {
    const yakuOrderNames = [
      "Tanyao",
      "Haku",
      "Hatsu",
      "Chun",
      "Seat Wind",
      "Round Wind",
      "Double Wind",
      "Pinfu",
      "Iipeikou",
      "Sanshoku Doujun",
      "Ittsu",
      "Ryanpeikou",
      "Toitoi",
      "Sanankou",
      "Sanshoku Doukou",
      "Sankantsu",
      "Riichi",
      "Menzen Tsumo",
      "Chinitsu",
      "Honitsu",
      "Junchan",
      "Chanta",
      "Shousangen",
      "Honroutou",
      "Ippatsu",
      "Rinshan Kaihou",
      "Chankan",
      "Haitei Raoyue",
      "Houtei Raoyui",
      "Double Riichi",
    ];
    const result: IYaku[] = [];
    const addedNames: string[] = [];
    for (const name of yakuOrderNames) {
      const yaku = this.registry.get(name);
      if (yaku && !yaku.isYakuman) {
        result.push(yaku);
        addedNames.push(name);
      }
    }
    for (const yaku of this.registry.getAll()) {
      if (yaku.isYakuman) continue;
      let found = false;
      for (const name of addedNames) {
        if (name === yaku.name) {
          found = true;
          break;
        }
      }
      if (!found) result.push(yaku);
    }
    return result;
  }

  private verdictOf(
    yaku: IYaku,
    context: YakuCheckContext,
    shared: HandLevelVerdicts | undefined,
  ): YakuCheckResult {
    if (shared === undefined || yaku.dependsOnDecomposition) {
      return yaku.check(context);
    }
    const known = shared.get(yaku.name);
    if (known !== undefined) {
      return known;
    }
    const result = yaku.check(context);
    shared.set(yaku.name, result);
    return result;
  }

  /**
   * Check all yakuman in priority order
   * Returns all valid yakuman found
   */
  checkYakuman(context: YakuCheckContext, shared?: HandLevelVerdicts): IYaku[] {
    const found: IYaku[] = [];
    for (const verdict of this.checkYakumanVerdicts(context, shared)) {
      found.push(verdict.yaku);
    }
    return found;
  }

  /** Keep the actual verdict so callers never need to check the yaku again. */
  checkYakumanVerdicts(
    context: YakuCheckContext,
    shared?: HandLevelVerdicts,
  ): Array<{ yaku: IYaku; result: YakuCheckResult }> {
    const found: Array<{ yaku: IYaku; result: YakuCheckResult }> = [];
    for (const yaku of this.registry.getByCategory("yakuman")) {
      const result = this.verdictOf(yaku, context, shared);
      if (result.isValid) found.push({ yaku, result });
    }
    return found;
  }

  /** After all hand-level yakuman were rejected, only reading-dependent ones can change. */
  hasDecompositionYakuman(context: YakuCheckContext): boolean {
    for (const yaku of this.registry.getByCategory("yakuman")) {
      if (yaku.dependsOnDecomposition && yaku.check(context).isValid)
        return true;
    }
    return false;
  }

  /**
   * Check all non-yakuman yaku
   * Returns all valid yaku found
   */
  checkStandardYaku(context: YakuCheckContext): IYaku[] {
    const found: IYaku[] = [];

    for (const yaku of this.registry.getAll()) {
      if (yaku.isYakuman) continue;

      const result = yaku.check(context);
      if (result.isValid) {
        found.push(yaku);
      }
    }

    return found;
  }

  /**
   * Check all yaku (excluding yakuman) and return with their names and han values.
   * Uses pre-built ordered list to avoid per-call array/Set construction.
   */
  checkAllYaku(
    context: YakuCheckContext,
    isOpen: boolean,
    shared?: HandLevelVerdicts,
  ): Array<{ yaku: IYaku; name: string; han: UdonInt }> {
    const found: Array<{ yaku: IYaku; name: string; han: UdonInt }> = [];

    for (const yaku of this.orderedNonYakumanYaku) {
      const result = this.verdictOf(yaku, context, shared);
      if (result.isValid) {
        const displayName = yaku.getDisplayName(context);
        const han = result.han ?? yaku.getHan(isOpen);
        found.push({ yaku, name: displayName, han });
      }
    }

    return found;
  }
}
