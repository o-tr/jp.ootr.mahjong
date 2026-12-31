import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Sanankou (三暗刻) - Three Concealed Triplets
 * 2 han
 * 3 concealed triplets
 */
export class SanankouYaku extends BaseYaku {
  readonly name = "Sanankou";
  readonly japaneseName = "三暗刻";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "triplet";

  check(context: YakuCheckContext): YakuCheckResult {
    const { meldAnalysis, decomposition } = context;

    // 3 Concealed Triplets.
    // Ankan counts as concealed.
    // Closed triplet in hand counts as concealed.
    // Ron on a closed triplet makes it OPEN (Minkou).

    let closedTriplets = 0;
    if (decomposition) {
      for (const meld of decomposition.melds) {
        if (meld.type === "koutsu" && !meld.isOpen) {
          closedTriplets += 1;
        }
      }
    }
    const count = Number(meldAnalysis.ankanCount) + closedTriplets;

    return { isValid: count === 3 };
  }
}
