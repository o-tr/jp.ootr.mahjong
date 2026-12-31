/**
 * マスター移行マネージャー
 *
 * マスター移行時の処理を管理する。Udon基盤の前提:
 * - VRChatのUdonSharpでは、ルームのマスターが切断すると自動的に新マスターが選出
 * - 同期変数（UdonSynced）の所有権は新マスターに自動移行
 * - マスターは常に1人のみ存在することがシステムによって保証
 *
 * マスター移行時の挙動:
 * 1. 状態の権威性: 新マスターが保持する状態が権威的となる
 * 2. 巻き戻りの許容: 旧マスターより進んだ状態を持つスレーブがいても、新マスターの状態で上書き
 * 3. バージョン管理: 新マスターは version を維持し、スレーブは新マスターからの同期を受け入れる
 * 4. アクション再送: 移行中に送信されたアクションは lastActionSeq で重複チェックされ、適用済みなら破棄
 */

import type { HandScoringService } from "../../application/ai/HandScoringService";
import type { WallService } from "../../domain/services/WallService";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import type { DelayedEventName } from "../types/NetworkAdapterListeners";
import type { NetworkEvent } from "../types/NetworkEvent";
import type { SyncGameState } from "../types/SyncState";
import {
  StateSerializer,
  type StateSerializerPort,
} from "../utils/StateSerializer";
import { MasterStateManager } from "./MasterStateManager";
import { SlaveStateManager } from "./SlaveStateManager";

export class MasterTransferListener {
  onMasterChanged(
    _isMaster: boolean,
    _newMasterId: string,
    _masterManager: MasterStateManager | null,
    _slaveManager: SlaveStateManager | null,
  ): void {}
}

/**
 * マスター移行マネージャー
 */
export class MasterTransferManager {
  private readonly adapter: INetworkAdapter;
  private readonly localPlayerId: string;
  private stateSerializer: StateSerializerPort | null = null;
  private handScoringService: HandScoringService | null = null;
  private wallService: WallService | null = null;

  /** 現在のマスターID */
  private currentMasterId: string | null = null;

  /** マスター状態マネージャー（マスター時のみ） */
  private masterManager: MasterStateManager | null = null;

  /** スレーブ状態マネージャー（スレーブ時のみ） */
  private slaveManager: SlaveStateManager | null = null;

  /** ローカルに保持している状態（マスター移行用） */
  private localState: SyncGameState | null = null;

  /** マスター変更時のコールバック */
  private onMasterChangedListener: MasterTransferListener | null = null;

  private requireStateSerializer(): StateSerializerPort {
    if (!this.stateSerializer) {
      throw new Error("StateSerializerService is not initialized");
    }
    return this.stateSerializer;
  }

  private requireMasterDeps(): {
    stateSerializer: StateSerializerPort;
    handScoringService: HandScoringService;
    wallService: WallService;
  } {
    const stateSerializer = this.stateSerializer;
    const handScoringService = this.handScoringService;
    const wallService = this.wallService;
    if (!stateSerializer || !handScoringService || !wallService) {
      throw new Error("MasterTransferManager dependencies are not initialized");
    }
    return { stateSerializer, handScoringService, wallService };
  }

  constructor(
    adapter: INetworkAdapter,
    deps?: {
      stateSerializer?: StateSerializerPort;
      handScoringService?: HandScoringService;
      wallService?: WallService;
    },
  ) {
    this.adapter = adapter;
    this.localPlayerId = adapter.getLocalPlayerId();
    // Nested ifs instead of `?.`/`??`: conditional expressions cannot run while
    // an object is being built.
    let stateSerializer: StateSerializerPort | null = null;
    let handScoringService: HandScoringService | null = null;
    let wallService: WallService | null = null;
    if (deps !== undefined) {
      if (deps.stateSerializer !== undefined) {
        stateSerializer = deps.stateSerializer;
      }
      if (deps.handScoringService !== undefined) {
        handScoringService = deps.handScoringService;
      }
      if (deps.wallService !== undefined) {
        wallService = deps.wallService;
      }
    }
    this.stateSerializer = stateSerializer;
    this.handScoringService = handScoringService;
    this.wallService = wallService;

    // アダプタの通知は呼び出し側が一度だけ購読し、handle* へ渡す。
    // リスナーは登録解除できないため、作り直すたびに登録すると増え続ける

    // 初期状態を設定
    let currentMasterId: string | null = null;
    if (adapter.isMaster()) {
      currentMasterId = this.localPlayerId;
    }
    this.currentMasterId = currentMasterId;
  }

