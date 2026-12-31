import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Sanshoku Doukou (三色同刻) - Three Color Triplets
 * 2 han
 * Three triplets of same rank, different suits
 */
export class SanshokuDoukouYaku extends BaseYaku {
  readonly name = "Sanshoku Doukou";
  readonly japaneseName = "三色同刻";
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(2),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "triplet";

  check(context: YakuCheckContext): YakuCheckResult {
    const { decomposition, meldAnalysis } = context;
    if (decomposition === null) {
      return { isValid: false };
    }

    // Triplets of the reading being scored: called pon/kan melds plus the
    // koutsu/kantsu of the decomposition (which excludes called melds).
    const hasTriplet = new Array<boolean>(27).fill(false);
    for (const t of meldAnalysis.openTriplets) {
      hasTriplet[Number(t.tileKind)] = true;
    }
    for (const meld of decomposition.melds) {
      if (meld.type === "shuntsu") {
        continue;
      }
      const first = Tile.firstTile(meld.tiles);
      if (first.isNumber()) {
        hasTriplet[Number(first.kind)] = true;
      }
    }

    for (let rank = 0; rank < 9; rank += 1) {
      if (hasTriplet[rank] && hasTriplet[9 + rank] && hasTriplet[18 + rank]) {
        return { isValid: true };
      }
    }
    return { isValid: false };
  }
}
