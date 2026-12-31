import { HandScoringService } from "../../application/ai/HandScoringService";
import { WallService } from "../../domain/services/WallService";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import {
  type MasterTransferListener,
  MasterTransferManager,
} from "../logic/MasterTransferManager";
import type { DelayedEventName } from "../types/NetworkAdapterListeners";
import type { NetworkEvent } from "../types/NetworkEvent";
import type { SyncGameState } from "../types/SyncState";
import { StateSerializerService } from "../utils/StateSerializer";

export class TransferManagersFacade {
  private stateSerializer: StateSerializerService;
  private handScoringService: HandScoringService;
  private wallService: WallService;
  private transferManager: MasterTransferManager | null = null;

  constructor() {
    this.stateSerializer = new StateSerializerService();
    this.handScoringService = new HandScoringService();
    this.wallService = new WallService();
  }

  initialize(
    adapter: INetworkAdapter,
    masterTransferListener: MasterTransferListener,
  ): void {
    this.dispose();
    this.transferManager = new MasterTransferManager(adapter, {
      stateSerializer: this.stateSerializer,
      handScoringService: this.handScoringService,
      wallService: this.wallService,
    });
    this.transferManager.onMasterChanged(masterTransferListener);
  }

  getSyncState(): SyncGameState | null {
    return this.transferManager?.getSyncState() ?? null;
  }

  getLatestReceivedState(): SyncGameState | null {
    return this.transferManager?.getLatestReceivedState() ?? null;
  }

  applySeatNames(state: SyncGameState): void {
    this.transferManager?.applySeatNames(state);
  }

  releaseMasterManager(): void {
    this.transferManager?.releaseMasterManager();
  }

  acceptNewMaster(newMasterId: string): void {
    this.transferManager?.acceptNewMaster(newMasterId);
  }

  handleMasterChanged(newMasterId: string): void {
    this.transferManager?.handleMasterChanged(newMasterId);
  }

  handleSyncStateChanged(state: SyncGameState): void {
    this.transferManager?.handleSyncStateChanged(state);
  }

  handleEventFromSlave(event: NetworkEvent, senderId: string): void {
    this.transferManager?.handleEventFromSlave(event, senderId);
  }

  handlePlayerLeft(playerId: string): void {
    this.transferManager?.handlePlayerLeft(playerId);
  }

  handleDelayedEvent(name: DelayedEventName): void {
    this.transferManager?.handleDelayedEvent(name);
  }

  dispose(): void {
    if (this.transferManager) {
      this.transferManager.dispose();
      this.transferManager = null;
    }
  }
}