  /**
   * 現在マスターかどうかを返す
   */
  isMaster(): boolean {
    return this.adapter.isMaster();
  }

  /**
   * 現在のマスターIDを取得
   */
  getCurrentMasterId(): string | null {
    return this.currentMasterId;
  }

  /**
   * マスター状態マネージャーを取得
   */
  getMasterManager(): MasterStateManager | null {
    return this.masterManager;
  }

  /**
   * スレーブ状態マネージャーを取得
   */
  getSlaveManager(): SlaveStateManager | null {
    return this.slaveManager;
  }

  /**
   * マスター変更時のコールバックを設定
   */
  onMasterChanged(listener: MasterTransferListener): void {
    this.onMasterChangedListener = listener;
  }

  /**
   * マスター変更通知を処理
   */
  handleMasterChanged(newMasterId: string): void {
    const amINewMaster = newMasterId === this.localPlayerId;

    this.currentMasterId = newMasterId;

    if (amINewMaster) {
      // 自分が新マスターになった
      // The orchestrator publishes right after promotion (with a bumped version). A publish here
      // would reuse the version of the old authority's last state with changed master flags, so two
      // different states would carry one version number.
      this.initializeAsMaster(false);
    } else {
      // 他のプレイヤーが新マスターになった
      this.acceptNewMaster(newMasterId);
    }

    // コールバックを呼び出し
    this.onMasterChangedListener?.onMasterChanged(
      amINewMaster,
      newMasterId,
      this.masterManager,
      this.slaveManager,
    );
  }

  /**
   * 自分が新マスターになった場合の初期化
   */
  initializeAsMaster(publish: boolean): void {
    // スレーブマネージャーをクリーンアップ
    if (this.slaveManager) {
      this.slaveManager.dispose();
      this.slaveManager = null;
    }

    // 現在保持している状態でマスターマネージャーを初期化
    if (this.localState) {
      // スロットのマスターフラグを更新
      const newState = this.updateMasterFlag(
        this.localState,
        this.localPlayerId,
      );

      const deps = this.requireMasterDeps();
      this.masterManager = new MasterStateManager(
        this.adapter,
        newState,
        undefined,
        {
          stateSerializer: deps.stateSerializer,
          handScoringService: deps.handScoringService,
          wallService: deps.wallService,
        },
      );

      // イベントハンドラを設定
      this.setupMasterEventHandlers();

      // 状態を同期
      if (publish) {
        // The new state shares its tile arrays with the state held here.
        this.adapter.setSyncState(
          StateSerializer.handOverSyncGameState(newState),
        );
      }
    }
  }

  /**
   * 保持しているマスターマネージャーを破棄する。
   * アダプタのリスナーは登録解除できないため、マネージャーを失くして
   * 以後のイベントを無処理にする（権威を別のマネージャーへ一本化する用途）。
   */
  releaseMasterManager(): void {
    this.masterManager?.dispose();
    this.masterManager = null;
  }

