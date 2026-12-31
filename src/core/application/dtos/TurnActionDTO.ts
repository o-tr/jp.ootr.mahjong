import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

export type ActionType =
  | "draw"
  | "discard"
  | "pon"
  | "chi"
  | "kan"
  | "riichi"
  | "tsumo"
  | "ron"
  | "abort";

export type TurnActionDTO = {
  type:
    | "draw"
    | "discard"
    | "pon"
    | "chi"
    | "kan"
    | "riichi"
    | "tsumo"
    | "ron"
    | "abort"
    | "kita";
  /** Explicit source for discard/riichi when the same tile code is held and drawn. */
  discardDrawn?: boolean;
  targetTile?: UdonInt; // TileCode for discard, pon, chi, kan
  meldTiles?: UdonInt[]; // TileCode[] for pon, chi, kan
  targetPlayer?: UdonInt; // For ron, pon, chi, kan
};

/** A copy that shares nothing with `action`, for a receiver that keeps it. */
export function copyTurnAction(action: TurnActionDTO): TurnActionDTO {
  const codes = action.meldTiles;
  if (codes === undefined) {
    return {
      type: action.type,
      discardDrawn: action.discardDrawn,
      targetTile: action.targetTile,
      targetPlayer: action.targetPlayer,
    };
  }
  const meldTiles: UdonInt[] = [];
  for (const code of codes) {
    if (code !== undefined) meldTiles.push(code);
  }
  return {
    type: action.type,
    discardDrawn: action.discardDrawn,
    targetTile: action.targetTile,
    targetPlayer: action.targetPlayer,
    meldTiles,
  };
}
