/**
 * ネットワークゲームオーケストレーター
 *
 * ネットワーク対応版のゲーム進行管理クラス。
 * マスター/スレーブモデルに基づいて複数プレイヤーのゲームを管理する。
 *
 * マスター時:
 * - ゲーム状態の権威的管理
 * - プレイヤーアクションの検証と適用
 * - CPUプレイヤーのアクション決定
 * - 同期変数の更新と全クライアントへのブロードキャスト
 *
 * スレーブ時:
 * - マスターから受信した状態の表示
 * - ローカルプレイヤーのアクション送信
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { GameLength } from "../../domain/value-objects/GameLength";
import { Tile } from "../../domain/value-objects/Tile";
import type { INetworkAdapter } from "../../network/adapters/INetworkAdapter";
import { MasterTransferListener } from "../../network/logic/MasterTransferManager";
import { SlaveManagersFacade } from "../../network/managers/SlaveManagersFacade";
import { TransferManagersFacade } from "../../network/managers/TransferManagersFacade";
import {
  DelayedEventListener,
  type DelayedEventName,
  EventFromSlaveListener,
  ManagerStateChangedListener,
  MasterChangedListener,
  type NetworkGameStateListener,
  PlayerJoinedListener,
  PlayerLeftListener,
  SeatNamesChangedListener,
  SyncStateChangedListener,
} from "../../network/types/NetworkAdapterListeners";
import {
  actionEvent,
  type NetworkEvent,
} from "../../network/types/NetworkEvent";
import type { PlayerCount } from "../../network/types/PlayerCount";
import type { SyncCpuStyle } from "../../network/types/SyncState";
import {
  type SyncGameState,
  type SyncPlayerSlot,
  SyncRules,
} from "../../network/types/SyncState";
import { StateSerializer } from "../../network/utils/StateSerializer";
import type { GameStateDTO } from "../dtos/GameStateDTO";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";
import type {
  IInputProvider,
  InputProviderCallbackHandler,
  TurnActionContext,
} from "../ports/IInputProvider";
import type {
  IRoundResultConfirmation,
  IUIRenderer,
  SeatNameData,
  SeatNamesData,
} from "../ports/IUIRenderer";
import { copyRoundResult } from "../presenters/copyRoundResult";
import { presentGameState } from "../presenters/presentGameState";
import {
  rosterNoticeLabel,
  roundStatusLabel,
} from "../presenters/RoundStatusLabel";
import { winDetailText } from "../presenters/WinDetailText";
import { NetworkCallRules } from "./NetworkCallRules";
import { NetworkHandAnalysisScope } from "./NetworkHandAnalysisScope";

/**
 * ネットワークゲームオプション
 */
export type NetworkGameOptions = {
  /** プレイヤー人数（3人または4人） */
  playerCount: PlayerCount;
  /** タイムアウト秒数（0=無制限） */
  timeout?: UdonInt;
  /** Opt into shared deadlines. Calls are independent of each seat's per-hand turn reserve. */
  clock?: { callSeconds: number; bankSeconds: number };
  /** 初期スコア */
  initialScore?: UdonInt;
  matchLength?: GameLength;
  ruleId?: UdonInt;
  ruleVersion?: UdonInt;
  /** 初期シード（省略時はランダム） */
  seed?: UdonInt;
};

class NetworkGameStateChangedListener extends ManagerStateChangedListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onSyncStateChanged(state: SyncGameState): void {
    this.orchestrator.handleStateChanged(state);
  }
}

class NetworkGameAdapterSyncStateListener extends SyncStateChangedListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onSyncStateChanged(state: SyncGameState): void {
    this.orchestrator.handleAdapterSyncStateChanged(state);
  }
}

class NetworkGameSeatNamesListener extends SeatNamesChangedListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onSeatNamesChanged(state: SyncGameState): void {
    this.orchestrator.handleSeatNamesChanged(state);
  }
}

class NetworkGameEventListener extends EventFromSlaveListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onEventFromSlave(event: NetworkEvent, senderId: string): void {
    this.orchestrator.handleNetworkEvent(event, senderId);
  }
}

class NetworkGamePlayerJoinedListener extends PlayerJoinedListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onPlayerJoined(playerId: string): void {
    this.orchestrator.handlePlayerJoined(playerId);
  }
}

class NetworkGamePlayerLeftListener extends PlayerLeftListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onPlayerLeft(playerId: string): void {
    this.orchestrator.handlePlayerLeft(playerId);
  }
}

class NetworkGameDelayedEventListener extends DelayedEventListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onDelayedEvent(name: DelayedEventName): void {
    this.orchestrator.handleDelayedEvent(name);
  }
}

class NetworkGameMasterChangedListener extends MasterChangedListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onMasterChanged(newMasterId: string): void {
    this.orchestrator.handleAdapterMasterChanged(newMasterId);
  }
}

class NetworkGameMasterTransferListener extends MasterTransferListener {
  constructor(private readonly orchestrator: NetworkGameOrchestrator) {
    super();
  }

  override onMasterChanged(isMaster: boolean, newMasterId: string): void {
    this.orchestrator.handleMasterChangedFromTransfer(isMaster, newMasterId);
  }
}

/**
 * ネットワークゲームオーケストレーター
 *
 * Implements InputProviderCallbackHandler for event-driven input handling.
 */