  /**
   * スレーブとして新マスターを受け入れる
   */
  acceptNewMaster(newMasterId: string): void {
    // マスターマネージャーをクリーンアップ
    if (this.masterManager) {
      this.masterManager.dispose();
      this.masterManager = null;
    }

    // スレーブマネージャーを作成（まだなければ）
    if (!this.slaveManager) {
      const stateSerializer = this.requireStateSerializer();
      this.slaveManager = new SlaveStateManager(this.adapter, {
        stateSerializer,
      });
      this.slaveManager.requestSync();
    }

    // ローカル状態のマスターフラグを更新（次回の同期で上書きされる）
    if (this.localState) {
      this.localState = this.updateMasterFlag(this.localState, newMasterId);
    }
  }

  /**
   * 状態のマスターフラグを更新
   */
  private updateMasterFlag(
    state: SyncGameState,
    newMasterId: string,
  ): SyncGameState {
    const newState = this.requireStateSerializer().forkTransition(state);

    for (const slot of newState.slots) {
      slot.master = slot.pid === newMasterId;
    }

    return newState;
  }

  /**
   * マスター用のイベントハンドラを設定
   */
  private setupMasterEventHandlers(): void {
    if (!this.masterManager) {
      return;
    }

    // スレーブからのイベントと切断は呼び出し側が受け取り、handle* へ渡す
  }

  /**
   * 初期状態で開始（マスターまたはスレーブとして）
   *
   * @param initialState 初期状態（マスターの場合のみ使用）
   */
  start(initialState?: SyncGameState): void {
    if (this.adapter.isMaster()) {
      // マスターとして開始
      if (initialState) {
        this.localState =
          this.requireStateSerializer().cloneSyncGameState(initialState);
        this.initializeAsMaster(true);
      }
    } else {
      // スレーブとして開始
      const stateSerializer = this.requireStateSerializer();
      this.slaveManager = new SlaveStateManager(this.adapter, {
        stateSerializer,
      });
      this.slaveManager.requestSync();
      this.currentMasterId = null; // マスターIDは同期状態から取得
    }
  }

  /**
   * 現在の同期状態を取得
   */
  getSyncState(): SyncGameState | null {
    if (this.masterManager) {
      return this.masterManager.getSyncState();
    }
    if (this.slaveManager) {
      return this.slaveManager.getSyncState();
    }
    const state = this.localState;
    return state === null
      ? null
      : this.requireStateSerializer().cloneSyncGameState(state);
  }

  /**
   * 遅延イベントを、昇格して作ったマスターマネージャーへ渡す
   */
  handleDelayedEvent(name: DelayedEventName): void {
    this.masterManager?.handleDelayedEvent(name);
  }

  /**
   * リソースをクリーンアップ
   */
  dispose(): void {
    if (this.masterManager) {
      this.masterManager.dispose();
      this.masterManager = null;
    }
    if (this.slaveManager) {
      this.slaveManager.dispose();
      this.slaveManager = null;
    }
    this.onMasterChangedListener = null;
    this.localState = null;
  }

  /**
   * 保持している状態へ席名だけを取り込む。昇格したときに、名簿が追いつく前の
   * 名前へ戻らないようにする
   */
  applySeatNames(state: SyncGameState): void {
    const local = this.localState;
    if (!local || local.version !== state.version) {
      return;
    }
    this.localState = StateSerializer.withSeatNames(local, state);
  }

  /**
   * 最後に受け取った状態。スレーブマネージャーがバージョンで弾いた状態も含む
   * （権威が替わる直前に届いた、遅れた新権威の状態を取りこぼさないため）
   */
  getLatestReceivedState(): SyncGameState | null {
    const state = this.localState;
    return state === null
      ? null
      : this.requireStateSerializer().cloneSyncGameState(state);
  }

  handleSyncStateChanged(state: SyncGameState): void {
    this.localState = this.requireStateSerializer().cloneSyncGameState(state);
    this.slaveManager?.handleSyncStateChanged(state);
  }

  handleEventFromSlave(event: NetworkEvent, senderId: string): void {
    this.masterManager?.handleNetworkEvent(event, senderId);
  }

  handlePlayerLeft(playerId: string): void {
    this.masterManager?.handlePlayerDisconnect(playerId);
  }
}
