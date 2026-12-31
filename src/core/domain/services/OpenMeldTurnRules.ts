import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../value-objects/Tile";

/** Physical open-meld rules shared by action admission and CPU evaluation. */
export class OpenMeldTurnRules {
  /** Forbid the called kind and the opposite end of an edge sequence (suji-kuikae). */
  static forbiddenKinds(
    type: string,
    called: UdonInt,
    meld: UdonInt[],
  ): UdonInt[] {
    const result: UdonInt[] = [];
    if (type !== "pon" && type !== "chi") return result;
    const kind = Tile.fromCode(called).kind;
    result.push(kind);
    if (type !== "chi") return result;
    let lower = 0,
      upper = 0;
    for (const code of meld) {
      if (code === undefined) throw new Error("Missing meld tile");
      const k = Tile.fromCode(code).kind;
      if (k < kind) lower++;
      if (k > kind) upper++;
    }
    const opposite = OpenMeldTurnRules.oppositeKind(kind, lower, upper);
    if (opposite !== null) result.push(opposite);
    return result;
  }

  /** Restrict a set of candidate discards without changing physical copies. */
  static legalDiscardCodes(
    type: "chi" | "pon",
    called: UdonInt,
    meld: UdonInt[],
    candidates: readonly UdonInt[],
  ): UdonInt[] {
    const forbidden = OpenMeldTurnRules.forbiddenKinds(type, called, meld);
    return candidates.filter(
      (code) => !forbidden.includes(Tile.fromCode(code).kind),
    );
  }

  static oppositeKind(
    kind: UdonInt,
    lower: number,
    upper: number,
  ): UdonInt | null {
    const rank = Number(Tile.rankFromKind(kind));
    if (lower === 2 && rank >= 4)
      return UdonTypeConverters.toUdonInt(kind - 3n);
    if (upper === 2 && rank <= 6)
      return UdonTypeConverters.toUdonInt(kind + 3n);
    return null;
  }

  /** Remove one matching physical tile per requested code, preserving all other tile order. */
  static removeCodes(held: UdonInt[], used: UdonInt[]): UdonInt[] | null {
    const left = [...used];
    const remaining: UdonInt[] = [];
    for (const tile of held) {
      if (tile === undefined) throw new Error("Missing held tile");
      const at = left.indexOf(tile);
      if (at >= 0) left.splice(at, 1);
      else remaining.push(tile);
    }
    return left.length === 0 ? remaining : null;
  }
}
