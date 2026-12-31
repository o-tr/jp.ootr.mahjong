import type { Tile } from "./Tile";

export type MeldType = "chi" | "pon" | "kan" | "pair";

export class Meld {
  public readonly tiles: readonly Tile[];

  constructor(
    public readonly type: MeldType,
    tiles: readonly Tile[],
    public readonly isOpen: boolean = true,
    public readonly kanType?: "ankan" | "minkan" | "kakan",
  ) {
    this.tiles = [...tiles];
    this.validate();
  }

  private validate(): void {
    if (this.tiles.length < 2) {
      throw new Error("Meld must have at least 2 tiles");
    }
    if (this.type === "kan" && this.kanType === undefined) {
      throw new Error(
        "kanType must be specified for kan melds (ankan, minkan, or kakan)",
      );
    }
    // Validate isOpen and kanType consistency
    if (this.type === "kan" && this.kanType !== undefined) {
      if (this.kanType === "ankan" && this.isOpen !== false) {
        throw new Error(
          `ankan (暗槓) must be closed (isOpen must be false), but got isOpen=${this.isOpen}`,
        );
      }
      if (
        (this.kanType === "minkan" || this.kanType === "kakan") &&
        this.isOpen !== true
      ) {
        throw new Error(
          `${this.kanType} (${this.kanType === "minkan" ? "明槓" : "加槓"}) must be open (isOpen must be true), but got isOpen=${this.isOpen}`,
        );
      }
    }
  }

  contains(tile: Tile): boolean {
    for (const entry of this.tiles) {
      if (entry.equals(tile)) {
        return true;
      }
    }
    return false;
  }
}
