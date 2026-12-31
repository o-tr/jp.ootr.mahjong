import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { TileKind } from "../../value-objects/Tile";
import { BaseYaku } from "../BaseYaku";
import { TileCountingHelpers } from "../helpers/TileCountingHelpers";
import type {
  YakuCategory,
  YakuCheckContext,
  YakuCheckResult,
  YakuHanConfig,
} from "../types";

/**
 * Generic Dragon Yaku implementation
 * Used by Haku, Hatsu, and Chun yaku
 */
export class DragonYaku extends BaseYaku {
  // Reads tiles and situation only, never the decomposition.
  override get dependsOnDecomposition(): boolean {
    return false;
  }

  readonly name: string;
  readonly japaneseName: string;
  readonly hanConfig: YakuHanConfig = {
    type: "fixed",
    fixed: UdonTypeConverters.toUdonInt(1),
  };
  readonly requiresMenzen = false;
  readonly category: YakuCategory = "honor";
  private readonly dragonTileKind: TileKind;

  constructor(name: string, japaneseName: string, dragonTileKind: UdonInt) {
    super();
    this.name = name;
    this.japaneseName = japaneseName;
    this.dragonTileKind = dragonTileKind;
  }

  check(context: YakuCheckContext): YakuCheckResult {
    const { hand, tileCounts } = context;

    const counts = TileCountingHelpers.countTripletTiles(hand, tileCounts, [
      this.dragonTileKind,
    ]);
    // 先頭の要素は typeudon に存在を証明できないので、無ければ 0 枚として扱う。
    const count = counts[0] ?? 0n;

    const isValid = count >= 3n;

    return { isValid };
  }
}
