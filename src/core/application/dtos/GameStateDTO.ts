import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { PlayerIndex } from "../../network/types/PlayerIndex";
import type { PlayerStateDTO } from "./PlayerStateDTO";

export type GameStateDTO = {
  /** Match rule identity; omitted only by legacy standalone analysis fixtures. */
  ruleId?: UdonInt;
  ruleVersion?: UdonInt;
  /** Absent on standalone snapshots, which remain private. */
  handsPublic?: boolean;
  round: string; // e.g., "E1"
  roundWind: string;
  roundNumber: UdonInt;
  honba: UdonInt;
  riichiSticks: UdonInt;
  dealerIndex: PlayerIndex;
  players: PlayerStateDTO[];
  currentPlayerIndex: PlayerIndex;
  currentTurnIndex: UdonInt; // Aliased to currentPlayerIndex in mapping if needed, or separate concept
  wallRemaining: UdonInt;
  doraIndicators: UdonInt[];
  isFirstTurn: boolean;
  isIppatsu: boolean;
  firstDiscardWinds: (UdonInt | null)[];
  nagashiCandidates: boolean[];
  paoResponsibilities: {
    offenderId: UdonInt;
    targetId: UdonInt;
    type: string;
  }[];
};
