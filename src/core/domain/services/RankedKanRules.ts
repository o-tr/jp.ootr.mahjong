import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { Hand } from "../value-objects/Hand";
import type { KanType } from "../value-objects/KanType";
import type { Tile } from "../value-objects/Tile";
import { TileCountingHelpers } from "../yaku/helpers/TileCountingHelpers";
import { WinningShapeHelpers } from "../yaku/helpers/WinningShapeHelpers";

export type KanVisibility = {
  readonly committedKans: UdonInt;
  /** Does not include the initial indicator. */
  readonly visibleKanDora: UdonInt;
};
export type KanDeclaration = {
  readonly type: KanType;
  readonly visibility: KanVisibility;
};
export type KanRobberyWindow = "none" | "any-legal-ron" | "kokushi-only";
/** Summary of accepted claims from arbitration, not a second ron arbiter. */
export type AcceptedKanRobbery =
  | "none"
  | "kokushi-only"
  | "includes-ordinary-ron";
export type KanResolution = {
  readonly outcome: "robbed" | "commit";
  readonly visibility: KanVisibility;
};

/** Shared kan policy; never selects a playable profile. */
export class RankedKanRules {
  /** Self-kan needs one's own draw; minkan needs an accepted discard claim. */
  static canBeginDeclaration(
    hasDrawOrClaim: boolean,
    canReplace: boolean,
    committedKans: number,
  ): boolean {
    return hasDrawOrClaim && canReplace && committedKans < 4;
  }

  /** Called after validating the declaration and any original discard claim. */
  static declare(current: KanVisibility, type: KanType): KanDeclaration {
    RankedKanRules.validate(current);
    if (current.committedKans === 4n) {
      throw new Error("No fifth kan can be declared");
    }
    // Only an earlier committed kan is revealed here; the new kan is not a meld yet.
    return { type, visibility: RankedKanRules.revealCommittedDora(current) };
  }

  static robberyWindow(type: KanType): KanRobberyWindow {
    if (type === "ankan") return "kokushi-only";
    if (type === "kakan") return "any-legal-ron";
    // Original discard ron is adjudicated before minkan is declared.
    return "none";
  }

  static permitsRobberyShape(type: KanType, completed: Hand): boolean {
    const window = RankedKanRules.robberyWindow(type);
    if (window !== "kokushi-only") return window === "any-legal-ron";
    return WinningShapeHelpers.isKokushi(
      completed,
      TileCountingHelpers.countTilesWithRedNormalization(completed.tiles),
    );
  }

  /** Riichi requires the same nonempty set of winning kinds, regardless of red copies. */
  static sameRiichiWaitKinds(
    before: readonly Tile[],
    after: readonly Tile[],
  ): boolean {
    if (before.length === 0 || after.length === 0) return false;
    const beforeKinds: UdonInt[] = [];
    const afterKinds: UdonInt[] = [];
    for (const tile of before) beforeKinds.push(tile.kind);
    for (const tile of after) afterKinds.push(tile.kind);
    for (const kind of beforeKinds)
      if (!afterKinds.includes(kind)) return false;
    for (const kind of afterKinds)
      if (!beforeKinds.includes(kind)) return false;
    return true;
  }

  static immediateReveal(type: KanType): boolean {
    return type === "ankan";
  }

  /** During arbitration all prior kans are visible and the proposed kan is still absent. */
  static isDeclarationVisibility(visibility: KanVisibility): boolean {
    return (
      visibility.committedKans >= 0n &&
      visibility.committedKans < 4n &&
      visibility.visibleKanDora === visibility.committedKans
    );
  }

  static resolve(
    declaration: KanDeclaration,
    acceptedRobbery: AcceptedKanRobbery,
  ): KanResolution {
    const { type, visibility } = declaration;
    RankedKanRules.validate(visibility);
    if (!RankedKanRules.isDeclarationVisibility(visibility)) {
      throw new Error("Invalid kan declaration snapshot");
    }
    if (acceptedRobbery !== "none") {
      const window = RankedKanRules.robberyWindow(type);
      if (
        window === "none" ||
        (window === "kokushi-only" && acceptedRobbery !== "kokushi-only")
      ) {
        throw new Error("Robbery is not legal for this declaration");
      }
      // No new commitment, indicator or replacement; a kakan's original pon stays.
      return { outcome: "robbed", visibility };
    }
    const committedKans = UdonTypeConverters.toUdonInt(
      visibility.committedKans + 1n,
    );
    // The fourth kan still gets a replacement draw and a discard-ron window.
    return {
      outcome: "commit",
      visibility: {
        committedKans,
        visibleKanDora: RankedKanRules.immediateReveal(type)
          ? committedKans
          : visibility.visibleKanDora,
      },
    };
  }

  /** After the discard is committed, before scoring any ron on it. */
  static afterDiscard(visibility: KanVisibility): KanVisibility {
    RankedKanRules.validate(visibility);
    return RankedKanRules.revealCommittedDora(visibility);
  }

  static visibleIndicatorCount(visibility: KanVisibility): UdonInt {
    RankedKanRules.validate(visibility);
    return UdonTypeConverters.toUdonInt(1n + visibility.visibleKanDora);
  }

  static uraIndicatorCount(
    visibility: KanVisibility,
    riichi: boolean,
  ): UdonInt {
    const visible = RankedKanRules.visibleIndicatorCount(visibility);
    return riichi ? visible : UdonTypeConverters.toUdonInt(0);
  }

  private static revealCommittedDora(visibility: KanVisibility): KanVisibility {
    return {
      committedKans: visibility.committedKans,
      visibleKanDora: visibility.committedKans,
    };
  }

  private static validate(visibility: KanVisibility): void {
    if (
      visibility.visibleKanDora < 0n ||
      visibility.committedKans > 4n ||
      visibility.visibleKanDora > visibility.committedKans ||
      visibility.committedKans - visibility.visibleKanDora > 1n
    ) {
      throw new Error("Invalid kan visibility");
    }
  }
}
