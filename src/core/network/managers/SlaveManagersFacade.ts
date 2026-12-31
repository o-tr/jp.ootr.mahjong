import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { GameStateDTO } from "../../application/dtos/GameStateDTO";
import type { TurnActionDTO } from "../../application/dtos/TurnActionDTO";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import { SlaveStateManager } from "../logic/SlaveStateManager";
import type { ManagerStateChangedListener } from "../types/NetworkAdapterListeners";
import type { SyncGameState } from "../types/SyncState";
import { StateSerializerService } from "../utils/StateSerializer";

export class SlaveManagersFacade {
  private stateSerializer: StateSerializerService;
  private slaveManager: SlaveStateManager | null = null;

  constructor() {
    this.stateSerializer = new StateSerializerService();
  }

  hasManager(): boolean {
    return this.slaveManager !== null;
  }

  initialize(
    adapter: INetworkAdapter,
    stateChangedListener: ManagerStateChangedListener,
    allowTableModeSwitch: boolean = false,
  ): void {
    this.dispose();
    this.slaveManager = new SlaveStateManager(
      adapter,
      {
        stateSerializer: this.stateSerializer,
      },
      allowTableModeSwitch,
    );
    this.slaveManager.onStateChanged(stateChangedListener);
  }

  dispose(): void {
    if (this.slaveManager) {
      this.slaveManager.dispose();
      this.slaveManager = null;
    }
  }

  handleSyncStateChanged(state: SyncGameState): void {
    this.slaveManager?.handleSyncStateChanged(state);
  }

  findSeatIndex(playerId: string): UdonInt | null {
    return this.slaveManager ? this.slaveManager.findSeatIndex(playerId) : null;
  }

  isTurnFor(playerId: string): boolean {
    return this.slaveManager ? this.slaveManager.isTurnFor(playerId) : false;
  }

  getAcceptedVersion(): UdonInt | null {
    return this.slaveManager?.getAcceptedVersion() ?? null;
  }

  observedRemainingMs(snapshot: SyncGameState): number {
    return this.slaveManager?.observedRemainingMs(snapshot) ?? -1;
  }

  hasLocalActionClock(version: UdonInt, startMs: number): boolean {
    return this.slaveManager?.hasLocalActionClock(version, startMs) ?? false;
  }

  getLocalActionRemainingMs(version: UdonInt, startMs: number): number {
    return this.slaveManager?.getLocalActionRemainingMs(version, startMs) ?? -1;
  }

  getSyncState(): SyncGameState | null {
    return this.slaveManager ? this.slaveManager.getSyncState() : null;
  }

  followNewAuthority(latest: SyncGameState | null): void {
    this.slaveManager?.followNewAuthority(latest);
  }

  applySeatNames(state: SyncGameState): void {
    this.slaveManager?.applySeatNames(state);
  }

  getGameStateDTO(): GameStateDTO | null {
    return this.slaveManager ? this.slaveManager.toGameStateDTO() : null;
  }

  sendAction(action: TurnActionDTO): void {
    this.slaveManager?.sendAction(action);
  }

  requestJoinAsPlayer(slotIndex?: UdonInt): void {
    this.slaveManager?.requestJoinAsPlayer(slotIndex);
  }

  requestLeaveGame(): void {
    this.slaveManager?.requestLeaveGame();
  }

  requestStartGame(): void {
    this.slaveManager?.requestStartGame();
  }

  getOpenRematchProposalId(): UdonInt {
    return this.slaveManager
      ? this.slaveManager.getOpenRematchProposalId()
      : UdonTypeConverters.toUdonInt(0);
  }

  requestRematchConfirm(proposalId: UdonInt): void {
    this.slaveManager?.requestRematchConfirm(proposalId);
  }

  requestEndGame(): void {
    this.slaveManager?.requestEndGame();
  }

  requestSync(): void {
    this.slaveManager?.requestSync();
  }
}
