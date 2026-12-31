import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { HandScoringService } from "../../application/ai/HandScoringService";
import type { GameStateDTO } from "../../application/dtos/GameStateDTO";
import type { TurnActionDTO } from "../../application/dtos/TurnActionDTO";
import { NetworkRoundResult } from "../../application/orchestrators/NetworkRoundResult";
import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { WallService } from "../../domain/services/WallService";
import type { GameLength } from "../../domain/value-objects/GameLength";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import { MasterStateManager } from "../logic/MasterStateManager";
import type {
  DelayedEventName,
  ManagerStateChangedListener,
} from "../types/NetworkAdapterListeners";
import type { NetworkEvent } from "../types/NetworkEvent";
import type { SyncCpuStyle, SyncGameState } from "../types/SyncState";
import { StateSerializerService } from "../utils/StateSerializer";

export class MasterManagersFacade {
  private stateSerializer: StateSerializerService;
  private handScoringService: HandScoringService;
  private wallService: WallService;
  private roundResult: NetworkRoundResult;
  private readonly shapeService: HandAnalyzerDecompositionService;
  private masterManager: MasterStateManager | null = null;

  constructor(shapeService?: HandAnalyzerDecompositionService) {
    let shapes: HandAnalyzerDecompositionService;
    if (shapeService === undefined) {
      shapes = new HandAnalyzerDecompositionService();
    } else {
      shapes = shapeService;
    }
    this.shapeService = shapes;
    this.stateSerializer = new StateSerializerService();
    this.handScoringService = new HandScoringService();
    this.wallService = new WallService();
    this.roundResult = new NetworkRoundResult(shapes);
  }

  hasManager(): boolean {
    return this.masterManager !== null;
  }

  initialize(
    adapter: INetworkAdapter,
    initialState: SyncGameState,
    stateChangedListener: ManagerStateChangedListener,
    manualSeating: boolean = false,
    allowTableModeSwitch: boolean = false,
  ): void {
    this.dispose();
    this.masterManager = new MasterStateManager(
      adapter,
      initialState,
      { manualSeating, allowTableModeSwitch },
      {
        stateSerializer: this.stateSerializer,
        handScoringService: this.handScoringService,
        wallService: this.wallService,
        roundResult: this.roundResult,
      },
      this.shapeService,
    );
    this.masterManager.onStateChange(stateChangedListener);
  }

  dispose(): void {
    if (this.masterManager) {
      this.masterManager.dispose();
      this.masterManager = null;
    }
  }

  findSeatIndex(playerId: string): UdonInt | null {
    return this.masterManager
      ? this.masterManager.findSeatIndex(playerId)
      : null;
  }

  isTurnFor(playerId: string): boolean {
    return this.masterManager ? this.masterManager.isTurnFor(playerId) : false;
  }

  hasLocalActionClock(version: UdonInt, startMs: number): boolean {
    return this.masterManager?.hasLocalActionClock(version, startMs) ?? false;
  }

  getLocalActionRemainingMs(version: UdonInt, startMs: number): number {
    return this.masterManager
      ? this.masterManager.getLocalActionRemainingMs(version, startMs)
      : -1;
  }

  getAcceptedVersion(): UdonInt | null {
    return this.masterManager?.getAcceptedVersion() ?? null;
  }

  getSyncState(): SyncGameState | null {
    return this.masterManager ? this.masterManager.getSyncState() : null;
  }

  applySeatNames(state: SyncGameState): void {
    this.masterManager?.applySeatNames(state);
  }

  getEndedResultId(): UdonInt | null {
    return this.masterManager ? this.masterManager.getEndedResultId() : null;
  }

  getGameStateDTO(): GameStateDTO | null {
    return this.masterManager ? this.masterManager.toGameStateDTO() : null;
  }

  processCurrentAction(playerId: string, action: TurnActionDTO): boolean {
    return this.masterManager
      ? this.masterManager.processCurrentAction(playerId, action)
      : false;
  }

  processPlayerAction(
    playerId: string,
    action: TurnActionDTO,
    seq: UdonInt,
  ): boolean {
    return this.masterManager
      ? this.masterManager.processPlayerAction(playerId, action, seq)
      : false;
  }

  handleDelayedEvent(name: DelayedEventName): void {
    this.masterManager?.handleDelayedEvent(name);
  }

  handleNetworkEvent(event: NetworkEvent, senderId: string): void {
    this.masterManager?.handleNetworkEvent(event, senderId);
  }

  handlePlayerDisconnect(playerId: string): void {
    this.masterManager?.handlePlayerDisconnect(playerId);
  }

  handleSetLobbyMatchLength(matchLength: GameLength): boolean {
    return this.masterManager?.handleSetLobbyMatchLength(matchLength) ?? false;
  }

  handleSetLobbyTakeoverStyle(style: SyncCpuStyle | null): boolean {
    return this.masterManager?.handleSetLobbyTakeoverStyle(style) ?? false;
  }

  handleSetLobbyCpuStyle(cpuStyle: SyncCpuStyle): boolean {
    return this.masterManager?.handleSetLobbyCpuStyle(cpuStyle) ?? false;
  }

  handleStartGame(requesterId: string): boolean {
    return this.masterManager
      ? this.masterManager.handleStartGame(requesterId)
      : false;
  }

  handleSoloRematch(
    requesterId: string,
    shuffleSeats: boolean,
    assignmentSeed: UdonInt,
    wallSeed: UdonInt,
  ): boolean {
    return this.masterManager
      ? this.masterManager.handleSoloRematch(
          requesterId,
          shuffleSeats,
          assignmentSeed,
          wallSeed,
        )
      : false;
  }

  handleRematchPropose(
    requesterId: string,
    shuffleSeats: boolean,
    assignmentSeed: UdonInt,
    wallSeed: UdonInt,
  ): UdonInt {
    return this.masterManager
      ? this.masterManager.handleRematchPropose(
          requesterId,
          shuffleSeats,
          assignmentSeed,
          wallSeed,
        )
      : UdonTypeConverters.toUdonInt(0);
  }

  handleRematchConfirm(requesterId: string, proposalId: UdonInt): boolean {
    return this.masterManager
      ? this.masterManager.handleRematchConfirm(requesterId, proposalId)
      : false;
  }

  handleJoinAsPlayer(observerId: string, slotIndex?: UdonInt): boolean {
    return this.masterManager
      ? this.masterManager.handleJoinAsPlayer(observerId, slotIndex)
      : false;
  }

  resumeAfterPromotion(presentPlayerIds: string[], observedMs = -1): void {
    this.masterManager?.resumeAfterPromotion(presentPlayerIds, observedMs);
  }

  handleLeaveGame(playerId: string): void {
    this.masterManager?.handleLeaveGame(playerId);
  }

  checkCallTimeout(): void {
    this.masterManager?.checkCallTimeout();
  }

  checkTurnTimeout(): void {
    this.masterManager?.checkTurnTimeout();
  }

  advanceRound(scenarioSeed: UdonInt | null): boolean {
    return this.masterManager
      ? this.masterManager.advanceRound(scenarioSeed)
      : false;
  }

  handleEndGame(requesterId: string): boolean {
    return this.masterManager
      ? this.masterManager.handleEndGame(requesterId)
      : false;
  }
}