@UdonBehaviour({ syncMode: "None" })
export class NetworkGameOrchestrator
  extends TypeUdonBehaviour
  implements InputProviderCallbackHandler
{
  private readonly analysisScope = new NetworkHandAnalysisScope();
  private slaveManagers: SlaveManagersFacade;
  private transferManagers: TransferManagersFacade;
  private readonly callRules = new NetworkCallRules();
  private isActive = false;
  private englishRoundStatus = false;
  private shownPhaseStatusJa = "";
  private shownPhaseStatusEn = "";
  private startOptions: NetworkGameOptions | null = null;
  /** 表示済みの局結果。同じ結果で届く状態更新のたびに確認を消さないために持つ */
  private shownResultId: UdonInt | null = null;
  /**
   * How long the authority waits for every seat to confirm a result. Only a
   * seat's own player can write its confirmation, so without a limit one idle
   * player stops the table.
   */
  private readonly resultDeadlineMs: number = 60000;
  /** The result being waited on, and when this authority started waiting. */
  private awaitedResultId: UdonInt | null = null;
  private resultWaitStartMs = 0;
  /** 入力待機中のバージョン（キャンセル判定用） */
  private pendingInputVersion: UdonInt | null = null;
  /** 現在のリクエストID（レースコンディション防止用） */
  private currentRequestId: UdonInt = UdonTypeConverters.toUdonInt(0);
  /** 待機中のリクエストID */
  private pendingRequestId: UdonInt | null = null;
  private pendingInputOwnerId = "";
  private pendingCallSeq: UdonInt | null = null;
  /** マスターハンドラが登録済みか */
  private masterHandlersRegistered = false;

  /** 状態変更時のコールバック */
  private onStateChangedListener: NetworkGameStateListener | null = null;

  /** New-style callback-based input provider (optional) */
  private callbackInputProvider: IInputProvider | null = null;

  private readonly eventListener: EventFromSlaveListener;
  private readonly seatNamesListener: SeatNamesChangedListener;
  private seatNamesListenerRegistered = false;
  private readonly playerJoinedListener: PlayerJoinedListener;
  private readonly playerLeftListener: PlayerLeftListener;
  private readonly delayedEventListener: DelayedEventListener;
  private readonly syncStateListener: SyncStateChangedListener;
  private readonly masterChangedListener: MasterChangedListener;
  private adapterListenersRegistered = false;
  private delayedEventListenerRegistered = false;

  /**
   * テスト用のフック。局ごとの牌山シードを順に与える（シナリオの再現に使う）。
   * 空、または使い切ったあとは乱数になる。通常のシーンでは空のままにする。
   */
  @SerializeField
  private scenarioSeeds: string[] = [];

  private scenarioSeedIndex = 0;

  // Scene configuration: an existing table keeps its original automatic seat.
  @SerializeField
  private manualSeating = false;

  @SerializeField
  private allowTableModeSwitch = false;

  usesManualSeating(): boolean {
    return this.manualSeating;
  }

  @SerializeField
  private adapter: INetworkAdapter | null = null;

  @SerializeField
  private renderer: IUIRenderer | null = null;

  @SerializeField
  private inputProvider: IInputProvider | null = null;

  @SerializeField
  private resultConfirmation: IRoundResultConfirmation | null = null;

  constructor() {
    super();
    this.transferManagers = new TransferManagersFacade();
    this.slaveManagers = new SlaveManagersFacade();
    this.seatNamesListener = new NetworkGameSeatNamesListener(this);
    this.eventListener = new NetworkGameEventListener(this);
    this.playerJoinedListener = new NetworkGamePlayerJoinedListener(this);
    this.playerLeftListener = new NetworkGamePlayerLeftListener(this);
    this.delayedEventListener = new NetworkGameDelayedEventListener(this);
    this.syncStateListener = new NetworkGameAdapterSyncStateListener(this);
    this.masterChangedListener = new NetworkGameMasterChangedListener(this);
  }

  Start(): void {
    // The field is nullable on purpose: with a non-null declaration the compiler
    // trusts the type, drops this check and replaces the provider that
    // initializeDependencies installed with the unset field.
    const provided = this.inputProvider;
    if (provided !== null) {
      this.setInputProvider(provided);
    }
  }

  initializeDependencies(
    adapter: INetworkAdapter,
    renderer: IUIRenderer,
    inputProvider: IInputProvider,
    resultConfirmation: IRoundResultConfirmation,
  ): void {
    this.adapter = adapter;
    this.renderer = renderer;
    this.shownPhaseStatusJa = "";
    this.shownPhaseStatusEn = "";
    this.resultConfirmation = resultConfirmation;
    this.setInputProvider(inputProvider);
  }

  private requireAdapter(): INetworkAdapter {
    const adapter = this.adapter;
    if (adapter === null) {
      throw new Error("Network adapter is not configured");
    }
    return adapter;
  }

  private requireRenderer(): IUIRenderer {
    const renderer = this.renderer;
    if (renderer === null) {
      throw new Error("UI renderer is not configured");
    }
    return renderer;
  }

  /**
   * 状態変更時のコールバックを設定
   */
  onStateChanged(listener: NetworkGameStateListener): void {
    this.onStateChangedListener = listener;
  }

  /**
   * Set a callback-based input provider for the new API.
   * If set, this will be used for event-driven input handling.
   *
   * IMPORTANT: Input providers MUST implement synchronous cancellation via
   * cancelPendingRequest(). When cancelPendingRequest() is called, any pending
   * callbacks MUST NOT fire. This is critical for race condition prevention.
   * If the provider cannot guarantee synchronous cancellation, stale callbacks
   * may incorrectly pass version checks.
   */
  setInputProvider(provider: IInputProvider): void {
    this.callbackInputProvider = provider;
    provider.setCallbackHandler(this);
  }

  /**
   * Build turn action context from the current sync state.
   * Used for requesting input via the callback-based API.
   */
  /**
   * Build turn action context from network state.
   *
   * LIMITATIONS: This is a simplified calculation. Some edge cases are not handled:
   * - isHaitei/isHoutei: Requires wall size (not in SyncState)
   * - isIppatsu: Requires turn tracking since riichi
   * - Riichi ankan restriction: Not validated here
   *
   * Invalid actions shown in UI will be rejected by Master validation.
   */
  private buildNetworkTurnActionContext(
    state: SyncGameState,
    slotIndex: UdonInt,
    requestId: UdonInt,
  ): TurnActionContext {
    // 添字読み出しは要素の存在を typeudon に証明できないので、ここで確かめる。
    const slot: SyncPlayerSlot | undefined = state.slots[Number(slotIndex)];
    if (slot === undefined) {
      throw new Error(`Seat ${slotIndex} is missing`);
    }

    // Calculate capabilities (simplified - see method JSDoc for limitations)
    const canTsumo = this.analysisScope.turnContextHelper.checkTsumo(
      state,
      slotIndex,
    );
    const canKan = this.analysisScope.turnContextHelper.checkKan(
      state,
      slotIndex,
    );
    const forbiddenDiscards =
      this.analysisScope.turnContextHelper.getForbiddenDiscards(
        state,
        slotIndex,
      );
    const canKita = this.analysisScope.turnContextHelper.checkKita(
      state,
      slotIndex,
    );

    // Convert SyncState string tiles to UdonInt TileCodes at the boundary
    const handTileCodes: UdonInt[] = [];
    for (const tileStr of slot.hand) {
      handTileCodes.push(StateSerializer.deserializeTile(tileStr).code);
    }
    const drawnTileCode: UdonInt | null = slot.drawnTile
      ? Tile.parse(slot.drawnTile).code
      : null;

    const ponTileCodes: UdonInt[] = [];
    for (const meld of this.analysisScope.turnContextHelper.convertSyncMelds(
      slot.melds,
    )) {
      if (meld.type === "pon") {
        for (const tile of meld.tiles) {
          ponTileCodes.push(tile.code);
        }
      }
    }

    const riichiDiscards = this.analysisScope.turnContextHelper.riichiDiscards(
      state,
      slotIndex,
      forbiddenDiscards,
    );

    // The input provider keeps the context until it is answered.
    const forbidden: UdonInt[] = [];
    for (const code of forbiddenDiscards) forbidden.push(code);
    const riichiTargets: UdonInt[] = [];
    for (const code of riichiDiscards) riichiTargets.push(code);
    return {
      canAbort: this.analysisScope.turnContextHelper.checkKyuushu(
        state,
        slotIndex,
      ),
      canKita,
      canTsumo,
      forbiddenDiscards: forbidden,
      canRiichi: riichiDiscards.length > 0,
      riichiDiscards: riichiTargets,
      canKan,
      isRiichi: slot.riichi,
      handTiles: handTileCodes,
      drawnTile: drawnTileCode,
      ponTiles: ponTileCodes,
      requestId,
    };
  }

  /**
   * Request turn action using the callback-based input provider.
   *
   * IMPORTANT: Callback providers MUST implement token-based cancellation.
   * We call cancelPendingRequest() before each new request to prevent stale
   * callbacks from being processed. Without proper cancellation, race conditions
   * can occur where old callbacks pass the version check.
   */
  requestTurnActionForCurrentState(): void {
    const state = this.getSyncState();
    if (!state || state.phase !== "playing" || state.pending !== null) return;

    const mySlotIndex = this.findMySlot(state);
    if (mySlotIndex === null || state.current !== mySlotIndex) return;

    if (this.callbackInputProvider) {
      // CRITICAL: Cancel previous request to prevent race condition.
      // This mitigates the risk of stale callbacks firing after state version changes.
      this.callbackInputProvider.cancelPendingRequest();

      // Generate request ID
      this.currentRequestId = UdonTypeConverters.toUdonInt(
        this.currentRequestId + 1n,
      );
      this.pendingRequestId = this.currentRequestId;
      this.pendingInputVersion = state.version;
      this.pendingInputOwnerId = this.requireAdapter().getMasterPlayerId();
      this.callbackInputProvider.requestTurnAction(
        this.buildNetworkTurnActionContext(
          state,
          mySlotIndex,
          this.currentRequestId,
        ),
      );
    }
  }

  // --- Context Building Helpers ---

  // =========================================================================
  // InputProviderCallbackHandler implementation
  // =========================================================================

  /**
   * Called when a turn action is selected via the callback-based input provider.
   *
   * RACE CONDITION MITIGATION: Two-layer validation
   * 1. requestId must match pendingRequestId (request-scoped validation)
   * 2. The state version must not have changed (requires synchronous cancellation)
   */
  onTurnActionSelected(action: TurnActionDTO, requestId: UdonInt): void {
    // Kan matching needs the full isolated state; ordinary actions need only
    // the accepted version and local seat. The authority still validates them.
    const isKan = action.type === "kan";
    const state = isKan ? this.getSyncState() : null;
    const version = isKan
      ? (state?.version ?? null)
      : (this.analysisScope.masterManagers.getAcceptedVersion() ??
        this.slaveManagers.getAcceptedVersion());
    if (version === null) return;

    // Layer 1: the requestId must match the pending request
    if (requestId !== this.pendingRequestId) {
      console.debug(
        `[NetworkGameOrchestrator] Ignoring callback: requestId mismatch (expected=${this.pendingRequestId}, got=${requestId})`,
      );
      return;
    }

    // Validate that we're expecting a callback
    if (this.pendingRequestId === null) {
      console.debug(
        "[NetworkGameOrchestrator] Ignoring callback: no pending request",
      );
      return;
    }

    // Layer 2: Version must match to accept the callback
    if (
      this.pendingInputVersion !== null &&
      this.pendingInputVersion !== version
    ) {
      console.debug(
        `[NetworkGameOrchestrator] Ignoring stale callback: version mismatch (pending=${this.pendingInputVersion}, current=${version})`,
      );
      return;
    }

    const seat =
      state === null ? this.getMySlotIndex() : this.findMySlot(state);
    if (seat === null) return;
    if (
      state !== null &&
      this.analysisScope.turnRules.match(state, seat, action) === null
    ) {
      this.requestTurnActionForCurrentState();
      return;
    }
    this.pendingInputVersion = null;
    this.pendingRequestId = null;
    this.sendAction(action);
  }

  /**
   * Called when a call action is selected via the callback-based input provider.
   */
  onCallActionSelected(action: TurnActionDTO | null): void {
    const state = this.getSyncState();
    const seq = this.pendingCallSeq;
    if (state === null || seq === null || seq !== state.lastActionSeq + 1n)
      return;
    const pending = state.pending;
    if (pending === null) return;
    const seat = this.findMySlot(state);
    if (seat === null || !pending.waitingFor.includes(seat)) return;
    if (action !== null && action.type !== "ron") {
      const candidates: TurnActionDTO[] = [];
      for (const option of this.callRules.openOptions(state, seat, pending)) {
        if (option.type === action.type) candidates.push(option);
      }
      const wanted = action.meldTiles;
      if (wanted !== undefined) {
        for (const option of candidates) {
          if (
            option.meldTiles !== undefined &&
            this.callRules.sameCodes(option.meldTiles, wanted)
          ) {
            this.sendCallResponse(option, seq);
            return;
          }
        }
        return;
      }
      const first = candidates[0];
      if (first === undefined) return;
      if (candidates.length === 1) {
        this.sendCallResponse(first, seq);
        return;
      }
      const input = this.callbackInputProvider;
      if (input === null) return;
      const choices: Array<{ label: string; value: TurnActionDTO }> = [];
      for (const option of candidates) {
        const labels: string[] = [];
        const meldTiles: UdonInt[] = [];
        if (option.meldTiles !== undefined)
          for (const tile of option.meldTiles) {
            if (tile === undefined) continue;
            labels.push(Tile.fromCode(tile).toString());
            meldTiles.push(tile);
          }
        // The input provider keeps the choices until one is picked.
        choices.push({
          label: labels.join(" "),
          value: {
            type: option.type,
            discardDrawn: option.discardDrawn,
            targetTile: option.targetTile,
            targetPlayer: option.targetPlayer,
            meldTiles,
          },
        });
      }
      input.requestSelectOption("Select meld", choices);
      return;
    }
    this.sendCallResponse(action, seq);
  }

  private sendCallResponse(action: TurnActionDTO | null, seq: UdonInt): void {
    this.pendingCallSeq = null;
    const adapter = this.requireAdapter();
    if (adapter.isMaster())
      this.analysisScope.masterManagers.handleNetworkEvent(
        { type: "callResponse", seq, action: action ?? undefined },
        adapter.getLocalPlayerId(),
      );
    else if (action === null)
      adapter.sendEventToMaster({ type: "callResponse", seq });
    else adapter.sendEventToMaster(actionEvent("callResponse", action, seq));
  }

  /**
   * The network orchestrator never requests a confirmation, so the result is ignored.
   */
  onConfirmResult(_result: boolean): void {}

  /**
   * A meld option is a continuation of the outstanding call request.
   */
  onOptionSelected(value: TurnActionDTO): void {
    this.onCallActionSelected(value);
  }

  /**
   * Entry point for the scene bootstrap. All configuration values cross the
   * behaviour boundary by value; the internal options record is constructed here.
   */
  startConfiguredGame(
    playerCount: PlayerCount,
    timeout: UdonInt,
    initialScore: UdonInt,
  ): void {
    this.startConfiguredMatch(
      playerCount,
      timeout,
      initialScore,
      GameLength.Hanchan,
    );
  }

  /** Keep the original three-scalar entry above for existing scene callers. */
  startConfiguredMatch(
    playerCount: PlayerCount,
    timeout: UdonInt,
    initialScore: UdonInt,
    matchLength: GameLength,
  ): void {
    this.startGame({ playerCount, timeout, initialScore, matchLength });
  }

  startTimedMatch(
    playerCount: PlayerCount,
    timeout: UdonInt,
    initialScore: UdonInt,
    matchLength: GameLength,
    callSeconds: UdonInt,
    bankSeconds: UdonInt,
  ): void {
    this.startGame({
      playerCount,
      timeout,
      initialScore,
      matchLength,
      clock: {
        callSeconds: Number(callSeconds),
        bankSeconds: Number(bankSeconds),
      },
    });
  }

  /**
   * ゲームを開始する
   *
   * マスターの場合: 初期状態を生成し、ゲームループを開始
   * スレーブの場合: 状態受信を待機
   */
  startGame(options: NetworkGameOptions): void {
    const adapter = this.requireAdapter();
    if (!adapter.isConnected()) {
      throw new Error("Network adapter is not connected");
    }

    // Only the creator validates scene settings. Reject an invalid preset
    // before activating the session or registering irreversible listeners.
    const authority = adapter.isMaster();
    const freshLobby =
      authority && !adapter.hasSyncState()
        ? this.createInitialState(options)
        : null;
    this.analysisScope.clearShapeCaches();
    this.isActive = true;
    this.startOptions = options;
    if (!this.seatNamesListenerRegistered) {
      adapter.onSeatNamesChanged(this.seatNamesListener);
      this.seatNamesListenerRegistered = true;
    }
    // アダプタのリスナーは登録解除できないため、マネージャーを作り直しても一度だけ登録する
    if (!this.delayedEventListenerRegistered) {
      adapter.onDelayedEvent(this.delayedEventListener);
      this.delayedEventListenerRegistered = true;
    }
    // 同期状態とマスター変更も一度だけ登録する。マネージャーは作り直されるが、
    // アダプタのリスナーは登録解除できず、マネージャー自身を保持するリスナーは
    // behaviour のハンドルで表せないため、現在のマネージャーへここから渡す
    if (!this.adapterListenersRegistered) {
      adapter.onSyncStateChanged(this.syncStateListener);
      adapter.onMasterChanged(this.masterChangedListener);
      this.adapterListenersRegistered = true;
    }

    if (!authority) {
      this.startAsSlave();
    } else if (freshLobby !== null) {
      this.startAsMaster(freshLobby);
    } else {
      this.startByAdoptingState();
    }
  }

  /**
   * A client that owns the shared state before it finished starting up (the previous owner left,
   * or this client joined a running table and was handed the object) takes the state as it is
   * instead of publishing a fresh lobby over it: it starts as a slave on that state, then
   * promotes itself through the same path as an authority change.
   */
  private startByAdoptingState(): void {
    this.startAsSlave();
    this.transitionToMaster();
    // Publish at once so every client learns who holds the state now (a state from a different
    // owner is accepted even at an equal version).
    const adopted = this.analysisScope.masterManagers.getSyncState();
    if (adopted !== null)
      this.requireAdapter().setSyncState(
        StateSerializer.handOverSyncGameState(adopted),
      );
  }

  /**
   * マスターとしてゲームを開始
   */
  private startAsMaster(initialState: SyncGameState): void {
    const adapter = this.requireAdapter();
    const renderer = this.requireRenderer();

    for (let i = 0; i < initialState.slots.length; i++) {
      const slot = initialState.slots[i];
      if (slot === undefined) continue;
      slot.name = adapter.seatName(
        UdonTypeConverters.toUdonInt(i),
        slot.pid,
        slot.name,
      );
    }

    // MasterStateManager を初期化
    this.analysisScope.masterManagers.initialize(
      adapter,
      initialState,
      this.createStateChangedListener(),
      this.manualSeating,
      this.allowTableModeSwitch,
    );

    // スレーブからのイベントを監視
    this.registerMasterHandlers();

    // マスター移行を監視
    this.transferManagers.initialize(
      adapter,
      this.createMasterTransferListener(),
    );

    // 初期状態を同期
    adapter.setSyncState(StateSerializer.handOverSyncGameState(initialState));
    this.handleStateChanged(initialState);

    // 状態が lobby のままなので、ゲーム開始は別途 requestStartGame で行う
    this.renderStatusMessage(renderer, "プレイヤーを待っています");
  }

  /**
   * スレーブとしてゲームを開始
   */
  private startAsSlave(): void {
    const adapter = this.requireAdapter();
    const renderer = this.requireRenderer();
    // SlaveStateManager を初期化
    this.slaveManagers.initialize(
      adapter,
      this.createStateChangedListener(),
      this.allowTableModeSwitch,
    );

    // マスター移行を監視
    this.transferManagers.initialize(
      adapter,
      this.createMasterTransferListener(),
    );

    // 同期リクエスト。移行マネージャーが状態を保持できるよう、両方を作ってから行う
    this.slaveManagers.requestSync();

    this.renderStatusMessage(renderer, "接続しました。状態を待っています");
  }

  /**
   * 初期ゲーム状態を生成
   */
  private createInitialState(options: NetworkGameOptions): SyncGameState {
    const automatic = !this.manualSeating;
    const state = StateSerializer.createInitialSyncGameState(
      options.playerCount,
      automatic ? ["Player 1"] : [],
      options.seed ?? UdonTypeConverters.toUdonInt(0),
      options.timeout ?? UdonTypeConverters.toUdonInt(0),
      options.initialScore,
      options.matchLength ?? GameLength.Hanchan,
      options.ruleId,
      options.ruleVersion,
    );
    if (options.clock !== undefined)
      state.clock = SyncRules.freshClock(
        options.playerCount,
        options.clock.callSeconds,
        options.clock.bankSeconds,
      );
    // A follower may miss intermediate mode changes. Returning to the original
    // seat count must restore the very same preset it first received.
    if (
      this.manualSeating &&
      this.allowTableModeSwitch &&
      !SyncRules.isTableModePreset(state)
    )
      throw new Error("Switchable tables require profile starting points");
    const first = state.slots[0];
    if (first === undefined) {
      throw new Error("Initial state has no seats");
    }
    // A rejected lobby must not consume the first deal on retry.
    if (options.seed === undefined) {
      state.seed =
        this.takeScenarioSeed() ??
        UdonTypeConverters.toUdonInt(Math.floor(Math.random() * 1000000));
    }
    if (automatic) first.pid = this.requireAdapter().getLocalPlayerId();
    else first.master = false;
    state.turnStartTime = UdonTypeConverters.numberToUdonLong(0);
    if (!SyncRules.validClock(state)) throw new Error("Invalid action clock");
    return state;
  }

  private takeScenarioSeed(): UdonInt | null {
    const scenario: string | undefined =
      this.scenarioSeeds[this.scenarioSeedIndex];
    if (scenario !== undefined) {
      this.scenarioSeedIndex += 1;
      return UdonTypeConverters.toUdonInt(Number(scenario ?? "0"));
    }
    return null;
  }

  /** Local authority only. Match duration is never requested over the seat mailbox. */
  requestLobbyMatchLength(eastOnly: boolean): void {
    if (!this.isActive || !this.allowTableModeSwitch || !this.isAuthority())
      return;
    this.analysisScope.masterManagers.handleSetLobbyMatchLength(
      eastOnly ? GameLength.Tonpuusen : GameLength.Hanchan,
    );
  }

  /** Local authority only, like the match duration. */
  requestLobbyCpuStyle(cpuStyle: SyncCpuStyle): void {
    if (!this.isActive || !this.isAuthority()) return;
    this.analysisScope.masterManagers.handleSetLobbyCpuStyle(cpuStyle);
  }

  requestLobbyTakeoverStyle(style: SyncCpuStyle | null): void {
    if (!this.isActive || !this.isAuthority()) return;
    this.analysisScope.masterManagers.handleSetLobbyTakeoverStyle(style);
  }

  requestTableMode(playerCount: UdonInt): void {
    if (!this.allowTableModeSwitch) return;
    const state = this.getSyncState();
    if (
      state === null ||
      state.phase !== "lobby" ||
      state.playerCount === playerCount
    )
      return;
    const adapter = this.requireAdapter();
    if (adapter.isMaster())
      this.analysisScope.masterManagers.handleNetworkEvent(
        { type: "setTableMode", playerCount },
        adapter.getLocalPlayerId(),
      );
    else adapter.sendEventToMaster({ type: "setTableMode", playerCount });
  }

  /**
   * ゲーム開始をリクエスト（ロビーからプレイ開始）
   */
  requestStartGame(): void {
    const adapter = this.requireAdapter();
    const renderer = this.requireRenderer();
    if (adapter.isMaster() && this.analysisScope.masterManagers.hasManager()) {
      const success = this.analysisScope.masterManagers.handleStartGame(
        adapter.getLocalPlayerId(),
      );
      if (!success) {
        this.renderStatusMessage(renderer, "今は開始できません");
      }
    } else if (this.slaveManagers.hasManager()) {
      this.slaveManagers.requestStartGame();
    }
  }

  /** Explicit opt-in only. Never send this over the network for another seat. */
  requestSoloRematch(shuffleSeats: boolean): void {
    const adapter = this.requireAdapter();
    const lobby = this.analysisScope.masterManagers.getSyncState();
    if (!adapter.isMaster() || lobby === null || lobby.phase !== "lobby")
      return;
    const assignmentSeed = UdonTypeConverters.toUdonInt(
      Math.floor(Math.random() * 1000000),
    );
    let wallSeed = UdonTypeConverters.toUdonInt(
      Math.floor(Math.random() * 1000000),
    );
    while (wallSeed === assignmentSeed || wallSeed === lobby.seed) {
      wallSeed = UdonTypeConverters.toUdonInt((wallSeed + 1n) % 1000000n);
    }
    if (
      !this.analysisScope.masterManagers.handleSoloRematch(
        adapter.getLocalPlayerId(),
        shuffleSeats,
        assignmentSeed,
        wallSeed,
      )
    )
      this.renderStatusMessage(
        this.requireRenderer(),
        "一人で着席している場合のみ開始できます",
      );
  }

  /**
   * The owner (master) proposes a rematch to the seated humans. The seeds are the owner's own;
   * the event goes through the same path as a remote event, so the master checks it like any other.
   */
  requestRematchPropose(shuffleSeats: boolean): void {
    const adapter = this.requireAdapter();
    const lobby = this.analysisScope.masterManagers.getSyncState();
    if (!adapter.isMaster() || lobby === null || lobby.phase !== "lobby")
      return;
    const assignmentSeed = UdonTypeConverters.toUdonInt(
      Math.floor(Math.random() * 1000000),
    );
    let wallSeed = UdonTypeConverters.toUdonInt(
      Math.floor(Math.random() * 1000000),
    );
    while (wallSeed === assignmentSeed || wallSeed === lobby.seed) {
      wallSeed = UdonTypeConverters.toUdonInt((wallSeed + 1n) % 1000000n);
    }
    adapter.sendEventToMaster({
      type: "rematchPropose",
      shuffleSeats,
      assignmentSeed,
      wallSeed,
    });
  }

  /** Confirm the rematch proposal published in the lobby. Local master or remote client alike. */
  requestRematchConfirm(): void {
    const adapter = this.requireAdapter();
    if (adapter.isMaster() && this.analysisScope.masterManagers.hasManager()) {
      const proposal = this.analysisScope.masterManagers.getSyncState();
      if (proposal === null) return;
      this.analysisScope.masterManagers.handleNetworkEvent(
        { type: "rematchConfirm", proposalId: proposal.rematchProposalId },
        adapter.getLocalPlayerId(),
      );
    } else if (this.slaveManagers.hasManager()) {
      const id = this.slaveManagers.getOpenRematchProposalId();
      if (id > 0n) this.slaveManagers.requestRematchConfirm(id);
    }
  }

  /**
   * プレイヤーとしてゲームに参加
   */
  requestJoinAsPlayer(slotIndex?: UdonInt): void {
    const adapter = this.requireAdapter();
    if (adapter.isMaster() && this.analysisScope.masterManagers.hasManager()) {
      // master は自分宛てにイベントを送れないため直接処理する
      this.analysisScope.masterManagers.handleJoinAsPlayer(
        adapter.getLocalPlayerId(),
        slotIndex,
      );
    } else if (this.slaveManagers.hasManager()) {
      this.slaveManagers.requestJoinAsPlayer(slotIndex);
    }
  }

  /** Whether this client is the authority (the one that holds and publishes the game state). */
  isAuthority(): boolean {
    return this.requireAdapter().isMaster();
  }

  /**
   * ゲームから離脱
   */
  requestLeaveGame(): void {
    const adapter = this.requireAdapter();
    if (adapter.isMaster() && this.analysisScope.masterManagers.hasManager()) {
      this.analysisScope.masterManagers.handleLeaveGame(
        adapter.getLocalPlayerId(),
      );
    } else if (this.slaveManagers.hasManager()) {
      this.slaveManagers.requestLeaveGame();
    }
  }

  /**
   * アクションを送信
   */
  sendAction(action: TurnActionDTO): void {
    const adapter = this.requireAdapter();
    if (adapter.isMaster() && this.analysisScope.masterManagers.hasManager()) {
      this.analysisScope.masterManagers.processCurrentAction(
        adapter.getLocalPlayerId(),
        action,
      );
    } else if (this.slaveManagers.hasManager()) {
      this.slaveManagers.sendAction(action);
    }
  }

  /**
   * 現在の同期状態を取得
   */
  getSyncState(): SyncGameState | null {
    return this.copyAcceptedSyncState();
  }

  private copyAcceptedSyncState(): SyncGameState | null {
    const masterState = this.analysisScope.masterManagers.getSyncState();
    return masterState ?? this.slaveManagers.getSyncState();
  }

  /** Whether the same local prompt still has a committed clock, even without a valid sample. */
  hasLocalActionClock(version: UdonInt, startMs: number): boolean {
    return (
      this.isActive &&
      (this.requireAdapter().isMaster()
        ? this.analysisScope.masterManagers.hasLocalActionClock(
            version,
            startMs,
          )
        : this.slaveManagers.hasLocalActionClock(version, startMs))
    );
  }

  /** Returns -1 when the current authority cannot attest to this local deadline. */
  getLocalActionRemainingMs(version: UdonInt, startMs: number): number {
    if (!this.isActive) return -1;
    if (!this.requireAdapter().isMaster())
      return this.slaveManagers.getLocalActionRemainingMs(version, startMs);
    return this.analysisScope.masterManagers.getLocalActionRemainingMs(
      version,
      startMs,
    );
  }

  /** On-demand local-only UI; does not send input or publish a state change. */
  getLocalWaitAdvice(english: boolean): string {
    const state = this.getSyncState();
    if (state === null || state.phase !== "playing") return "";
    const seat = this.findMySlot(state);
    if (seat === null) return "";
    return this.analysisScope.waitAdvice.describe(
      state,
      seat,
      this.analysisScope.turnContextHelper,
      english,
    );
  }

  /** Winner-only breakdown of a committed ordinary win; no live hand disclosure. */
  getCompletedWinDetailText(english: boolean): string {
    const state = this.getSyncState();
    if (state === null || state.phase !== "ended") return "";
    const detail = this.analysisScope.roundResult.describeCompletedWin(state);
    return detail === null ? "" : winDetailText(detail, english);
  }

  /**
   * 自分のスロットインデックスを取得
   */
  getMySlotIndex(): UdonInt | null {
    if (
      !this.analysisScope.masterManagers.hasManager() &&
      !this.slaveManagers.hasManager()
    )
      return null;
    const playerId = this.requireAdapter().getLocalPlayerId();
    if (this.analysisScope.masterManagers.hasManager())
      return this.analysisScope.masterManagers.findSeatIndex(playerId);
    return this.slaveManagers.findSeatIndex(playerId);
  }

  private findMySlot(state: SyncGameState): UdonInt | null {
    return StateSerializer.findSeatIndex(
      state,
      this.requireAdapter().getLocalPlayerId(),
    );
  }

  /** 自分のターンかどうか */
  isMyTurn(): boolean {
    if (
      !this.analysisScope.masterManagers.hasManager() &&
      !this.slaveManagers.hasManager()
    )
      return false;
    const playerId = this.requireAdapter().getLocalPlayerId();
    if (this.analysisScope.masterManagers.hasManager())
      return this.analysisScope.masterManagers.isTurnFor(playerId);
    return this.slaveManagers.isTurnFor(playerId);
  }

  /**
   * 自分が観戦者かどうか
   */
  isObserver(): boolean {
    return this.getMySlotIndex() === null;
  }

  /**
   * 状態変更を処理
   */
  handleStateChanged(state: SyncGameState): void {
    this.analysisScope.waitAdvice.observeAcceptedState(state);
    // Preserve the result panel update before the listener adds its details.
    this.renderRoundResult(state);

    // Apply the local seat, phase and HUD visibility before drawing the tiles.
    // The bootstrap invalidates tile caches on those context changes.
    const listener = this.onStateChangedListener;
    if (listener !== null)
      listener.onNetworkGameStateChanged(
        StateSerializer.handOverSyncGameState(state),
      );
    this.renderState(state);

    // A call window is independent of the discarder/current turn.
    const input = this.callbackInputProvider;
    if (!input) return;
    this.pendingCallSeq = null;
    const pending = state.pending;
    if (state.phase === "playing" && pending !== null) {
      this.pendingInputVersion = null;
      this.pendingRequestId = null;
      input.cancelPendingRequest();
      const seat = this.getMySlotIndex();
      if (seat !== null && pending.waitingFor.includes(seat)) {
        this.pendingCallSeq = UdonTypeConverters.toUdonInt(
          state.lastActionSeq + 1n,
        );
        input.requestCallAction(this.callRules.context(state, seat, pending));
      }
      return;
    }
    if (state.phase === "playing" && this.isMyTurn()) {
      this.requestTurnActionForCurrentState();
    } else {
      this.pendingInputVersion = null;
      this.pendingRequestId = null;
      input.cancelPendingRequest();
    }
  }

  /**
   * 席名だけが更新されたとき、名前の表示だけを描き直す
   *
   * handleStateChanged と違い、手番の入力要求はやり直さず、選択中の牌の
   * 表示も壊さない。
   */
  handleSeatNamesChanged(state: SyncGameState): void {
    const accepted = this.copyAcceptedSyncState();
    this.analysisScope.masterManagers.applySeatNames(state);
    this.slaveManagers.applySeatNames(state);
    this.transferManagers.applySeatNames(state);
    // The bridge may have received the new owner's snapshot before we adopt
    // it. The roster can decorate that cached state for later, but cannot
    // publish its gameplay fields through the presentation path.
    if (accepted === null) return;
    const renamed = StateSerializer.withSeatNames(accepted, state);
    if (renamed === accepted) return;
    const gameStateDTO = this.getGameStateDTO();
    if (gameStateDTO) {
      this.requireRenderer().renderSeatNames(this.toSeatNames(gameStateDTO));
    }
    if (renamed.phase === "ended") {
      // 結果の行に焼き込まれた名前も引き直す。結果の識別番号は同じなので、
      // 一度だけ表示する扱いや確認の状態は変わらない
      this.requireRenderer().renderRoundResult(
        copyRoundResult(
          this.analysisScope.roundResult.calculate(renamed).display,
        ),
      );
    }
    const listener = this.onStateChangedListener;
    if (listener !== null)
      listener.onNetworkSeatNamesChanged(
        StateSerializer.handOverSyncGameState(renamed),
      );
  }

  /** Relabel only the canonical status that is still visible. */
  setRoundStatusLanguage(english: boolean): void {
    if (this.englishRoundStatus === english) return;
    this.englishRoundStatus = english;
    const message = english ? this.shownPhaseStatusEn : this.shownPhaseStatusJa;
    if (message !== "") this.requireRenderer().renderMessage(message);
  }

  private renderStatusMessage(renderer: IUIRenderer, message: string): void {
    this.shownPhaseStatusJa = "";
    this.shownPhaseStatusEn = "";
    renderer.renderMessage(message);
  }

  /**
   * 状態をレンダリング
   */
  private renderState(state: SyncGameState): void {
    const renderer = this.requireRenderer();
    const round = Number(state.round);
    const seat = Number(state.current) + 1;
    const awaitingResponse = state.pending !== null;
    this.shownPhaseStatusJa = roundStatusLabel(
      state.phase,
      state.wind,
      round,
      seat,
      awaitingResponse,
      false,
    );
    this.shownPhaseStatusEn = roundStatusLabel(
      state.phase,
      state.wind,
      round,
      seat,
      awaitingResponse,
      true,
    );
    renderer.renderMessage(
      this.englishRoundStatus
        ? this.shownPhaseStatusEn
        : this.shownPhaseStatusJa,
    );

    const gameStateDTO = this.getGameStateDTO();
    if (gameStateDTO) {
      presentGameState(renderer, gameStateDTO);
    }
  }

  /**
   * 局が終わった状態を受け取ったら、その結果を一度だけ表示する
   *
   * 結果の識別には局を終わらせたアクションの番号を使う。番号は対局を通して
   * 増え続け、結果の表示中に席の出入りで状態が更新されても変わらない。
   */
  private renderRoundResult(state: SyncGameState): void {
    if (state.phase !== "ended") {
      this.shownResultId = null;
      return;
    }
    if (this.shownResultId === state.lastActionSeq) return;

    this.shownResultId = state.lastActionSeq;
    this.requireRenderer().renderRoundResult(
      copyRoundResult(this.analysisScope.roundResult.calculate(state).display),
    );
  }

  /**
   * マスターは、確認が必要な席がすべて結果を確認したら次の局へ進める
   *
   * 確認は別の behaviour が同期変数で集めるので、届いたことを知るには
   * 問い合わせるしかない（関数値のコールバックは TypeUdon で表現できない）。
   */
  override Update(): void {
    if (!this.isActive) return;
    this.analysisScope.masterManagers.checkCallTimeout();
    this.analysisScope.masterManagers.checkTurnTimeout();
    const confirmation = this.resultConfirmation;
    if (confirmation === null) return;

    const resultId = this.analysisScope.masterManagers.getEndedResultId();
    if (resultId === null || this.shownResultId !== resultId) {
      this.awaitedResultId = null;
      return;
    }
    const now = this.requireAdapter().localMonotonicMs();
    // An unusable clock sample neither starts nor ends the wait.
    if (this.awaitedResultId !== resultId && Number.isFinite(now)) {
      this.awaitedResultId = resultId;
      this.resultWaitStartMs = now;
    }
    const expired =
      this.awaitedResultId === resultId &&
      now - this.resultWaitStartMs >= this.resultDeadlineMs;
    if (!expired && !confirmation.isRoundResultConfirmed()) return;

    this.analysisScope.masterManagers.advanceRound(this.takeScenarioSeed());
  }

  private toSeatNames(gameState: GameStateDTO): SeatNamesData {
    const seats: SeatNameData[] = [];
    for (const player of gameState.players) {
      seats.push({
        index: player.index,
        name: player.name,
        score: player.score,
        wind: player.wind,
        isDealer: player.index === gameState.dealerIndex,
      });
    }
    return { seats };
  }

  private getGameStateDTO(): GameStateDTO | null {
    const masterDTO = this.analysisScope.masterManagers.getGameStateDTO();
    if (masterDTO) return masterDTO;
    return this.slaveManagers.getGameStateDTO();
  }

  /**
   * 自分のターンを処理
   */
  /**
   * ネットワークイベントを処理（マスターのみ）
   */
  handleNetworkEvent(event: NetworkEvent, senderId: string): void {
    this.analysisScope.masterManagers.handleNetworkEvent(event, senderId);
    this.transferManagers.handleEventFromSlave(event, senderId);
  }

  /**
   * プレイヤー接続を処理
   */
  handlePlayerJoined(playerId: string): void {
    this.renderStatusMessage(
      this.requireRenderer(),
      rosterNoticeLabel(playerId, true, this.englishRoundStatus),
    );
  }

  /**
   * プレイヤー切断を処理
   */
  handlePlayerLeft(playerId: string): void {
    this.renderStatusMessage(
      this.requireRenderer(),
      rosterNoticeLabel(playerId, false, this.englishRoundStatus),
    );

    this.analysisScope.masterManagers.handlePlayerDisconnect(playerId);
    this.transferManagers.handlePlayerLeft(playerId);
  }

  /**
   * マスター変更を処理（TransferManagerからのコールバック用）
   */
  handleMasterChangedFromTransfer(
    isMaster: boolean,
    newMasterId: string,
  ): void {
    const renderer = this.requireRenderer();
    if (isMaster) {
      // 自分が新マスターになった
      this.renderStatusMessage(renderer, "あなたがマスターになりました");
      this.transitionToMaster();
    } else {
      // 他のプレイヤーが新マスターになった
      this.renderStatusMessage(renderer, `新しいマスター: ${newMasterId}`);
      this.transitionToSlave();
    }
  }

  /**
   * マスターに昇格
   */
  private transitionToMaster(): void {
    const adapter = this.requireAdapter();
    const renderer = this.requireRenderer();
    // 移行マネージャーが master フラグを更新済みの状態を優先して引き継ぐ
    const heldState =
      this.transferManagers.getSyncState() ?? this.getSyncState();
    // The previous owner left before it ever published: the field is empty, so this client
    // opens a fresh lobby (as a first owner would) instead of waiting for a state nobody holds.
    // Read the options once. Not `this.startOptions` in place: tsc keeps that narrowing across the
    // hasSyncState() call, but typeudon does not, since the call could reassign the field.
    const startOptions = this.startOptions;
    const currentState =
      heldState ??
      (startOptions && !adapter.hasSyncState()
        ? this.createInitialState(startOptions)
        : null);
    if (!currentState) return;

    const observedMs = this.slaveManagers.observedRemainingMs(currentState);
    this.slaveManagers.dispose();

    // MasterStateManager を初期化
    this.analysisScope.masterManagers.initialize(
      adapter,
      currentState,
      this.createStateChangedListener(),
      this.manualSeating,
      this.allowTableModeSwitch,
    );

    // マスターハンドラを登録（未登録の場合のみ）
    this.registerMasterHandlers();

    // 移行マネージャーも昇格時に独自のマスターマネージャーを作る。二重に
    // 状態を発行して着席が巻き戻らないよう、権威をこちらへ一本化する
    this.transferManagers.releaseMasterManager();

    // Restore the roster and deadline before replaying outstanding input.
    this.analysisScope.masterManagers.resumeAfterPromotion(
      adapter.getConnectedPlayerIds(),
      observedMs,
    );
    adapter.replayPendingEvents();

    // resumeAfterPromotion has already published the (bumped) state
    if (heldState === null) {
      this.renderStatusMessage(renderer, "プレイヤーを待っています");
    }

    // 役割に依存するロビー UI（Start ボタン等）を次の状態更新を待たず更新する
    this.onStateChangedListener?.onNetworkGameStateChanged(
      StateSerializer.handOverSyncGameState(
        this.analysisScope.masterManagers.getSyncState() ?? currentState,
      ),
    );
  }

  /**
   * マネージャーへ渡す状態変更の通知先。アダプタへ登録する syncStateListener が
   * 同じ型の唯一のフィールドである必要があるため、フィールドには持たず都度作る
   */
  private createStateChangedListener(): ManagerStateChangedListener {
    return new NetworkGameStateChangedListener(this);
  }

  private createMasterTransferListener(): MasterTransferListener {
    return new NetworkGameMasterTransferListener(this);
  }

  /**
   * アダプタから届いた同期状態を、現在のスレーブと移行マネージャーへ渡す
   */
  handleAdapterSyncStateChanged(state: SyncGameState): void {
    this.slaveManagers.handleSyncStateChanged(state);
    this.transferManagers.handleSyncStateChanged(state);
  }

  /**
   * アダプタから届いたマスター変更を、現在の移行マネージャーへ渡す
   */
  handleAdapterMasterChanged(newMasterId: string): void {
    // Retire only an offer from the previous owner. A new owner's state can
    // already have been accepted before this notice, or the notice can repeat.
    if (
      this.pendingRequestId !== null &&
      this.pendingInputOwnerId !== "" &&
      newMasterId !== "" &&
      this.pendingInputOwnerId !== newMasterId
    ) {
      this.pendingRequestId = null;
      this.pendingInputVersion = null;
      this.pendingInputOwnerId = "";
      this.callbackInputProvider?.cancelPendingRequest();
    }
    this.transferManagers.handleMasterChanged(newMasterId);
  }

  /**
   * アダプタから届いた遅延イベントを、現在のマスターマネージャーへ渡す
   */
  handleDelayedEvent(name: DelayedEventName): void {
    this.analysisScope.masterManagers.handleDelayedEvent(name);
    this.transferManagers.handleDelayedEvent(name);
  }

  /**
   * マスター用イベントハンドラを登録（一度だけ）
   */
  private registerMasterHandlers(): void {
    const adapter = this.requireAdapter();
    if (this.masterHandlersRegistered) {
      return;
    }

    adapter.onEventFromSlave(this.eventListener);

    adapter.onPlayerJoined(this.playerJoinedListener);

    adapter.onPlayerLeft(this.playerLeftListener);

    this.masterHandlersRegistered = true;
  }

  /**
   * スレーブに降格
   */
  private transitionToSlave(): void {
    const adapter = this.requireAdapter();
    const currentState = this.getSyncState();
    // MasterManager をクリーンアップ
    this.analysisScope.masterManagers.dispose();

    // 新マスターを受け入れる。先に行う: 降格した旧権威では、移行マネージャーがここで
    // スレーブを作り直して再読込し、その通知がスレーブの「次の状態を受け入れる」印を消費する
    const newMasterId = adapter.getMasterPlayerId();
    if (newMasterId !== "") {
      this.transferManagers.acceptNewMaster(newMasterId);
    }

    // 新しい権威は 1 つ遅れた状態から公開しうるので、スレーブは作り直さず、次に
    // 届く状態をバージョンに関わらず受け入れる。降格した旧権威は、自分の最後の
    // 状態から続ける。権威の交代より先に届いて弾かれた状態があれば取り込む
    // A slave's transfer manager holds the last state the bridge accepted, which may be a state
    // of the new authority that arrived before this ownership event and that the slave manager
    // dropped as older. A demoted authority has no such state and continues from its own.
    if (this.slaveManagers.hasManager()) {
      const received = this.transferManagers.getLatestReceivedState();
      this.slaveManagers.followNewAuthority(received ?? currentState);
      // The follower's manager notifies presentation if it adopts a state.
      // Replaying the old state here would undo that notification.
      return;
    }

    this.slaveManagers.initialize(
      adapter,
      this.createStateChangedListener(),
      this.allowTableModeSwitch,
    );
    this.slaveManagers.requestSync();
    if (currentState !== null)
      this.slaveManagers.handleSyncStateChanged(currentState);
    this.slaveManagers.followNewAuthority(null);

    // Refresh the former authority's role-dependent UI without replaying a
    // snapshot older than what its new follower manager has accepted.
    if (currentState !== null) {
      const accepted = this.slaveManagers.getSyncState();
      if (accepted !== null)
        this.onStateChangedListener?.onNetworkGameStateChanged(
          StateSerializer.handOverSyncGameState(accepted),
        );
    }
  }

  /**
   * ゲームを終了
   */
  endGame(): void {
    this.isActive = false;
    this.analysisScope.clearShapeCaches();

    this.analysisScope.masterManagers.dispose();
    this.slaveManagers.dispose();
    this.transferManagers.dispose();

    this.renderStatusMessage(this.requireRenderer(), "対局終了");
  }

  /**
   * アクティブかどうか
   */
  getIsActive(): boolean {
    return this.isActive;
  }
}
