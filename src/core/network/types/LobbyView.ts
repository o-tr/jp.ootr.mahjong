import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { GameLength } from "../../domain/value-objects/GameLength";
import type { PlayerCount } from "./PlayerCount";
import { type SyncCpuStyle, type SyncGameState, SyncRules } from "./SyncState";

export interface LobbySeat {
  /** null when a CPU holds the seat. */
  pid: string | null;
  name: string;
}

/** The part of a supported rule set that the lobby shows. */
export interface LobbyRules {
  playerCount: PlayerCount;
  version: UdonInt;
  returnPoints: UdonInt;
  terminationTargetPoints: UdonInt;
}

/** What the lobby panel shows of the table. It shares no object with the game state. */
export interface LobbyView {
  /** Whether no match is running or being shown. */
  open: boolean;
  seats: LobbySeat[];
  /** null when this client does not support the published rules. */
  rules: LobbyRules | null;
  matchLength: GameLength;
  startingPoints: UdonInt;
  cpuStyle: SyncCpuStyle;
  takeoverStyle: SyncCpuStyle | null;
  /** 0 when no rematch proposal is open. */
  rematchProposalId: UdonInt;
  /** Bit i is set once seat i has confirmed the proposal. */
  rematchConfirmed: UdonInt;
}

function lobbyRulesOf(state: SyncGameState): LobbyRules | null {
  if (!SyncRules.isValid(state)) return null;
  const rules = SyncRules.resolve(state);
  return {
    playerCount: rules.playerCount,
    version: rules.version,
    returnPoints: rules.returnPoints,
    terminationTargetPoints: rules.terminationTargetPoints,
  };
}

export function lobbyViewOf(state: SyncGameState): LobbyView {
  const seats: LobbySeat[] = [];
  for (const slot of state.slots)
    seats.push({ pid: slot.pid, name: slot.name });
  return {
    open: state.phase === "lobby",
    seats,
    rules: lobbyRulesOf(state),
    matchLength: state.matchLength,
    startingPoints: state.startingPoints,
    cpuStyle: state.cpuStyle,
    takeoverStyle: state.takeoverStyle,
    rematchProposalId: state.rematchProposalId,
    rematchConfirmed: state.rematchConfirmed,
  };
}
