import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";

import type { Hand } from "../value-objects/Hand";
import { Tile } from "../value-objects/Tile";
import { HandPropertyHelpers } from "../yaku/helpers/HandPropertyHelpers";

/** Scorer inputs, independent of whether a natural yakuman uses bonus han. */
export type DoraBreakdown = {
  readonly normal: UdonInt;
  readonly red: UdonInt;
  readonly ura: UdonInt;
  readonly kita: UdonInt;
};

export class DoraCalculator {
  static total(breakdown: DoraBreakdown): UdonInt {
    return UdonTypeConverters.toUdonInt(
      breakdown.normal + breakdown.red + breakdown.ura + breakdown.kita,
    );
  }

  /**
   * Calculates the Dora tile given an indicator tile.
   */
  static getDoraTile(indicator: Tile): Tile {
    return Tile.fromKind(Tile.nextDoraKind(indicator.kind));
  }

  /**
   * Counts the number of Omote and Ura Dora in the hand.
   */
  static countDora(
    hand: Hand,
    indicators: Tile[],
    isThreePlayer = false,
    kitaCount: UdonInt = 0n as UdonInt,
  ): UdonInt {
    // Each indicator counts on its own: two identical indicators make the
    // dora kind worth two han per tile.
    const doraKinds: UdonInt[] = [];
    for (const indicator of indicators) {
      doraKinds.push(Tile.nextDoraKind(indicator.kind, isThreePlayer));
    }

    let count = 0;
    // Sanma v1: extracted norths remain eligible for each indicator. Their
    // unconditional kita bonus is separate and must only be paid once.
    if (isThreePlayer && kitaCount > 0n) {
      const north = Tile.parse("4z").kind;
      for (const kind of doraKinds) {
        if (kind === north) count += Number(kitaCount);
      }
    }
    for (const tile of HandPropertyHelpers.getAllTiles(hand)) {
      for (const kind of doraKinds) {
        if (kind === tile.kind) count += 1;
      }
    }

    return UdonTypeConverters.toUdonInt(count);
  }

  /**
   * Counts the number of Red Dora in the hand.
   */
  static countRedDora(hand: Hand): UdonInt {
    const allTiles = HandPropertyHelpers.getAllTiles(hand);
    let count = 0;

    for (const tile of allTiles) {
      if (tile.isRed) count += 1;
    }

    return UdonTypeConverters.toUdonInt(count);
  }
}
