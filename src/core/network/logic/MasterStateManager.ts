/**
 * マスター状態マネージャー
 *
 * ゲーム状態の権威的管理を行う。マスターは以下の責務を持つ:
 * - プレイヤーアクションの検証と適用
 * - CPUプレイヤーのアクション決定
 * - タイムアウト処理
 * - 同期変数の更新と同期リクエスト
 * - 観戦者のプレイヤー参加処理
 */

import type { UdonInt, UdonLong } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { chooseCpuLockedAction } from "../../application/ai/CpuLockedAction";
import type { CpuTurnObservation } from "../../application/ai/CpuTurnObservation";
import { GenbutsuDiscardFilter } from "../../application/ai/GenbutsuDiscardFilter";
import type { HandScoringService } from "../../application/ai/HandScoringService";
import { DiscardSource } from "../../application/dtos/DiscardSource";
import { DiscardStateDTO } from "../../application/dtos/DiscardStateDTO";
import type { GameStateDTO } from "../../application/dtos/GameStateDTO";
import { PlayerStateDTO } from "../../application/dtos/PlayerStateDTO";
import type { TurnActionDTO } from "../../application/dtos/TurnActionDTO";
import { NetworkCallRules } from "../../application/orchestrators/NetworkCallRules";
import { NetworkRoundResult } from "../../application/orchestrators/NetworkRoundResult";
import {
  type NetworkKanOption,
  NetworkTurnRules,
} from "../../application/orchestrators/NetworkTurnRules";
import { DiscardResponseArbitration } from "../../domain/services/DiscardResponseArbitration";
import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { RankedKanRules } from "../../domain/services/RankedKanRules";
import {
  canTakeWallReplacement,
  takeWallReplacement,
} from "../../domain/services/WallReplacement";
import type { WallService } from "../../domain/services/WallService";
import type { GameLength } from "../../domain/value-objects/GameLength";
import { Hand } from "../../domain/value-objects/Hand";
import { Meld } from "../../domain/value-objects/Meld";
import { Tile } from "../../domain/value-objects/Tile";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import type {
  DelayedEventName,
  ManagerStateChangedListener,
} from "../types/NetworkAdapterListeners";
import type { NetworkEvent } from "../types/NetworkEvent";
import { PlayerCount } from "../types/PlayerCount";
import type { PlayerIndex } from "../types/PlayerIndex";
import type {
  SyncAction,
  SyncCpuStyle,
  SyncGameState,
  SyncMeld,
  SyncPending,
  SyncPlayerSlot,
} from "../types/SyncState";
import { SyncRules } from "../types/SyncState";
import { presentMelds } from "../utils/presentMelds";
import {
  StateSerializer,
  type StateSerializerPort,
} from "../utils/StateSerializer";
import { ActionDeadline } from "./ActionDeadline";
import {
  type ActiveDiscardResponse,
  DiscardResponseWindow,
} from "./DiscardResponseWindow";
import {
  facesRiichi,
  publicRiichiDiscards,
  visibleOutsideSeat,
} from "./PublicDefenseView";
import { RematchAssignment } from "./RematchAssignment";
import { RematchProposal } from "./RematchProposal";
import { RonResponseCollection } from "./RonResponseCollection";

/**
 * アクション検証結果
 */
export type ValidationResult = {
  valid: boolean;
  error?:
    | "NOT_YOUR_TURN"
    | "STALE_ACTION"
    | "INVALID_ACTION"
    | "INVALID_PHASE"
    | "NO_AVAILABLE_SLOT";
};

/**
 * MasterStateManager 設定
 */
export type MasterStateManagerConfig = {
  /** タイムアウト同期失敗時の再試行間隔（ms）。デフォルト: 1000 */
  timeoutCheckInterval?: UdonInt;
  manualSeating?: boolean;
  allowTableModeSwitch?: boolean;
};

export type MasterStateManagerDependencies = {
  stateSerializer: StateSerializerPort;
  handScoringService: HandScoringService;
  wallService: WallService;
  roundResult: NetworkRoundResult;
};

/**
 * マスター状態マネージャー
 */
export class MasterStateManager {
  private syncState: SyncGameState;
  private readonly adapter: INetworkAdapter;
  /** 予約済みで未発火の遅延イベント。dispose 後と二重発火の取りこぼし防止に使う */
  private pendingProcessNextTurn: boolean = false;
  /** Set when the adapter refused to publish a state; see updateAndSync. */
  private publishFailed: boolean = false;
  // A newly adopted snapshot can still contain the previous owner's wall clock.
  // A locally started window can also lack a valid initial elapsed sample.
  private localActionClock = false;
  private localActionStartMs = -1;
  private latestLocalActionMs = -1;
  private committedActionPhase: SyncGameState["phase"];
  private committedActionSeq: UdonInt;
  private committedActionWallStart: UdonLong;
  private pendingStartPlayingPhase: boolean = false;
  private rematch: RematchProposal | null = null;
  private lastProposalId: UdonInt = UdonTypeConverters.toUdonInt(0);
  // True only while handleRematchPropose publishes the revision that carries the proposal id.
  private publishingRematch: boolean = false;
  private readonly timeoutCheckInterval: UdonInt;
  // -1 is unobserved; 0 is latched expiry for this action window.
  private leastActionRemainingMs = -1;
  private lastTimeoutAttemptElapsedMs = -1;
  private lastTimeoutAttemptWallMs = 0;
  private usedRollbackRetry = false;
  private readonly manualSeating: boolean;
  private readonly allowTableModeSwitch: boolean;
  private readonly roundResult: NetworkRoundResult;
  private stateSerializer: StateSerializerPort | null = null;
  private handScoringService: HandScoringService | null = null;
  private wallService: WallService | null = null;
  private readonly callRules = new NetworkCallRules();
  private readonly turnRules: NetworkTurnRules;
  private readonly tenpaiService: HandAnalyzerDecompositionService;

  /** 状態変更時のコールバック */
  private onStateChangeListener: ManagerStateChangedListener | null = null;

  private requireStateSerializer(): StateSerializerPort {
    if (!this.stateSerializer) {
      throw new Error("StateSerializerService is not initialized");
    }
    return this.stateSerializer;
  }

  private requireHandScoringService(): HandScoringService {
    if (!this.handScoringService) {
      throw new Error("HandScoringService is not initialized");
    }
    return this.handScoringService;
  }

  private requireWallService(): WallService {
    if (!this.wallService) {
      throw new Error("WallService is not initialized");
    }
    return this.wallService;
  }

  constructor(
    adapter: INetworkAdapter,
    initialState: SyncGameState,
    config?: MasterStateManagerConfig,
    deps?: Partial<MasterStateManagerDependencies>,
    shapeService?: HandAnalyzerDecompositionService,
  ) {
    this.adapter = adapter;
    let shapes: HandAnalyzerDecompositionService;
    if (shapeService === undefined) {
      shapes = new HandAnalyzerDecompositionService();
    } else {
      shapes = shapeService;
    }
    this.tenpaiService = shapes;
    this.turnRules = new NetworkTurnRules(shapes);
    // Nested ifs instead of `?.`/`??`: the VRChat port cannot evaluate
    // conditional or logical expressions while an object is being built.
    let serializer: StateSerializerPort | null = null;
    let handScoringService: HandScoringService | null = null;
    let wallService: WallService | null = null;
    if (deps !== undefined) {
      if (deps.stateSerializer !== undefined) {
        serializer = deps.stateSerializer;
      }
      if (deps.handScoringService !== undefined) {
        handScoringService = deps.handScoringService;
      }
      if (deps.wallService !== undefined) {
        wallService = deps.wallService;
      }
    }
    this.stateSerializer = serializer;
    this.handScoringService = handScoringService;
    this.wallService = wallService;
    if (deps !== undefined) {
      if (deps.roundResult !== undefined) {
        this.roundResult = deps.roundResult;
      } else {
        this.roundResult = new NetworkRoundResult(shapes);
      }
    } else {
      this.roundResult = new NetworkRoundResult(shapes);
    }
    let timeoutCheckInterval = UdonTypeConverters.toUdonInt(1000);
    if (config !== undefined) {
      if (
        config.timeoutCheckInterval !== undefined &&
        config.timeoutCheckInterval > 0n
      ) {
        timeoutCheckInterval = config.timeoutCheckInterval;
      }
    }
    this.timeoutCheckInterval = timeoutCheckInterval;
    this.manualSeating = config?.manualSeating ?? false;
    this.allowTableModeSwitch = config?.allowTableModeSwitch ?? false;
    // A method of this object cannot be called before every field is set, so
    // the serializer is checked here instead of through requireStateSerializer.
    if (serializer === null) {
      throw new Error("StateSerializerService is not initialized");
    }
    if (!SyncRules.isValid(initialState)) {
      throw new Error("Invalid match rules");
    }
    this.syncState = serializer.cloneSyncGameState(initialState);
    // An inherited window is initially readable using the old fallback; it is
    // not evidence of a local elapsed-time origin.
    this.committedActionPhase = this.syncState.phase;
    this.committedActionSeq = this.syncState.lastActionSeq;
    this.committedActionWallStart = this.syncState.turnStartTime;
  }

  /**
   * アダプタから届いた遅延イベントを処理（予約していないイベントは無視）
   * 登録は呼び出し側が一度だけ行う。マネージャーを作り直しても、
   * 登録できるリスナーがアダプタに増え続けないようにするため。
   */
  handleDelayedEvent(name: DelayedEventName): void {
    if (name === "ProcessNextTurn") {
      if (!this.pendingProcessNextTurn) {
        return;
      }
      this.pendingProcessNextTurn = false;
      this.processNextTurn();
    } else {
      if (!this.pendingStartPlayingPhase) {
        return;
      }
      this.pendingStartPlayingPhase = false;
      this.startPlayingPhase();
    }
  }

  getAcceptedVersion(): UdonInt {
    return this.syncState.version;
  }

  /**
   * 現在の同期状態を取得
   */
  getSyncState(): SyncGameState {
    return this.requireStateSerializer().cloneSyncGameState(this.syncState);
  }

  hasLocalActionClock(version: UdonInt, startMs: number): boolean {
    return (
      (this.syncState.clock !== null ||
        (this.localActionClock && this.localActionStartMs >= 0)) &&
      this.syncState.phase === "playing" &&
      this.isCommittedActionWindow() &&
      !this.publishFailed &&
      this.syncState.version === version &&
      Number(this.syncState.turnStartTime) === startMs
    );
  }

  /** The presenter must use the same latched deadline as authority input. */
  getLocalActionRemainingMs(version: UdonInt, startMs: number): number {
    if (!this.hasLocalActionClock(version, startMs)) return -1;
    return this.observeActionRemainingMs(
      Date.now(),
      this.adapter.localMonotonicMs(),
    );
  }

  /** Same-version roster decoration must not modify an already published snapshot. */
  applySeatNames(state: SyncGameState): void {
    this.syncState = StateSerializer.withSeatNames(this.syncState, state);
  }

  findSeatIndex(playerId: string): UdonInt | null {
    return StateSerializer.findSeatIndex(this.syncState, playerId);
  }

  isTurnFor(playerId: string): boolean {
    return StateSerializer.isTurnFor(this.syncState, playerId);
  }

  processCurrentAction(playerId: string, action: TurnActionDTO): boolean {
    return this.processPlayerAction(
      playerId,
      action,
      UdonTypeConverters.toUdonInt(this.syncState.lastActionSeq + 1n),
    );
  }

  getEndedResultId(): UdonInt | null {
    return this.syncState.phase === "ended"
      ? this.syncState.lastActionSeq
      : null;
  }

  /**
   * 現在の同期状態を GameStateDTO に変換
   */
  toGameStateDTO(): GameStateDTO {
    return this.createGameStateDTO(this.syncState);
  }

  /**
   * 状態変更時のコールバックを設定
   */
  onStateChange(listener: ManagerStateChangedListener): void {
    this.onStateChangeListener = listener;
  }

  /**
   * 状態を更新し、同期する
   */
  private updateAndSync(state: SyncGameState): boolean {
    if (!SyncRules.sameMatch(state, this.syncState)) {
      throw new Error("Match rules cannot change during a state transition");
    }
    return this.publishTransition(state);
  }

  protected publishSyncState(state: SyncGameState): boolean {
    // Before the copy, so that this manager holds the names it publishes.
    for (let i = 0; i < state.slots.length; i++) {
      const slot = this.slotAt(state, i);
      slot.name = this.adapter.seatName(
        UdonTypeConverters.toUdonInt(i),
        slot.pid,
        slot.name,
      );
    }
    return this.adapter.setSyncState(
      StateSerializer.handOverSyncGameState(state),
    );
  }

  private publishTransition(state: SyncGameState): boolean {
    // A proposal id is valid for the revision that carries it and no other.
    if (!this.publishingRematch) {
      state.rematchProposalId = UdonTypeConverters.toUdonInt(0);
      state.rematchConfirmed = UdonTypeConverters.toUdonInt(0);
    }
    state.version = UdonTypeConverters.toUdonInt(state.version + 1n);
    state.lastSyncTime = Date.now();
    const previous = this.syncState;
    const playing = state.phase === "playing";
    const newSequence = state.lastActionSeq !== this.committedActionSeq;
    if (
      state.clock !== null &&
      playing &&
      (this.committedActionPhase !== "playing" || newSequence)
    ) {
      const stamp = ActionDeadline.serverStamp(this.adapter.serverTimeMs());
      if (stamp < 0) return false;
      state.turnStartTime = UdonTypeConverters.numberToUdonLong(stamp);
      // Only an accepted human turn spends reserve. The validation sample
      // excludes computation and transport, and a rejected draft spends nothing.
      if (
        previous.phase === "playing" &&
        previous.pending === null &&
        previous.timeout > 0n &&
        this.leastActionRemainingMs >= 0 &&
        this.slotAt(previous, Number(previous.current)).pid !== null
      ) {
        const seat = Number(previous.current);
        state.clock.reserveMs = ActionDeadline.settleTurn(
          state.clock.reserveMs,
          seat,
          this.leastActionRemainingMs,
        );
      }
    }
    const newWallStart = state.turnStartTime !== this.committedActionWallStart;
    const startsLocalWindow =
      playing &&
      (this.committedActionPhase !== "playing" ||
        newWallStart ||
        (this.localActionClock && newSequence));
    // Sample before publication, but never commit a clock for an unpublished
    // transition. Equally timestamped successive windows still get a new origin.
    const elapsedStart = startsLocalWindow
      ? this.adapter.localMonotonicMs()
      : -1;
    this.syncState = state;
    if (!this.publishSyncState(state)) {
      // A state that cannot be published (for example it does not fit the wire format) must not
      // become the authority's own state: nobody else would ever see it. Keep the previous state
      // and stop scheduling turns, which would only repeat the failing step every frame.
      this.syncState = previous;
      // Only while this client is still the authority: losing the role also makes the adapter
      // refuse, and that must not stop turns for good.
      this.publishFailed = this.adapter.isMaster();
      return false;
    }
    this.publishFailed = false;
    // A synchronous listener may already have published a newer snapshot.
    // Do not let the older completion replace the newer committed clock.
    if (this.syncState.version === state.version) {
      this.committedActionPhase = state.phase;
      this.committedActionSeq = state.lastActionSeq;
      this.committedActionWallStart = state.turnStartTime;
      this.lastTimeoutAttemptElapsedMs = -1;
      this.usedRollbackRetry = false;
      // Roster publications change the version, not the action window.
      // Two successive windows can start in the same millisecond.
      if (!playing || newSequence || newWallStart || startsLocalWindow)
        this.leastActionRemainingMs = -1;
      this.localActionClock =
        playing && (this.localActionClock || startsLocalWindow);
      if (startsLocalWindow) {
        this.localActionStartMs =
          Number.isFinite(elapsedStart) && elapsedStart >= 0
            ? elapsedStart
            : -1;
        this.latestLocalActionMs = this.localActionStartMs;
      }
      // The newer publication also owns presentation. Do not let the
      // superseded completion retire its current local action window.
      const listener = this.onStateChangeListener;
      if (listener !== null)
        listener.onSyncStateChanged(
          this.requireStateSerializer().cloneSyncGameState(state),
        );
    }
    return true;
  }

  /**
   * プレイヤーアクションを処理
   *
   * @param playerId 送信元プレイヤーID
   * @param action ターンアクション
   * @param seq アクションシーケンス番号
   * @returns 処理成功の場合 true
   */
  processPlayerAction(
    playerId: string,
    action: TurnActionDTO,
    seq: UdonInt,
  ): boolean {
    const validation = this.validatePlayerAction(playerId, action, seq);
    if (!validation.valid) {
      return false;
    }

    // アクションを適用
    const newState = this.applyAction(this.syncState, action, seq);
    if (!this.updateAndSync(newState)) return false;

    // ゲーム進行中なら次のターンを処理
    if (newState.phase === "playing" && newState.pending === null) {
      this.scheduleNextTurn();
    }

    return true;
  }

  /**
   * 席を取り出す。添字読み出しは要素の存在を typeudon に証明できないので、ここで確かめる。
   */
  private slotAt(state: SyncGameState, index: number): SyncPlayerSlot {
    const slot: SyncPlayerSlot | undefined = state.slots[index];
    if (slot === undefined) {
      throw new Error(`Seat ${index} is missing`);
    }
    return slot;
  }

  /**
   * プレイヤーアクションを検証
   */
  private validatePlayerAction(
    playerId: string,
    action: TurnActionDTO,
    seq: UdonInt,
  ): ValidationResult {
    // 1. フェーズチェック
    if (this.syncState.phase !== "playing") {
      return { valid: false, error: "INVALID_PHASE" };
    }

    if (this.syncState.pending !== null)
      return { valid: false, error: "INVALID_PHASE" };

    // 2. 現在のプレイヤーからのアクションか確認
    const currentSlot = this.slotAt(
      this.syncState,
      Number(this.syncState.current),
    );
    if (currentSlot.pid !== playerId) {
      return { valid: false, error: "NOT_YOUR_TURN" };
    }

    // 3. シーケンス番号の確認
    // The input event may run before the frame's timeout poll. Only the poll
    // applies the fallback, so a delayed input cannot resolve the turn twice.
    // Only the next number is accepted: the accepted number becomes the table's,
    // so a number further ahead could leave no later one for anyone to send.
    if (
      seq !== this.syncState.lastActionSeq + 1n ||
      this.actionWindowUnavailable()
    ) {
      return { valid: false, error: "STALE_ACTION" };
    }

    // 4. アクションの妥当性確認
    if (!this.isValidGameAction(action)) {
      return { valid: false, error: "INVALID_ACTION" };
    }

    if (
      action.discardDrawn !== undefined &&
      ((action.type !== "discard" && action.type !== "riichi") ||
        action.targetTile === undefined)
    )
      return { valid: false, error: "INVALID_ACTION" };

    if (action.type === "discard" || action.type === "riichi") {
      const code = action.targetTile;
      if (code !== undefined) {
        if (code < 0n || code > 36n)
          return { valid: false, error: "INVALID_ACTION" };
        const text = Tile.fromCode(code).toString();
        if (
          this.resolveSlotDiscardSource(
            currentSlot,
            text,
            action.discardDrawn,
          ) < 0
        )
          return { valid: false, error: "INVALID_ACTION" };
        if (
          this.turnRules
            .forbiddenDiscards(this.syncState, this.syncState.current)
            .includes(code)
        )
          return { valid: false, error: "INVALID_ACTION" };
      }
    }

    if (
      action.type === "kan" &&
      this.turnRules.match(this.syncState, this.syncState.current, action) ===
        null
    )
      return { valid: false, error: "INVALID_ACTION" };
    if (
      action.type === "kita" &&
      ((action.targetTile !== undefined &&
        action.targetTile !== Tile.parse("4z").code) ||
        !this.turnRules.canKita(this.syncState, this.syncState.current))
    )
      return { valid: false, error: "INVALID_ACTION" };
    if (
      action.type === "abort" &&
      !this.turnRules.canDeclareKyuushu(this.syncState, this.syncState.current)
    )
      return { valid: false, error: "INVALID_ACTION" };
    if (action.type === "draw")
      return { valid: false, error: "INVALID_ACTION" };
    if (
      action.type === "riichi" &&
      action.targetTile === undefined &&
      currentSlot.riichi &&
      currentSlot.drawnTile === null
    )
      return { valid: false, error: "INVALID_ACTION" };

    // 5. 和了は成立しているときだけ受理する。受理すると局が終わり、結果の
    //    点数計算は和了形を前提にする
    if (
      action.type === "tsumo" &&
      !this.roundResult.canTsumo(this.syncState, this.syncState.current)
    ) {
      return { valid: false, error: "INVALID_ACTION" };
    }
    // Ron is accepted only by the authoritative discard-response path.
    if (
      action.type === "ron" ||
      action.type === "pon" ||
      action.type === "chi" ||
      (action.type === "kan" && action.targetPlayer !== undefined)
    ) {
      return { valid: false, error: "INVALID_ACTION" };
    }

    return { valid: true };
  }

  /**
   * アクションの妥当性を確認（基本的なバリデーション）
   */
  private isValidGameAction(action: TurnActionDTO): boolean {
    // 基本的なバリデーション
    const validTypes = [
      "draw",
      "discard",
      "pon",
      "chi",
      "kan",
      "riichi",
      "tsumo",
      "ron",
      "abort",
      "kita",
    ];
    if (!validTypes.includes(action.type)) {
      return false;
    }

    // 打牌の場合は牌が指定されているか確認
    if (action.type === "discard" && action.targetTile == null) {
      return false;
    }

    return true;
  }

  /**
   * アクションを適用して新しい状態を返す
   */
  private applyAction(
    state: SyncGameState,
    action: TurnActionDTO,
    seq: UdonInt,
  ): SyncGameState {
    const newState = this.requireStateSerializer().forkForTurnAction(state);
    const currentSlot = this.slotAt(newState, Number(newState.current));

    // Convert UdonInt tile codes to sync format strings at the boundary
    const syncTileStr =
      action.targetTile !== undefined
        ? this.toSyncTileFormat(action.targetTile)
        : undefined;
    const syncMeldTileStrs =
      action.meldTiles !== undefined
        ? this.mapMeldTilesToSync(action.meldTiles)
        : undefined;

    // SyncAction を作成
    const syncAction: SyncAction = {
      playerIndex: newState.current,
      type: this.mapActionType(action.type),
      tile: syncTileStr,
      meldTiles: syncMeldTileStrs,
      seq,
    };

    // "draw" is not part of the packed action enum, so do not sync it.
    newState.lastAction = action.type === "draw" ? null : syncAction;
    newState.lastActionSeq = seq;
    // 嶺上牌かどうかはツモ和了の判定に使うため、ツモのアクションでは残す
    if (action.type !== "tsumo" && action.type !== "kita")
      newState.replacementDraw = false;

    // アクションタイプに応じた処理
    switch (action.type) {
      case "draw": {
        // 壁から牌をツモる（鳴きをパスした後、または明示的なツモアクション用）
        if (newState.liveWallTiles.length > 0) {
          const wall = [...newState.liveWallTiles];
          const drawnTileStr = wall.pop();
          newState.liveWallTiles = wall;
          if (drawnTileStr) {
            this.giveDrawnTile(currentSlot, drawnTileStr);
            newState.wallCount = UdonTypeConverters.toUdonInt(
              newState.liveWallTiles.length,
            );
            newState.drawIdx = UdonTypeConverters.toUdonInt(
              newState.drawIdx + 1n,
            );
          }
        } else {
          // 壁が尽きた場合は流局
          newState.phase = "ended";
        }
        break;
      }

      case "discard":
      case "riichi": {
        const automaticRiichi =
          action.type === "riichi" && syncTileStr === undefined;
        const picked = automaticRiichi
          ? this.pickRiichiDiscard(newState, currentSlot)
          : null;
        let targetTile: string | null = syncTileStr ?? picked;
        // Nothing to declare on: discard instead, under the same kuikae rule
        // as a named discard. `state` still holds the call that forbids tiles.
        if (automaticRiichi && targetTile === null) {
          const fallback = this.chooseTsumogiriDiscard(state, state.current);
          if (fallback.targetTile !== undefined)
            targetTile = this.toSyncTileFormat(fallback.targetTile);
        }

        // 宣言できない立直は、ただの打牌として扱う。そのまま受理すると
        // 立直棒を二重に取る、持ち点が負になる、不聴でも 1000 点を失う
        const stickPoints = SyncRules.resolve(newState).riichiStickPoints;
        const declaresRiichi =
          action.type === "riichi" &&
          (automaticRiichi
            ? picked !== null
            : this.canDeclareRiichi(newState, currentSlot, targetTile));
        if (action.type === "riichi" && !declaresRiichi) {
          syncAction.type = "discard";
        }

        const isFirstDiscard = currentSlot.disc.length === 0;
        if (targetTile) {
          syncAction.tile = targetTile;
          const source = this.resolveSlotDiscardSource(
            currentSlot,
            targetTile,
            action.discardDrawn,
          );
          if (source < 0) throw new Error("Invalid discard source");
          const isTsumogiri = source === 1;
          currentSlot.ippatsu = false;
          if (!isTsumogiri) {
            if (!this.removeFromHand(currentSlot, targetTile))
              throw new Error("Validated held tile is missing");
            if (currentSlot.drawnTile !== null)
              currentSlot.hand = [...currentSlot.hand, currentSlot.drawnTile];
          }
          currentSlot.drawnTile = null;
          currentSlot.disc = [...currentSlot.disc, targetTile];
          const sideways =
            declaresRiichi || this.needsRiichiMarker(newState, currentSlot);
          const flag = (isTsumogiri ? 1 : 0) | (sideways ? 2 : 0);
          currentSlot.discFlags = [
            ...currentSlot.discFlags,
            UdonTypeConverters.toUdonInt(flag),
          ];
        }

        if (declaresRiichi) {
          currentSlot.riichi = true;
          currentSlot.ippatsu = true;
          currentSlot.doubleRiichi = newState.firstTurn && isFirstDiscard;
          currentSlot.riichiTurn = newState.drawIdx;
          currentSlot.score = UdonTypeConverters.toUdonInt(
            currentSlot.score - stickPoints,
          );
          newState.riichiSticks = UdonTypeConverters.toUdonInt(
            newState.riichiSticks + 1n,
          );
        }

        // Keep the discarder and wall unchanged until the response window resolves.
        if (targetTile !== null) {
          this.revealCommittedDora(newState);
          this.beginDiscardResponses(newState, targetTile);
        } else {
          this.advanceAfterDiscard(
            newState,
            this.callRules.isFourKanAbort(newState),
          );
        }
        break;
      }

      case "tsumo":
        newState.phase = "ended";
        break;

      case "kan": {
        const option = this.turnRules.match(newState, newState.current, action);
        if (option === null) throw new Error("Invalid self-kan");
        syncAction.tile = option.tile;
        syncAction.meldTiles = option.tiles;
        // Previous delayed indicators are visible even when this declaration is robbed.
        this.revealCommittedDora(newState);
        newState.pending = {
          type: "chankan",
          tile: option.tile,
          fromPlayer: newState.current,
          waitingFor: [],
          responses: [],
        };
        this.continueDiscardResponses(newState);
        break;
      }

      case "kita":
        // A North declaration opens only a Ron response, not a river discard or a kan.
        // The declaration is already part of the synchronized state.
        syncAction.tile = "4z";
        newState.pending = {
          type: "ron",
          tile: syncAction.tile,
          fromPlayer: newState.current,
          waitingFor: [],
          responses: [],
        };
        this.continueDiscardResponses(newState);
        break;
      case "abort":
        this.finishAbortiveDraw(newState, "kyuushu");
        break;

      default:
        // 未処理のアクション（abort など）
        break;
    }

    return newState;
  }

  private commitKita(state: SyncGameState, north: string): void {
    const slot = this.slotAt(state, Number(state.current));
    this.consumeHeldTile(slot, north);
    slot.kitas = [...slot.kitas, north];
    state.pending = null;
    state.lastAction = {
      type: "kita",
      playerIndex: state.current,
      tile: north,
      seq: state.lastActionSeq,
    };
    this.applyCall(state, true);
    if (!this.drawReplacementTile(state, slot))
      throw new Error("Missing replacement tile");
    state.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
  }

  private commitSelfKan(state: SyncGameState, option: NetworkKanOption): void {
    const slot = this.slotAt(state, Number(state.current));
    if (option.kind === "ankan") {
      for (const tile of option.tiles) this.consumeHeldTile(slot, tile);
      const meld: SyncMeld = {
        type: "KAN",
        tiles: option.tiles,
        concealed: true,
        kanType: "ankan",
      };
      slot.melds = [...slot.melds, meld];
    } else {
      this.consumeHeldTile(slot, option.tile);
      const upgraded: SyncMeld[] = [];
      let i = 0;
      for (const meld of slot.melds) {
        if (i === option.ponIndex)
          upgraded.push({
            type: "KAN",
            tiles: option.tiles,
            concealed: false,
            source: meld.source,
            kanType: "kakan",
          });
        else upgraded.push(meld);
        i++;
      }
      slot.melds = upgraded;
    }
    state.pending = null;
    state.lastAction = {
      type: "kan",
      playerIndex: state.current,
      tile: option.tile,
      meldTiles: option.tiles,
      seq: state.lastActionSeq,
    };
    this.applyCall(state, false);
    if (RankedKanRules.immediateReveal(option.kind))
      this.revealCommittedDora(state);
    this.finishKan(state, slot);
  }

  private consumeHeldTile(
    slot: SyncPlayerSlot,
    tile: string | undefined,
  ): void {
    if (tile === undefined) throw new Error("Missing kan tile");
    if (slot.drawnTile === tile) slot.drawnTile = null;
    else if (!this.removeFromHand(slot, tile))
      throw new Error("Validated tile not in hand");
  }

  private finishKan(state: SyncGameState, slot: SyncPlayerSlot): void {
    this.drawReplacementTile(state, slot);
    state.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
  }

  private finishAbortiveDraw(
    state: SyncGameState,
    reason:
      | "kyuushu"
      | "four-winds"
      | "four-riichi"
      | "four-kan"
      | "triple-ron",
  ): void {
    state.pending = null;
    state.phase = "ended";
    state.lastAction = {
      type: reason,
      playerIndex: state.current,
      seq: state.lastActionSeq,
    };
  }

  /** Select eligible ron seats in priority order, keeping the response state synchronized. */
  private beginDiscardResponses(state: SyncGameState, tile: string): void {
    state.pending = {
      type: "ron",
      tile,
      fromPlayer: state.current,
      waitingFor: [],
      responses: [],
    };
    this.continueDiscardResponses(state);
  }

  /** The existing wire pair identifies the unresolved declaration after handoff. */
  private isPendingKita(state: SyncGameState): boolean {
    const pending = state.pending;
    const declaration = state.lastAction;
    if (pending === null || declaration === null || declaration.type !== "kita")
      return false;
    if (
      pending.type !== "ron" ||
      pending.tile !== "4z" ||
      declaration.tile !== pending.tile ||
      declaration.playerIndex !== pending.fromPlayer ||
      pending.fromPlayer !== state.current ||
      !this.turnRules.canKita(state, pending.fromPlayer)
    )
      throw new Error("Invalid pending North declaration");
    return true;
  }

  private eligibleRobbery(
    slot: SyncPlayerSlot,
    option: NetworkKanOption,
  ): boolean {
    if (option.kind === "kakan") return true;
    if (slot.melds.length !== 0 || slot.drawnTile !== null) return false;
    const tiles = this.heldTiles(slot);
    tiles.push(Tile.parse(option.tile));
    return RankedKanRules.permitsRobberyShape(option.kind, new Hand(tiles));
  }

  private inspectRonOffer(
    state: SyncGameState,
    pending: SyncPending,
    seat: UdonInt,
    declaration: NetworkKanOption | null,
  ): { eligible: boolean; waiting: boolean; canRon: boolean } {
    const slot = this.slotAt(state, Number(seat));
    const eligible =
      declaration === null || this.eligibleRobbery(slot, declaration);
    const waiting =
      eligible && this.isWaitingFor(slot, Tile.parse(pending.tile).kind);
    return {
      eligible,
      waiting,
      canRon:
        waiting &&
        this.roundResult.canRon(
          state,
          seat,
          pending.tile,
          pending.type === "chankan",
        ),
    };
  }

  /** Wait beyond the nearest ron only when all three opponents can still accept. */
  private canCollectTripleRon(
    state: SyncGameState,
    pending: SyncPending,
    claimant: UdonInt,
    declaration: NetworkKanOption | null,
  ): boolean {
    if (pending.responses.length !== 0) return false;
    for (let distance = 1; distance < Number(state.playerCount); distance++) {
      const other = DiscardResponseArbitration.seatAtDistance(
        pending.fromPlayer,
        state.playerCount,
        distance,
      );
      if (other === claimant) continue;
      if (!this.inspectRonOffer(state, pending, other, declaration).canRon)
        return false;
    }
    return true;
  }

  /** True once the accepted claim ends the hand; otherwise ask the next seat. */
  private acceptRonResponse(
    state: SyncGameState,
    pending: SyncPending,
    seat: UdonInt,
    kita: boolean,
    declaration: NetworkKanOption | null,
  ): boolean {
    if (
      kita ||
      !RonResponseCollection.isCollectable(state, declaration) ||
      (pending.acceptedRonSeats === undefined &&
        !this.canCollectTripleRon(state, pending, seat, declaration))
    ) {
      this.finishRon(
        state,
        seat,
        pending.fromPlayer,
        pending.tile,
        pending.type === "chankan",
        kita,
      );
      return true;
    }
    const accepted = pending.acceptedRonSeats ?? [];
    accepted.push(seat);
    pending.acceptedRonSeats = accepted;
    pending.responses.push(seat);
    pending.waitingFor = [];
    return this.resolveCollectedRon(state, pending);
  }

  /** After a decline the already accepted nearest ron can no longer be displaced. */
  private resolveCollectedRon(
    state: SyncGameState,
    pending: SyncPending,
  ): boolean {
    const accepted = pending.acceptedRonSeats;
    if (accepted === undefined) return false;
    if (
      DiscardResponseArbitration.needsMoreV1RonResponses(
        accepted.length,
        Number(state.playerCount) - 1 - pending.responses.length,
      )
    )
      return false;
    const decision = DiscardResponseArbitration.resolveRon(
      accepted,
      pending.fromPlayer,
      state.playerCount,
      "head-bump-triple-abort",
    );
    if (decision.isTripleRonAbort) {
      if (pending.type === "chankan") {
        this.finishRobbery(state, pending.fromPlayer, pending.tile, accepted);
      }
      this.finishAbortiveDraw(state, "triple-ron");
      if (pending.type === "chankan" && state.lastAction !== null)
        state.lastAction.tile = pending.tile;
    } else {
      const winner = decision.winningSeats[0];
      if (winner === undefined) throw new Error("Missing accepted ron");
      this.finishRon(
        state,
        winner,
        pending.fromPlayer,
        pending.tile,
        pending.type === "chankan",
        false,
      );
    }
    return true;
  }

  private continueDiscardResponses(state: SyncGameState): void {
    const pending = state.pending;
    if (pending === null) throw new Error("No discard response window");
    if (this.resolveCollectedRon(state, pending)) return;
    const count = Number(state.playerCount);
    const kita = this.isPendingKita(state);
    const declaration = this.turnRules.pendingKan(state);
    if (pending.type === "chankan" && declaration === null)
      throw new Error("Pending self-kan no longer valid");
    // Only committed melds count. A chankan window always exits through its own resolution.
    const fourKanAbort =
      !kita &&
      pending.type !== "chankan" &&
      this.callRules.isFourKanAbort(state);
    // Each stage visits seats in distance order. A collected ron
    // asks further responses only while a V1 three-ron draw remains possible.
    for (let stage = 0; stage < 3; stage++) {
      for (let distance = 1; distance < count; distance++) {
        const seat = DiscardResponseArbitration.seatAtDistance(
          pending.fromPlayer,
          state.playerCount,
          distance,
        );
        if (pending.responses.includes(seat)) continue;
        const slot = this.slotAt(state, Number(seat));
        if (pending.type === "ron" || pending.type === "chankan") {
          const offer = this.inspectRonOffer(state, pending, seat, declaration);
          if (!offer.eligible) {
            // An ordinary wait is not a missed win on a concealed kan.
            pending.responses.push(seat);
            continue;
          }
          if (!offer.canRon) {
            // Preserve the previously documented shape-based missed-win rule.
            // Kita is only a declaration: no shape-only missed win.
            if (offer.waiting && !kita) this.markSeatMissedWin(slot);
            pending.responses.push(seat);
            if (this.resolveCollectedRon(state, pending)) return;
            continue;
          }
          if (slot.pid === null) {
            if (this.acceptRonResponse(state, pending, seat, kita, declaration))
              return;
            continue;
          }
        } else {
          const options = this.callRules.openOptions(state, seat, pending);
          if (slot.pid === null && !this.cpuDeclinesCalls(state, seat)) {
            let normalHand: Hand | null = null;
            if (options.length > 0 && this.usesNormalCpuPolicy(state, seat)) {
              normalHand = new Hand(
                StateSerializer.deserializeTiles(slot.hand),
                this.decodedMelds(slot.melds),
              );
            }
            const choice = this.callRules.chooseCpuCall(
              state,
              seat,
              pending,
              options,
              normalHand,
            );
            const selected =
              choice !== null &&
              this.callRules.matchesResponseTarget(pending, choice)
                ? this.callRules.matchOpenOption(options, choice)
                : null;
            if (selected !== null) {
              state.lastActionSeq = UdonTypeConverters.toUdonInt(
                state.lastActionSeq + 1n,
              );
              this.finishOpenCall(state, seat, selected);
              return;
            }
          }
          if (options.length === 0 || slot.pid === null) {
            pending.responses.push(seat);
            continue;
          }
        }
        pending.waitingFor = [seat];
        state.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
        return;
      }
      if (kita) {
        this.commitKita(state, pending.tile);
        return;
      }
      if (pending.type === "chankan") {
        if (declaration === null) throw new Error("Missing self-kan");
        this.commitSelfKan(state, declaration);
        return;
      }
      // Once discard ron has passed, a multi-owner fourth kan preempts all melds.
      if (fourKanAbort || pending.type === "chi") break;
      pending.type = pending.type === "ron" ? "call" : "chi";
      pending.waitingFor = [];
      pending.responses = [];
    }
    this.advanceAfterDiscard(state, fourKanAbort);
  }

  private markSeatMissedWin(slot: SyncPlayerSlot): void {
    // An already permanent miss cannot start another temporary furiten after drawing.
    if (slot.riichiFuriten) return;
    slot.furiten = true;
    if (slot.riichi) slot.riichiFuriten = true;
  }

  private cancelRobberyIppatsu(
    state: SyncGameState,
    accepted: UdonInt[],
  ): void {
    for (let i = 0; i < state.slots.length; i++) {
      if (!accepted.includes(UdonTypeConverters.toUdonInt(i)))
        this.slotAt(state, i).ippatsu = false;
    }
  }

  private finishRobbery(
    state: SyncGameState,
    from: UdonInt,
    tile: string,
    accepted: UdonInt[],
  ): void {
    this.consumeHeldTile(this.slotAt(state, Number(from)), tile);
    this.cancelRobberyIppatsu(state, accepted);
  }

  private finishRon(
    state: SyncGameState,
    seat: UdonInt,
    from: UdonInt,
    tile: string,
    isChankan: boolean,
    isKita: boolean,
  ): void {
    if (isChankan) this.finishRobbery(state, from, tile, [seat]);
    if (isKita) {
      state.replacementDraw = false;
      this.cancelRobberyIppatsu(state, [seat]);
    }
    // A riichi declaration is not established if that very discard is ronned.
    const last = state.lastAction;
    if (last !== null && last.type === "riichi" && last.playerIndex === from) {
      const source = this.slotAt(state, Number(from));
      const points = SyncRules.resolve(state).riichiStickPoints;
      source.riichi = false;
      source.ippatsu = false;
      source.doubleRiichi = false;
      source.riichiTurn = UdonTypeConverters.toUdonInt(0);
      source.score = UdonTypeConverters.toUdonInt(source.score + points);
      state.riichiSticks = UdonTypeConverters.toUdonInt(
        state.riichiSticks - 1n,
      );
      const flags = [...source.discFlags];
      const flag = flags.pop();
      if (flag !== undefined)
        flags.push(UdonTypeConverters.toUdonInt(flag & 1n));
      source.discFlags = flags;
    }
    state.lastAction = {
      playerIndex: seat,
      type: isChankan ? "chankan" : "ron",
      tile,
      fromPlayer: from,
      seq: state.lastActionSeq,
    };
    state.phase = "ended";
    state.pending = null;
  }

  /** A pass or a legal claim must come from the currently solicited seat and sequence. */
  processCallResponse(
    playerId: string,
    action: TurnActionDTO | null,
    seq: UdonInt,
  ): boolean {
    const window = DiscardResponseWindow.active(this.syncState);
    if (
      window === null ||
      seq !== window.sequence ||
      this.slotAt(this.syncState, Number(window.seat)).pid !== playerId ||
      this.actionWindowUnavailable()
    )
      return false;
    return this.applyCallResponse(window, action);
  }

  private applyCallResponse(
    window: ActiveDiscardResponse,
    action: TurnActionDTO | null,
  ): boolean {
    const { pending, seat, sequence } = window;
    const kita = this.isPendingKita(this.syncState);
    const declaration = this.turnRules.pendingKan(this.syncState);
    if (pending.type === "chankan" && declaration === null) return false;
    if (
      declaration !== null &&
      !this.eligibleRobbery(
        this.slotAt(this.syncState, Number(seat)),
        declaration,
      )
    )
      return false;
    let selected: TurnActionDTO | null = null;
    if (action !== null) {
      if (!this.callRules.matchesResponseTarget(pending, action)) return false;
      if (pending.type === "ron" || pending.type === "chankan") {
        if (
          action.type !== "ron" ||
          !this.roundResult.canRon(
            this.syncState,
            seat,
            pending.tile,
            pending.type === "chankan",
          )
        )
          return false;
      } else {
        selected = this.callRules.matchOpenOption(
          this.callRules.openOptions(this.syncState, seat, pending),
          action,
        );
        if (selected === null) return false;
      }
    }
    const next = this.requireStateSerializer().forkTransition(this.syncState);
    const nextPending = next.pending;
    if (nextPending === null) throw new Error("Missing cloned response window");
    next.lastActionSeq = sequence;
    if (action !== null) {
      if (nextPending.type === "ron" || nextPending.type === "chankan") {
        if (!this.acceptRonResponse(next, nextPending, seat, kita, declaration))
          this.continueDiscardResponses(next);
      } else if (selected !== null) this.finishOpenCall(next, seat, selected);
    } else {
      if (nextPending.type === "ron" || nextPending.type === "chankan")
        this.markSeatMissedWin(this.slotAt(next, Number(seat)));
      nextPending.responses.push(seat);
      nextPending.waitingFor = [];
      this.continueDiscardResponses(next);
    }
    if (!this.updateAndSync(next)) return false;
    if (next.phase === "playing" && next.pending === null)
      this.scheduleNextTurn();
    return true;
  }

  private actionWindowUnavailable(): boolean {
    if (ActionDeadline.budgetMs(this.syncState) === 0) return false;
    // Without a valid local sample, neither accept input nor declare a timeout
    // from that sample. A valid sample can resume the same anchored window.
    return (
      this.observeActionRemainingMs(
        Date.now(),
        this.adapter.localMonotonicMs(),
      ) <= 0
    );
  }

  private isCommittedActionWindow(): boolean {
    return (
      this.syncState.phase === this.committedActionPhase &&
      this.syncState.lastActionSeq === this.committedActionSeq &&
      this.syncState.turnStartTime === this.committedActionWallStart
    );
  }

  private observeActionRemainingMs(now: number, elapsed: number): number {
    // A synchronous receiver may see the next state before publication returns.
    // Its finite window is not eligible until the authority commits the stamp.
    if (
      ActionDeadline.budgetMs(this.syncState) === 0 ||
      !this.isCommittedActionWindow()
    )
      return -1;
    if (this.leastActionRemainingMs === 0) return 0;

    let remaining: number;
    if (this.syncState.clock !== null) {
      remaining = ActionDeadline.remainingForStateMs(
        this.syncState,
        this.adapter.serverTimeMs(),
      );
    } else if (this.localActionClock && this.localActionStartMs >= 0) {
      if (!Number.isFinite(elapsed) || elapsed < this.latestLocalActionMs)
        return -1;
      this.latestLocalActionMs = elapsed;
      remaining = ActionDeadline.remainingMs(
        this.localActionStartMs,
        Number(this.syncState.timeout) * 1000,
        elapsed,
      );
    } else {
      // Keep the existing snapshot fallback if no elapsed origin was
      // established at publication. A later sample cannot restart this window.
      // Cross-owner clock continuity is a distinct protocol concern.
      remaining = ActionDeadline.remainingForStateMs(this.syncState, now);
    }
    if (remaining < 0) return remaining;

    // An inherited wall-clock correction cannot add to the observed budget.
    this.leastActionRemainingMs = ActionDeadline.latch(
      this.leastActionRemainingMs,
      remaining,
    );
    return this.leastActionRemainingMs;
  }

  // Poll the actual deadline every frame. Only a failed publication needs backoff:
  // a successful publication clears the reservation, even for a roster change.
  // Never change turnStartTime or give late player input another chance.
  private beginTimeoutAttempt(): boolean {
    const now = Date.now();
    const elapsed = this.adapter.localMonotonicMs();
    if (this.observeActionRemainingMs(now, elapsed) !== 0) return false;
    const previous = this.lastTimeoutAttemptElapsedMs;
    // An invalid local sample cannot reopen the action, spend the correction
    // allowance, or poison the cadence. Poll again when the clock is usable.
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed < previous)
      return false;
    if (
      previous >= 0 &&
      elapsed - previous < Number(this.timeoutCheckInterval)
    ) {
      // Retain one fast retry after a correction. Further corrections cannot
      // bypass cadence until a state publishes successfully.
      if (this.usedRollbackRetry || now >= this.lastTimeoutAttemptWallMs)
        return false;
      this.usedRollbackRetry = true;
    }
    this.lastTimeoutAttemptElapsedMs = elapsed;
    this.lastTimeoutAttemptWallMs = now;
    return true;
  }

  /** The authoritative master expires only the currently outstanding response. */
  checkCallTimeout(): void {
    const state = this.syncState;
    const window = DiscardResponseWindow.active(state);
    if (
      window === null ||
      this.slotAt(state, Number(window.seat)).pid === null ||
      !this.beginTimeoutAttempt()
    )
      return;
    this.applyCallResponse(window, null);
  }

  // In a valid snapshot only an open call can remove the sideways discard
  // without cancelling riichi. Derive the carry from synchronized fields so
  // an owner change needs neither a local latch nor a different wire format.
  private needsRiichiMarker(
    state: SyncGameState,
    slot: SyncPlayerSlot,
  ): boolean {
    if (!slot.riichi) return false;
    for (let i = 0; i < slot.discFlags.length; i++) {
      const flag = slot.discFlags[i] ?? 0n;
      if ((flag & 2n) !== 0n) return false;
    }
    for (const player of state.slots) {
      for (const meld of player.melds) {
        if (!meld.concealed && meld.source === state.current) return true;
      }
    }
    return false;
  }

  private finishOpenCall(
    state: SyncGameState,
    seat: UdonInt,
    action: TurnActionDTO,
  ): void {
    const pending = state.pending;
    if (pending === null || action.meldTiles === undefined)
      throw new Error("Missing validated open call");
    const source = this.slotAt(state, Number(pending.fromPlayer));
    const disc = [...source.disc];
    const flags = [...source.discFlags];
    if (disc.pop() !== pending.tile || flags.pop() === undefined)
      throw new Error("Pending discard is not in the river");
    source.disc = disc;
    source.discFlags = flags;
    const slot = this.slotAt(state, Number(seat));
    const meldTiles = this.mapMeldTilesToSync(action.meldTiles);
    // The validated canonical option contains the called tile FIRST. Remove each other
    // physical copy exactly once, even if it has the same code as the called tile.
    for (let i = 1; i < meldTiles.length; i++) {
      if (!this.removeFromHand(slot, meldTiles[i]))
        throw new Error("Validated meld tile is missing");
    }
    let type: "PON" | "CHI" | "KAN" = "PON";
    if (action.type === "chi") type = "CHI";
    else if (action.type === "kan") type = "KAN";
    const meld: SyncMeld = {
      type,
      tiles: meldTiles,
      concealed: false,
      source: pending.fromPlayer,
      kanType: type === "KAN" ? "minkan" : undefined,
    };
    slot.melds = [...slot.melds, meld];
    state.current = seat;
    state.lastAction = {
      playerIndex: seat,
      type: this.mapActionType(action.type),
      tile: pending.tile,
      meldTiles,
      fromPlayer: pending.fromPlayer,
      seq: state.lastActionSeq,
    };
    state.pending = null;
    state.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
    this.applyCall(state, false);
    if (type === "KAN") this.finishKan(state, slot);
  }

  private advanceAfterDiscard(
    state: SyncGameState,
    fourKanAbort: boolean,
  ): void {
    state.pending = null;
    const allowFourSeatAborts = SyncRules.resolve(state).allowFourSeatAborts;
    let fourRiichi = allowFourSeatAborts;
    if (fourRiichi) {
      for (const slot of state.slots) {
        if (!slot.riichi) fourRiichi = false;
      }
    }
    const abort = DiscardResponseArbitration.abortAfterRon(
      fourKanAbort,
      fourRiichi,
    );
    if (abort !== null) {
      this.finishAbortiveDraw(state, abort);
      return;
    }
    if (allowFourSeatAborts) {
      if (state.firstTurn) {
        const firstDiscards: UdonInt[] = [];
        for (const slot of state.slots) {
          const tile = slot.disc[0];
          if (slot.disc.length === 1 && tile !== undefined) {
            firstDiscards.push(Tile.parse(tile).code);
          }
        }
        if (
          DiscardResponseArbitration.fourWindsAfterClaims(
            state.firstTurn,
            firstDiscards,
          )
        ) {
          this.finishAbortiveDraw(state, "four-winds");
          return;
        }
      }
    }
    state.current = UdonTypeConverters.toUdonInt(
      (Number(state.current) + 1) % Number(state.playerCount),
    );
    state.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
    this.endFirstTurnAfterGoRound(state);
    const wall = [...state.liveWallTiles];
    const tile = wall.pop();
    state.liveWallTiles = wall;
    if (tile) {
      this.giveDrawnTile(this.slotAt(state, Number(state.current)), tile);
      state.wallCount = UdonTypeConverters.toUdonInt(
        state.liveWallTiles.length,
      );
      state.drawIdx = UdonTypeConverters.toUdonInt(state.drawIdx + 1n);
    } else {
      state.phase = "ended";
    }
  }

  /**
   * 鳴き（ポン・チー・槓・北抜き）が成立したとき、全席の一発と第一巡を消す
   *
   * 北抜きは単体プレイと同じくダブル立直も消す。牌を伴わない要求は何も
   * 適用されないので、成立した分岐からだけ呼ぶ。
   */
  private applyCall(state: SyncGameState, isKita: boolean): void {
    state.firstTurn = false;
    for (const slot of state.slots) {
      slot.ippatsu = false;
      if (isKita) slot.doubleRiichi = false;
    }
  }

  /**
   * 親に手番が戻る時点で全席が打牌済みなら、第一巡を終える
   */
  private endFirstTurnAfterGoRound(state: SyncGameState): void {
    if (!state.firstTurn || state.current !== state.dealer) return;
    for (let i = 0; i < Number(state.playerCount); i += 1) {
      if (this.slotAt(state, i).disc.length === 0) return;
    }
    state.firstTurn = false;
  }

  /**
   * ツモ牌を渡す。同巡振聴は自分のツモで終わる
   */
  private giveDrawnTile(slot: SyncPlayerSlot, tile: string): void {
    // 槓や北抜きを手牌から行うと前のツモ牌が残っているので、先に手牌へ入れる
    if (slot.drawnTile) {
      slot.hand = [...slot.hand, slot.drawnTile];
    }
    slot.drawnTile = tile;
    slot.furiten = false;
  }

  /** Publish the network-owned wall copies only after a successful replacement. */
  private drawReplacementTile(
    state: SyncGameState,
    slot: SyncPlayerSlot,
  ): boolean {
    if (!canTakeWallReplacement(state.deadWallTiles, state.liveWallTiles)) {
      return false;
    }
    const dead = [...state.deadWallTiles];
    const live = [...state.liveWallTiles];
    const replacement = takeWallReplacement(dead, live);
    if (replacement === null) return false;
    state.deadWallTiles = dead;
    state.liveWallTiles = live;
    this.giveDrawnTile(slot, replacement);
    state.replacementDraw = true;
    state.wallCount = UdonTypeConverters.toUdonInt(state.liveWallTiles.length);
    state.drawIdx = UdonTypeConverters.toUdonInt(state.drawIdx + 1n);
    return true;
  }

  // A committed meld, unlike a pending declaration, survives an owner handoff.
  // At most one indicator is deferred. Ura reads the same visible prefix.
  private revealCommittedDora(state: SyncGameState): void {
    const count = Number(state.doraCount);
    if (count >= 5 || count > this.callRules.kanCounts(state).kans) return;
    const indicator = state.deadWallTiles[4 + count * 2];
    if (indicator === undefined) return;
    state.doraIndicators = [...state.doraIndicators, indicator];
    state.doraCount = UdonTypeConverters.toUdonInt(count + 1);
  }

  private isWaitingFor(slot: SyncPlayerSlot, kind: UdonInt): boolean {
    for (const wait of this.waitsOf(slot.hand, slot.melds)) {
      if (wait.kind === kind) return true;
    }
    return false;
  }

  private decodedMelds(syncMelds: readonly SyncMeld[]): Meld[] {
    const serializer = this.requireStateSerializer();
    const melds: Meld[] = [];
    for (const syncMeld of syncMelds) {
      const decoded = serializer.deserializeMeld(syncMeld);
      melds.push(
        new Meld(decoded.type, decoded.tiles, decoded.isOpen, decoded.kanType),
      );
    }
    return melds;
  }

  private heldTiles(slot: SyncPlayerSlot): Tile[] {
    const serializer = this.requireStateSerializer();
    const tiles: Tile[] = [];
    // Drawn tile first: the automatic declaration prefers tsumogiri.
    if (slot.drawnTile) tiles.push(serializer.deserializeTile(slot.drawnTile));
    for (const tile of slot.hand) {
      tiles.push(serializer.deserializeTile(tile));
    }
    return tiles;
  }

  private canDeclareRiichi(
    state: SyncGameState,
    slot: SyncPlayerSlot,
    discard: string | null,
  ): boolean {
    if (discard === null || !this.turnRules.riichiEligible(state, slot))
      return false;
    const handIndex = slot.hand.indexOf(discard);
    const drawn = slot.drawnTile === discard;
    if (!drawn && handIndex === -1) return false;
    const tiles = this.heldTiles(slot);
    // heldTiles places the drawn tile before the concealed hand.
    const index = drawn ? 0 : handIndex + (slot.drawnTile ? 1 : 0);
    const tile = tiles[index];
    if (tile === undefined) return false;
    return this.tenpaiService.canDiscardToTenpai(
      tiles,
      this.decodedMelds(slot.melds),
      tile,
      state.playerCount,
    );
  }

  /** Pick a legal physical discard, preferring the draw, then hand order. */
  private pickRiichiDiscard(
    state: SyncGameState,
    slot: SyncPlayerSlot,
  ): string | null {
    if (!this.turnRules.riichiEligible(state, slot)) return null;
    const candidate = this.tenpaiService.firstTenpaiDiscard(
      this.heldTiles(slot),
      this.decodedMelds(slot.melds),
      state.playerCount,
    );
    return candidate === null ? null : candidate.toString();
  }

  private waitsOf(
    handTiles: readonly string[],
    syncMelds: readonly SyncMeld[],
  ): Tile[] {
    const stateSerializer = this.requireStateSerializer();
    const tiles: Tile[] = [];
    for (const tile of handTiles) {
      tiles.push(stateSerializer.deserializeTile(tile));
    }
    return this.tenpaiService.checkTenpai(
      new Hand(tiles, this.decodedMelds(syncMelds)),
    ).waits;
  }

  /**
   * TurnActionDTO の type を SyncAction の type にマッピング
   */
  private mapActionType(type: TurnActionDTO["type"]): SyncAction["type"] {
    // A Map: an index-signature object would also answer for names inherited
    // from Object.prototype.
    const mapping = new Map<string, SyncAction["type"]>([
      ["draw", "draw"],
      ["discard", "discard"],
      ["pon", "pon"],
      ["chi", "chi"],
      ["kan", "kan"],
      ["riichi", "riichi"],
      ["tsumo", "tsumo"],
      ["ron", "ron"],
      ["kita", "kita"],
      ["abort", "kyuushu"],
    ]);
    return mapping.get(type) ?? "discard";
  }

  /**
   * ゲームが終了したかどうかを確認
   */
  private isGameEnded(state: SyncGameState): boolean {
    return state.phase === "ended";
  }

  /**
   * 次のターンを処理
   */
  private processNextTurn(): void {
    const currentSlot = this.slotAt(
      this.syncState,
      Number(this.syncState.current),
    );

    if (this.syncState.pending !== null) return;

    // CPUプレイヤーの場合は即座にアクション決定
    if (currentSlot.pid === null) {
      this.processCpuTurn(this.syncState.current);
    } else {
      // 人間プレイヤーの場合はタイムアウトを開始
      this.startTurnTimeout();
    }
  }

  /**
   * CPUターンを処理
   */
  processCpuTurn(playerIndex: PlayerIndex): void {
    if (this.syncState.phase !== "playing" || this.syncState.pending !== null) {
      return;
    }

    if (playerIndex !== this.syncState.current) return;
    // A human may have taken the seat. Only the timeout path can act for them.
    if (this.slotAt(this.syncState, Number(playerIndex)).pid !== null) return;
    const aiAction = this.chooseCpuTurnAction(this.syncState, playerIndex);

    // applyAction 内で UdonInt → string 変換されるため、そのまま渡す
    const newSeq = UdonTypeConverters.toUdonInt(
      this.syncState.lastActionSeq + 1n,
    );
    const newState = this.applyAction(this.syncState, aiAction, newSeq);
    if (!this.updateAndSync(newState)) return;

    // 次のターンを処理
    if (newState.phase === "playing" && !this.isGameEnded(newState)) {
      // 同一同期ループでの無限ループを防ぐため、遅延イベントで次ターンへ進む
      this.scheduleNextTurn();
    }
  }

  /** Exact physical discard source for human and internally proposed actions. */
  private resolveSlotDiscardSource(
    slot: SyncPlayerSlot,
    tile: string,
    requestedDrawn: boolean | undefined,
  ): number {
    return DiscardSource.resolve(
      slot.hand.includes(tile),
      slot.drawnTile === tile,
      slot.riichi,
      requestedDrawn,
    );
  }

  /**
   * TileCode (UdonInt) を同期形式の文字列に変換
   *
   * @param tileCode TileCode (UdonInt, 0-36)
   * @returns 同期形式の牌（例: "1m", "1z"）
   */
  private toSyncTileFormat(tileCode: UdonInt | undefined): string {
    // 配列の要素は behaviour 間を穴ごと運ばれうるので、ここで確かめる。
    if (tileCode === undefined) {
      throw new Error("Tile code is missing");
    }
    return Tile.fromCode(tileCode).toString();
  }

  /**
   * SyncGameState から GameStateDTO を作成
   *
   * 注意: 同期形式から内部形式へ正規化する（現在は同一フォーマット）
   */
  private createGameStateDTO(state: SyncGameState): GameStateDTO {
    const stateSerializer = this.requireStateSerializer();
    // The authority is a player or a spectator like any other: it is shown no
    // more of the other hands than a follower is.
    const mySlotIndex = this.findSeatIndex(this.adapter.getLocalPlayerId());
    const paoResponsibilities: GameStateDTO["paoResponsibilities"] = [];
    const handsPublic = StateSerializer.handsPublic(state);
    const players: PlayerStateDTO[] = [];
    for (let index = 0; index < state.slots.length; index += 1) {
      const slot = this.slotAt(state, index);
      const projection = presentMelds(
        slot.melds,
        stateSerializer,
        UdonTypeConverters.toUdonInt(index),
        state.playerCount,
      );
      if (projection.responsibility !== null)
        paoResponsibilities.push(projection.responsibility);

      const isMyHand = mySlotIndex !== null && index === Number(mySlotIndex);
      const hand = stateSerializer.presentHand(slot, isMyHand || handsPublic);

      // 捨て牌をTileCodeに変換
      const discards: DiscardStateDTO[] = [];
      for (let i = 0; i < slot.disc.length; i += 1) {
        const tile = slot.disc[i];
        const flag = slot.discFlags[i] ?? 0n;
        const isTsumogiri = (flag & 1n) !== 0n;
        const isRiichi = (flag & 2n) !== 0n;
        discards.push(
          new DiscardStateDTO(
            stateSerializer.deserializeTile(tile).code,
            isRiichi,
            isTsumogiri,
          ),
        );
      }

      // 北抜きをTileCodeに変換
      const kitas: UdonInt[] = [];
      for (const tile of slot.kitas) {
        kitas.push(stateSerializer.deserializeTile(tile).code);
      }

      players.push(
        new PlayerStateDTO(
          UdonTypeConverters.toUdonInt(index),
          slot.name,
          slot.score,
          hand,
          discards,
          projection.melds,
          kitas,
          slot.riichi,
          this.getPlayerWind(state, UdonTypeConverters.toUdonInt(index)),
          isMyHand && slot.furiten,
          isMyHand && slot.riichiFuriten,
          slot.ippatsu,
        ),
      );
    }

    const firstDiscardWinds: Array<UdonInt | null> = [];
    const nagashiCandidates: boolean[] = [];
    for (let i = 0; i < state.slots.length; i += 1) {
      firstDiscardWinds.push(null);
      nagashiCandidates.push(false);
    }

    const doraIndicators: UdonInt[] = [];
    for (const tile of state.doraIndicators)
      doraIndicators.push(stateSerializer.deserializeTile(tile).code);
    return {
      handsPublic,
      ruleId: state.ruleId,
      ruleVersion: state.ruleVersion,
      round: `${state.wind}${state.round}`,
      roundWind: state.wind,
      roundNumber: state.round,
      honba: state.honba,
      riichiSticks: state.riichiSticks,
      isFirstTurn: state.firstTurn,
      isIppatsu: false, // SyncState needs to track this, using default for now
      players,
      currentPlayerIndex: state.current,
      wallRemaining: state.wallCount,
      doraIndicators,
      dealerIndex: state.dealer,
      currentTurnIndex: state.drawIdx,
      firstDiscardWinds,
      nagashiCandidates,
      paoResponsibilities,
    };
  }

  /**
   * プレイヤーの風を取得
   */
  private getPlayerWind(state: SyncGameState, playerIndex: UdonInt): string {
    const offset =
      (Number(playerIndex) - Number(state.dealer) + Number(state.playerCount)) %
      Number(state.playerCount);
    // 添字による読み出しは typeudon が範囲を証明できないので、場合分けで返す。
    if (offset === 0) return "E";
    if (offset === 1) return "S";
    if (offset === 2) return "W";
    if (offset === 3) return "N";
    throw new Error(`Invalid seat offset: ${offset}`);
  }

  /** A CPU can accept wins and optional aborts; a human timeout cannot. */
  protected chooseCpuTurnAction(
    state: SyncGameState,
    seat: PlayerIndex,
  ): TurnActionDTO {
    if (this.roundResult.canTsumo(state, seat)) return { type: "tsumo" };
    if (SyncRules.cpuStyleAt(state, seat) === "tsumogiri")
      return this.chooseTsumogiriDiscard(state, seat);
    if (this.turnRules.canDeclareKyuushu(state, seat)) return { type: "abort" };
    const slot = this.slotAt(state, Number(seat));
    if (
      slot.riichi &&
      slot.drawnTile !== null &&
      this.usesNormalCpuPolicy(state, seat)
    ) {
      const canKita =
        slot.drawnTile === "4z" && this.turnRules.canKita(state, seat);
      let drawnAnkan: TurnActionDTO | null = null;
      if (!canKita) {
        const proposed: TurnActionDTO = {
          type: "kan",
          targetTile: Tile.parse(slot.drawnTile).code,
        };
        if (this.turnRules.match(state, seat, proposed)?.kind === "ankan")
          drawnAnkan = proposed;
      }
      const optional = chooseCpuLockedAction(canKita, drawnAnkan);
      if (optional !== null) return optional;
    }
    return this.chooseDiscardOrDeclaration(state, seat, "cpu");
  }

  private cpuDeclinesCalls(state: SyncGameState, seat: PlayerIndex): boolean {
    const style = SyncRules.cpuStyleAt(state, seat);
    return (
      style === "tsumogiri" ||
      (style === "defensive" && facesRiichi(state, seat))
    );
  }

  /**
   * The defensive choice against a riichi. A seat that can stay tenpai picks
   * among the discards that do; otherwise it folds to a tile proven safe against
   * every riichi. Null when nobody else is in riichi or nothing is proven safe.
   * Only public locations and the seat's own tiles are read.
   */
  private chooseDefensiveDiscard(
    state: SyncGameState,
    seat: PlayerIndex,
    observation: CpuTurnObservation,
    forbidden: readonly UdonInt[],
  ): TurnActionDTO | null {
    if (!facesRiichi(state, seat)) return null;
    const slot = this.slotAt(state, Number(seat));
    const waiting = this.tenpaiService.tenpaiDiscardCodes(
      this.heldTiles(slot),
      this.decodedMelds(slot.melds),
      state.playerCount,
    );
    const legal: UdonInt[] = [];
    const keepsWait: UdonInt[] = [];
    const losesWait: UdonInt[] = [];
    for (const code of forbidden) losesWait.push(code);
    for (const tile of observation.tiles) {
      if (!waiting.includes(tile.code)) losesWait.push(tile.code);
      if (forbidden.includes(tile.code)) continue;
      legal.push(tile.code);
      if (waiting.includes(tile.code)) keepsWait.push(tile.code);
    }
    // The standard heuristic alone may break the wait and discard a live tile.
    if (keepsWait.length > 0) {
      const proposed = this.requireHandScoringService().decideTurn(
        observation,
        losesWait,
      );
      if (
        proposed.type === "discard" &&
        this.resolveProposedDiscard(slot, observation, proposed, losesWait) !==
          null
      )
        return proposed;
      return this.firstLegalDiscard(slot, losesWait);
    }
    const rules = SyncRules.resolve(state);
    const safe = GenbutsuDiscardFilter.safeAgainstAll(
      observation,
      legal,
      publicRiichiDiscards(state, seat),
      visibleOutsideSeat(state, seat, rules),
      rules,
    );
    const first = safe[0];
    if (first === undefined) return null;
    if (slot.drawnTile !== null) {
      const drawn = Tile.parse(slot.drawnTile).code;
      if (safe.includes(drawn))
        return { type: "discard", targetTile: drawn, discardDrawn: true };
    }
    return { type: "discard", targetTile: first };
  }

  /** A drawn tile that may not be discarded falls back to a legal held one. */
  private chooseTsumogiriDiscard(
    state: SyncGameState,
    seat: PlayerIndex,
  ): TurnActionDTO {
    const slot = this.slotAt(state, Number(seat));
    const forbidden = this.turnRules.forbiddenDiscards(state, seat);
    if (slot.drawnTile !== null) {
      const tile = Tile.parse(slot.drawnTile);
      // Without the flag an identical held copy would be discarded instead.
      if (!forbidden.includes(tile.code))
        return { type: "discard", targetTile: tile.code, discardDrawn: true };
    }
    return this.firstLegalDiscard(slot, forbidden);
  }

  private firstLegalDiscard(
    slot: SyncPlayerSlot,
    forbidden: readonly UdonInt[],
  ): TurnActionDTO {
    for (const text of slot.hand) {
      const tile = this.requireStateSerializer().deserializeTile(text);
      if (!forbidden.includes(tile.code))
        return { type: "discard", targetTile: tile.code };
    }
    if (slot.drawnTile !== null) {
      const tile = Tile.parse(slot.drawnTile);
      if (!forbidden.includes(tile.code))
        return { type: "discard", targetTile: tile.code };
    }
    throw new Error("No legal discard for CPU turn");
  }

  /** Opt-in policy only: human and CPU actions use the same admission rules. */
  protected usesNormalCpuPolicy(
    _state: SyncGameState,
    _seat: PlayerIndex,
  ): boolean {
    return false;
  }

  /** Optional CPU discard or riichi declaration; never called for a human timeout. */
  protected chooseCpuDiscardActionOverride(
    _state: SyncGameState,
    _seat: PlayerIndex,
    _observation: CpuTurnObservation,
    _forbidden: readonly UdonInt[],
  ): TurnActionDTO | null {
    return null;
  }

  /** Ordinary CPU candidates still use the same exact self-kan admission. */
  protected cpuDrawnKanOption(
    state: SyncGameState,
    seat: PlayerIndex,
  ): NetworkKanOption | null {
    const slot = this.slotAt(state, Number(seat));
    if (slot.riichi || slot.drawnTile === null) return null;
    const option = this.turnRules.match(state, seat, {
      type: "kan",
      targetTile: Tile.parse(slot.drawnTile).code,
    });
    return option;
  }

  /** Physical riichi targets under the same authority rules as an explicit declaration. */
  protected cpuRiichiDiscards(
    state: SyncGameState,
    seat: PlayerIndex,
    forbidden: readonly UdonInt[],
  ): UdonInt[] {
    const slot = this.slotAt(state, Number(seat));
    if (slot.drawnTile === null || !this.turnRules.riichiEligible(state, slot))
      return [];
    return this.tenpaiService
      .tenpaiDiscardCodes(
        this.heldTiles(slot),
        this.decodedMelds(slot.melds),
        state.playerCount,
      )
      .filter((code) => !forbidden.includes(code));
  }

  /** Recheck that an optional CPU declaration can consume only the unique
   * drawn North. Leave arbitration and supplement draws to applyAction.
   */
  protected canCpuExtractDrawnNorth(
    state: SyncGameState,
    seat: PlayerIndex,
  ): boolean {
    const slot = this.slotAt(state, Number(seat));
    return (
      !slot.riichi &&
      !state.firstTurn &&
      !state.replacementDraw &&
      slot.drawnTile === "4z" &&
      !slot.hand.includes("4z") &&
      state.liveWallTiles.length > Number(state.playerCount) &&
      this.turnRules.canKita(state, seat)
    );
  }

  /** Resolve the proposed code against the actual own tiles before decoding. */
  private resolveProposedDiscard(
    slot: SyncPlayerSlot,
    observation: CpuTurnObservation,
    action: TurnActionDTO,
    forbidden: readonly UdonInt[],
  ): Tile | null {
    if (
      action.targetTile === undefined ||
      forbidden.includes(action.targetTile)
    )
      return null;
    for (const tile of observation.tiles) {
      if (tile.code === action.targetTile)
        return this.resolveSlotDiscardSource(
          slot,
          tile.toString(),
          action.discardDrawn,
        ) >= 0
          ? tile
          : null;
    }
    return null;
  }

  /** Only a CPU may propose a declaration here. Timeout stays discard-only. */
  private chooseDiscardOrDeclaration(
    state: SyncGameState,
    seat: PlayerIndex,
    source: "cpu" | "timeout",
  ): TurnActionDTO {
    const slot = this.slotAt(state, Number(seat));
    if (slot.riichi && slot.drawnTile !== null)
      return { type: "discard", targetTile: Tile.parse(slot.drawnTile).code };
    const forbidden = this.turnRules.forbiddenDiscards(state, seat);
    const serializer = this.requireStateSerializer();
    const tiles: Tile[] = [];
    for (const text of slot.hand) tiles.push(serializer.deserializeTile(text));
    if (slot.drawnTile !== null)
      tiles.push(serializer.deserializeTile(slot.drawnTile));
    const doraIndicators: Tile[] = [];
    for (const text of state.doraIndicators)
      doraIndicators.push(serializer.deserializeTile(text));
    const observation: CpuTurnObservation = {
      tiles,
      melds: this.decodedMelds(slot.melds),
      doraIndicators,
      reducedManzu: SyncRules.resolve(state).reducedManzu,
    };
    if (source === "cpu" && SyncRules.cpuStyleAt(state, seat) === "defensive") {
      const fold = this.chooseDefensiveDiscard(
        state,
        seat,
        observation,
        forbidden,
      );
      if (fold !== null) return fold;
    }
    let preferred: TurnActionDTO | null = null;
    if (source === "cpu")
      preferred = this.chooseCpuDiscardActionOverride(
        state,
        seat,
        observation,
        forbidden,
      );
    // An optional strategy proposes actions; this turn owner revalidates them.
    if (preferred !== null && preferred.type === "kita") {
      if (
        source === "cpu" &&
        preferred.targetTile === Tile.parse("4z").code &&
        this.canCpuExtractDrawnNorth(state, seat)
      )
        return preferred;
      preferred = null;
    }
    if (preferred !== null && preferred.type === "kan") {
      if (
        source === "cpu" &&
        this.usesNormalCpuPolicy(state, seat) &&
        slot.drawnTile !== null &&
        !slot.riichi &&
        preferred.targetTile === Tile.parse(slot.drawnTile).code &&
        this.turnRules.match(state, seat, preferred) !== null
      )
        return preferred;
      preferred = null;
    }
    if (preferred !== null && preferred.type === "riichi") {
      if (source === "cpu" && slot.drawnTile !== null) {
        const tile = this.resolveProposedDiscard(
          slot,
          observation,
          preferred,
          forbidden,
        );
        if (
          tile !== null &&
          this.canDeclareRiichi(state, slot, tile.toString())
        )
          return preferred;
      }
      preferred = null;
    }
    if (preferred === null)
      preferred = this.requireHandScoringService().decideTurn(
        observation,
        // Only a CPU is choosing a ranked legal discard. An ordinary human
        // timeout retains the historical heuristic plus legal fallback.
        source === "cpu" ? forbidden : [],
      );
    if (
      preferred.type === "discard" &&
      this.resolveProposedDiscard(slot, observation, preferred, forbidden) !==
        null
    )
      return preferred;
    return this.firstLegalDiscard(slot, forbidden);
  }

  /** Called every frame by the active master; ordinary human turns now actually expire. */
  checkTurnTimeout(): void {
    const state = this.syncState;
    if (
      state.phase !== "playing" ||
      state.pending !== null ||
      state.timeout <= 0n
    )
      return;
    if (this.slotAt(state, Number(state.current)).pid === null) return;
    if (this.beginTimeoutAttempt()) this.handleTimeout();
  }

  /**
   * タイムアウト処理を開始
   */
  startTurnTimeout(): void {
    this.checkTurnTimeout();
  }

  /**
   * タイムアウト発生時の処理
   */
  private handleTimeout(): void {
    if (this.syncState.phase !== "playing" || this.syncState.pending !== null) {
      return;
    }

    const currentIndex = this.syncState.current;
    const currentSlot = this.slotAt(this.syncState, Number(currentIndex));

    // Expiring a human turn authorizes a legal discard, not a win or abort.
    if (currentSlot.pid !== null) {
      const discard = this.chooseDiscardOrDeclaration(
        this.syncState,
        currentIndex,
        "timeout",
      );

      // applyAction 内で UdonInt → string 変換されるため、そのまま渡す
      const newSeq = UdonTypeConverters.toUdonInt(
        this.syncState.lastActionSeq + 1n,
      );
      const newState = this.applyAction(this.syncState, discard, newSeq);
      if (!this.updateAndSync(newState)) return;

      // 次のターンを処理
      if (newState.phase === "playing" && !this.isGameEnded(newState)) {
        this.scheduleNextTurn();
      }
    }
  }

  /**
   * 観戦者のプレイヤー参加処理
   *
   * @param observerId 観戦者のID
   * @param slotIndex 希望するスロットインデックス（オプション）
   * @returns 成功時 true
   */
  handleJoinAsPlayer(observerId: string, slotIndex?: UdonInt): boolean {
    if (
      this.manualSeating &&
      (observerId === "" ||
        !this.adapter.getConnectedPlayerIds().includes(observerId))
    )
      return false;
    // 同期前に複数席を要求されても、1 人が複数席を持たないようにする
    for (const slot of this.syncState.slots) {
      if (slot.pid === observerId) return false;
    }

    // スロット割り当てルール
    let targetSlot: UdonInt | null = null;

    if (slotIndex !== undefined) {
      // 指定スロットが有効範囲内かつCPUスロットか確認
      if (
        slotIndex >= 0n &&
        slotIndex < this.syncState.playerCount &&
        this.slotAt(this.syncState, Number(slotIndex)).pid === null
      ) {
        targetSlot = slotIndex;
      }
    } else {
      // 最も若いインデックスの空きCPUスロットを探す
      for (let i = 0; i < Number(this.syncState.playerCount); i++) {
        if (this.slotAt(this.syncState, i).pid === null) {
          targetSlot = UdonTypeConverters.toUdonInt(i);
          break;
        }
      }
    }

    if (targetSlot === null) {
      return false; // 空きスロットなし
    }

    const newState = this.requireStateSerializer().forkTransition(
      this.syncState,
    );
    newState.takeoverMask = UdonTypeConverters.toUdonInt(
      Number(newState.takeoverMask) & ~(1 << Number(targetSlot)),
    );
    // スロットに割り当て
    this.slotAt(newState, Number(targetSlot)).pid = observerId;
    this.slotAt(newState, Number(targetSlot)).conn = true;
    // CPU 席の名前（"CPU-3" 等）が残らないよう、プレイヤー識別名で上書きする
    this.slotAt(newState, Number(targetSlot)).name = `Player-${observerId}`;
    // master 本人の着席では、権限を示す master フラグも着席した席へ移す
    if (observerId === this.adapter.getLocalPlayerId()) {
      for (const slot of newState.slots) {
        slot.master = false;
      }
      this.slotAt(newState, Number(targetSlot)).master = true;
    }

    return this.updateAndSync(newState);
  }

  /**
   * プレイヤー切断時の処理
   *
   * @param playerId 切断したプレイヤーのID
   */
  handlePlayerDisconnect(playerId: string): void {
    let seated = false;
    for (const slot of this.syncState.slots) {
      if (slot.pid === playerId) {
        seated = true;
        break;
      }
    }
    if (!seated) return;
    const newState = this.requireStateSerializer().forkTransition(
      this.syncState,
    );
    if (!this.turnSeatToCpu(newState, playerId, null)) {
      // Already a CPU seat (the leave was applied before, or the player never had one).
      return;
    }
    this.publishRosterChange(newState);
  }

  /**
   * After this client became the authority: replace every seated player who is no longer in the
   * instance by a CPU (independent of the order of OnPlayerLeft and the ownership change),
   * restart only legacy machine-local clocks, publish, and re-kick
   * what the old authority's delayed events would have done.
   */
  resumeAfterPromotion(presentPlayerIds: string[], observedMs = -1): void {
    if (this.syncState.clock !== null && observedMs >= 0)
      this.leastActionRemainingMs = ActionDeadline.latch(
        this.leastActionRemainingMs,
        observedMs,
      );
    const newState = this.requireStateSerializer().forkTransition(
      this.syncState,
    );
    this.turnSeatToCpu(newState, "", presentPlayerIds);
    if (newState.clock === null)
      newState.turnStartTime = UdonTypeConverters.numberToUdonLong(Date.now());
    if (newState.phase === "waiting") {
      // The delayed switch to "playing" died with the old authority.
      if (!this.updateAndSync(newState)) return;
      this.pendingStartPlayingPhase = true;
      this.adapter.scheduleDelayedEvent("StartPlayingPhase", false);
      return;
    }
    this.publishRosterChange(newState);
  }

  /**
   * Turns human seats into CPU seats and returns whether one changed: the seat of `leaverId`, or
   * (when `presentIds` is given) every seat whose player is not in it. No function value is
   * passed: TypeUdon cannot represent one.
   */
  private turnSeatToCpu(
    state: SyncGameState,
    leaverId: string,
    presentIds: string[] | null,
  ): boolean {
    let changed = false;
    for (let i = 0; i < state.slots.length; i++) {
      const slot = this.slotAt(state, i);
      if (slot.pid === null) continue;
      const gone =
        presentIds === null
          ? slot.pid === leaverId
          : !presentIds.includes(slot.pid);
      if (gone) {
        if (state.phase !== "lobby" && state.takeoverStyle !== null)
          state.takeoverMask = UdonTypeConverters.toUdonInt(
            Number(state.takeoverMask) | (1 << i),
          );
        slot.pid = null;
        slot.conn = true; // CPUは常に接続扱い
        // 空席になった席を後から埋めた人が master 権限を引き継がないようにする
        slot.master = false;
        changed = true;
      }
    }
    return changed;
  }

  /** Publishes a state whose roster changed and carries the game on if a CPU is now to act. */
  private publishRosterChange(newState: SyncGameState): void {
    // Resolve a departed respondent before publishing the updated state.
    if (newState.pending !== null) {
      const window = DiscardResponseWindow.active(newState);
      if (
        window !== null &&
        this.slotAt(newState, Number(window.seat)).pid === null
      ) {
        // Validate the inherited offer before a CPU response advances its sequence.
        if (
          window.pending.type === "chankan" &&
          this.turnRules.pendingKan(newState) === null
        )
          return;
        newState.lastActionSeq = window.sequence;
        this.continueDiscardResponses(newState);
        if (!this.updateAndSync(newState)) return;
        if (newState.phase === "playing" && newState.pending === null)
          this.scheduleNextTurn();
      } else {
        this.updateAndSync(newState);
      }
      return;
    }
    if (!this.updateAndSync(newState)) return;
    const currentSlot = this.slotAt(newState, Number(newState.current));
    if (currentSlot.pid === null && newState.phase === "playing") {
      this.processCpuTurn(newState.current);
    }
  }

  /**
   * プレイヤー離脱処理（leaveGame イベント）
   *
   * @param playerId 離脱するプレイヤーのID
   */
  handleLeaveGame(playerId: string): void {
    // 切断と同じ処理
    this.handlePlayerDisconnect(playerId);
  }

  /** Only the authority can publish a new mode, and never during a hand. */
  handleSetTableMode(requesterId: string, count: UdonInt): boolean {
    const state = this.syncState;
    if (
      !this.allowTableModeSwitch ||
      !this.manualSeating ||
      state.phase !== "lobby" ||
      (count !== PlayerCount.Three && count !== PlayerCount.Four) ||
      count === state.playerCount ||
      requesterId === "" ||
      !this.adapter.getConnectedPlayerIds().includes(requesterId)
    )
      return false;
    const index = this.findSeatIndex(requesterId);
    if (index === null) {
      if (requesterId !== this.adapter.getLocalPlayerId()) return false;
      for (const slot of state.slots) if (slot.pid !== null) return false;
    } else if (!this.slotAt(state, Number(index)).conn) return false;
    // Dropping a seat is allowed only if nobody would be removed from the table.
    for (let i = Number(count); i < state.slots.length; i++) {
      if (this.slotAt(state, i).pid !== null) return false;
    }
    const next = StateSerializer.createInitialSyncGameState(
      count,
      [],
      state.seed,
      state.timeout,
      undefined,
      state.matchLength,
    );
    if (state.clock !== null) {
      next.clock = SyncRules.freshClock(
        count,
        state.clock.callSeconds,
        state.clock.bankSeconds,
      );
      next.turnStartTime = UdonTypeConverters.numberToUdonLong(0);
    }
    if (!SyncRules.isTableModeChange(next, state)) return false;
    next.cpuStyle = state.cpuStyle;
    next.takeoverStyle = state.takeoverStyle;
    next.version = state.version;
    next.lastActionSeq = state.lastActionSeq;
    for (let i = 0; i < next.slots.length; i++) {
      const target = this.slotAt(next, i);
      const old = state.slots[i];
      target.master = false;
      if (old !== undefined && old.pid !== null) {
        target.pid = old.pid;
        target.name = old.name;
        target.conn = old.conn;
        target.master = old.master;
      }
    }
    return this.publishTransition(next);
  }

  /** Authority-local command, like the match length; kept across rematches. */
  handleSetLobbyCpuStyle(cpuStyle: SyncCpuStyle): boolean {
    return this.setCpuStyles(cpuStyle, this.syncState.takeoverStyle);
  }

  handleSetLobbyTakeoverStyle(style: SyncCpuStyle | null): boolean {
    return this.setCpuStyles(this.syncState.cpuStyle, style);
  }

  private setCpuStyles(
    cpuStyle: SyncCpuStyle,
    takeoverStyle: SyncCpuStyle | null,
  ): boolean {
    const state = this.syncState;
    if (
      !this.adapter.isMaster() ||
      state.phase !== "lobby" ||
      (state.cpuStyle === cpuStyle && state.takeoverStyle === takeoverStyle)
    )
      return false;

    const owner = this.adapter.getLocalPlayerId();
    if (owner === "" || !this.adapter.getConnectedPlayerIds().includes(owner))
      return false;
    const seat = this.findSeatIndex(owner);
    if (seat === null) {
      // An owner who is not playing may configure only a genuinely empty table.
      for (const slot of state.slots) if (slot.pid !== null) return false;
    } else if (!this.slotAt(state, Number(seat)).conn) return false;

    const next = this.requireStateSerializer().forkTransition(state);
    next.cpuStyle = cpuStyle;
    next.takeoverStyle = takeoverStyle;
    return this.publishTransition(next);
  }

  /** Authority-local command; no client network event can request a length change. */
  handleSetLobbyMatchLength(matchLength: GameLength): boolean {
    const state = this.syncState;
    if (
      !this.allowTableModeSwitch ||
      !this.manualSeating ||
      !this.adapter.isMaster() ||
      state.phase !== "lobby" ||
      state.matchLength === matchLength
    )
      return false;

    const owner = this.adapter.getLocalPlayerId();
    if (owner === "" || !this.adapter.getConnectedPlayerIds().includes(owner))
      return false;
    const seat = this.findSeatIndex(owner);
    if (seat === null) {
      // An owner who is not playing may configure only a genuinely empty table.
      for (const slot of state.slots) if (slot.pid !== null) return false;
    } else if (!this.slotAt(state, Number(seat)).conn) return false;

    const next = StateSerializer.forkLobbyMatchLength(state, matchLength);
    if (!SyncRules.isLobbyMatchLengthChange(next, state)) return false;
    return this.publishTransition(next);
  }

  /**
   * ゲーム開始処理
   *
   * @param requesterId 開始をリクエストしたプレイヤーID
   * @returns 成功時 true
   */
  handleStartGame(requesterId: string): boolean {
    if (this.syncState.phase !== "lobby") return false;
    // A shared-world authority may be playing at a different table. On a manual
    // table the request must come from a seated player, even for local calls.
    if (this.manualSeating) {
      const seat = this.findSeatIndex(requesterId);
      if (
        requesterId === "" ||
        seat === null ||
        !this.slotAt(this.syncState, Number(seat)).conn ||
        !this.adapter.getConnectedPlayerIds().includes(requesterId)
      )
        return false;
    } else if (
      this.adapter.getLocalPlayerId() !== requesterId &&
      !this.isMasterSlot(requesterId)
    ) {
      return false;
    }

    return this.publishLobbyStart(
      this.requireStateSerializer().forkTransition(this.syncState),
    );
  }

  /** The local, sole human explicitly opted in. No remote transport or implicit consent. */
  handleSoloRematch(
    requesterId: string,
    shuffleSeats: boolean,
    assignmentSeed: UdonInt,
    wallSeed: UdonInt,
  ): boolean {
    const lobby = this.syncState;
    if (
      lobby.phase !== "lobby" ||
      requesterId === "" ||
      !this.adapter.isMaster() ||
      requesterId !== this.adapter.getLocalPlayerId() ||
      requesterId !== this.adapter.getMasterPlayerId() ||
      !this.adapter.getConnectedPlayerIds().includes(requesterId)
    )
      return false;
    let seated = false;
    for (const slot of lobby.slots) {
      if (slot.pid === null) continue;
      if (seated || slot.pid !== requesterId || !slot.conn) return false;
      seated = true;
    }
    if (!seated) return false;

    const plan = RematchAssignment.preview(
      lobby,
      shuffleSeats ? "shuffle" : "keep",
      "random",
      assignmentSeed,
    );
    if (plan === null) return false;
    const next = plan.prepareLobby(lobby, wallSeed);
    if (next === null) return false;
    return this.publishLobbyStart(next);
  }

  /**
   * The owner opens a rematch proposal for the current published lobby revision. Every seated
   * human must then confirm it by id through handleRematchConfirm; the proposal is dropped as
   * soon as the lobby changes. Needs two or more seated humans (a sole human uses
   * handleSoloRematch). The owner's own proposal counts as the owner's confirmation.
   * Returns the proposal id (> 0), or 0 when rejected.
   */
  handleRematchPropose(
    requesterId: string,
    shuffleSeats: boolean,
    assignmentSeed: UdonInt,
    wallSeed: UdonInt,
  ): UdonInt {
    // A request from anyone but the owner must not cancel the owner's open proposal.
    if (
      requesterId === "" ||
      !this.adapter.isMaster() ||
      requesterId !== this.adapter.getLocalPlayerId() ||
      requesterId !== this.adapter.getMasterPlayerId()
    )
      return UdonTypeConverters.toUdonInt(0);
    this.rematch = null;
    const lobby = this.syncState;
    if (lobby.phase !== "lobby") return UdonTypeConverters.toUdonInt(0);
    const humans = RematchProposal.seatedHumans(lobby);
    if (humans.length < 2) return UdonTypeConverters.toUdonInt(0);
    const connected = this.adapter.getConnectedPlayerIds();
    for (const pid of humans)
      if (!connected.includes(pid)) return UdonTypeConverters.toUdonInt(0);
    const seats = shuffleSeats ? "shuffle" : "keep";
    const plan = RematchAssignment.preview(
      lobby,
      seats,
      "random",
      assignmentSeed,
    );
    if (plan === null || plan.prepareLobby(lobby, wallSeed) === null)
      return UdonTypeConverters.toUdonInt(0);
    const id = this.drawProposalId();
    const published = this.requireStateSerializer().forkTransition(lobby);
    // The owner's own proposal counts as confirmed (an unseated owner confirms nothing).
    const proposal = new RematchProposal(
      id,
      requesterId,
      lobby.version,
      lobby.lastActionSeq,
      humans,
      shuffleSeats,
      assignmentSeed,
      wallSeed,
    ).withConfirmation(requesterId);
    if (!this.publishRematchRevision(published, proposal)) {
      return UdonTypeConverters.toUdonInt(0);
    }
    return id;
  }

  /**
   * A confirmation carries only the id, and it can outlive its authority in a seat mailbox.
   * A counter would repeat under the next authority, or under this one once it has lost the
   * state, and neither can know every id issued before, so ids are drawn at random from the
   * positive 31-bit range (0 is "no proposal").
   */
  private drawProposalId(): UdonInt {
    let id = UdonTypeConverters.toUdonInt(
      1 + Math.floor(Math.random() * 2147483646),
    );
    // Never the id issued last here, even if the draw repeats it.
    if (id === this.lastProposalId) id = UdonTypeConverters.toUdonInt(id + 1n);
    this.lastProposalId = id;
    return id;
  }

  /**
   * Publish `draft` as a lobby revision carrying `proposal`'s id and confirmation mask, then bind
   * the proposal to the revision that actually carries them, so non-owners can confirm it and see
   * who already has. A failed publication leaves the open proposal (if any) and the state as they
   * were. The listener runs inside the publication, so the new binding is installed first.
   */
  private publishRematchRevision(
    draft: SyncGameState,
    proposal: RematchProposal,
  ): boolean {
    const previous = this.rematch;
    draft.rematchProposalId = proposal.id;
    draft.rematchConfirmed = proposal.confirmedMask(draft);
    this.rematch = proposal.rebound(
      UdonTypeConverters.toUdonInt(draft.version + 1n),
      draft.lastActionSeq,
    );
    this.publishingRematch = true;
    const ok = this.publishTransition(draft);
    this.publishingRematch = false;
    const bound = this.syncState;
    if (
      !ok ||
      bound.rematchProposalId !== proposal.id ||
      bound.rematchConfirmed !== draft.rematchConfirmed
    ) {
      // A reentrant publication may already have replaced this binding; only undo our own.
      if (!ok) this.rematch = previous;
      else this.rematch = null;
      return false;
    }
    return true;
  }

  /**
   * A seated, connected human confirms proposal `proposalId`. A confirmation for any other (older
   * or never issued) proposal is rejected and records nothing. The confirmation that completes the
   * set publishes the rematch atomically through the normal lobby start path.
   */
  handleRematchConfirm(requesterId: string, proposalId: UdonInt): boolean {
    const proposal = this.liveRematch();
    if (
      proposal === null ||
      proposal.id !== proposalId ||
      !proposal.isParticipant(requesterId) ||
      !this.adapter.getConnectedPlayerIds().includes(requesterId)
    )
      return false;
    if (proposal.isConfirmed(requesterId)) return true;
    const confirmed = proposal.withConfirmation(requesterId);
    const lobby = this.syncState;
    if (!confirmed.complete()) {
      // Publish who has confirmed and re-bind: the revision change must not drop the proposal.
      return this.publishRematchRevision(
        this.requireStateSerializer().forkTransition(lobby),
        confirmed,
      );
    }
    const plan = RematchAssignment.preview(
      lobby,
      proposal.shuffleSeats ? "shuffle" : "keep",
      "random",
      proposal.assignmentSeed,
    );
    const next =
      plan === null ? null : plan.prepareLobby(lobby, proposal.wallSeed);
    if (next === null) return false;

    // Close the proposal while publishing so synchronous observers cannot
    // confirm it again. A refused publication rolls the lobby back.
    this.rematch = null;
    if (this.publishLobbyStart(next)) return true;
    if (this.syncState.version === lobby.version && this.rematch === null) {
      this.rematch = proposal;
      // Match the restored binding against the current authority and roster.
      this.liveRematch();
    }
    return false;
  }

  /** The open rematch proposal, or null (also when it has just been invalidated). */
  getRematchProposal(): RematchProposal | null {
    return this.liveRematch();
  }

  private liveRematch(): RematchProposal | null {
    const proposal = this.rematch;
    if (proposal === null) return null;
    const lobby = this.syncState;
    const connected = this.adapter.getConnectedPlayerIds();
    if (
      lobby.phase !== "lobby" ||
      !this.adapter.isMaster() ||
      this.adapter.getMasterPlayerId() !== proposal.ownerId ||
      this.adapter.getLocalPlayerId() !== proposal.ownerId ||
      !proposal.matches(lobby) ||
      !connected.includes(proposal.ownerId)
    ) {
      this.rematch = null;
      return null;
    }
    for (const pid of proposal.participants)
      if (!connected.includes(pid)) {
        this.rematch = null;
        return null;
      }
    return proposal;
  }

  private publishLobbyStart(newState: SyncGameState): boolean {
    newState.phase = "waiting";
    if (!this.updateAndSync(newState)) return false;

    // 自動的に playing に遷移（同一同期ループでの即時遷移を避ける）
    this.pendingStartPlayingPhase = true;
    this.adapter.scheduleDelayedEvent("StartPlayingPhase", false);

    return true;
  }

  private mapMeldTilesToSync(tileCodes: UdonInt[]): string[] {
    const result: string[] = [];
    for (const code of tileCodes) {
      result.push(this.toSyncTileFormat(code));
    }
    return result;
  }

  /**
   * 手牌から同じ牌を1枚取り除く。取り除けたかを返す。
   *
   * indexOf と splice は穴のない配列でしか使えないので、並べ直した配列で置き換える。
   */
  private removeFromHand(
    slot: SyncPlayerSlot,
    tile: string | undefined,
  ): boolean {
    if (tile === undefined) {
      throw new Error("Tile is missing");
    }
    const rest: string[] = [];
    let removed = false;
    for (const held of slot.hand) {
      // 穴は牌ではないので捨てる。indexOf も穴を飛ばしていた。
      if (held === undefined) {
        continue;
      }
      if (!removed && held === tile) {
        removed = true;
      } else {
        rest.push(held);
      }
    }
    if (removed) {
      slot.hand = rest;
    }
    return removed;
  }

  private scheduleNextTurn(): void {
    if (this.pendingProcessNextTurn || this.publishFailed) return;
    // 同一同期ループでの連鎖処理を避ける
    this.pendingProcessNextTurn = true;
    const current = this.slotAt(this.syncState, Number(this.syncState.current));
    this.adapter.scheduleDelayedEvent("ProcessNextTurn", current.pid === null);
  }

  private startPlayingPhase(): void {
    // フェーズが変更されていないか確認
    if (this.syncState.phase !== "waiting") {
      return;
    }
    const stateSerializer = this.requireStateSerializer();
    const wallService = this.requireWallService();
    const playingState = stateSerializer.forkTransition(this.syncState);
    playingState.phase = "playing";
    playingState.turnStartTime = UdonTypeConverters.numberToUdonLong(
      Date.now(),
    );

    // 壁を作成（シード値を使用）
    const wall = wallService.createForRules(
      SyncRules.resolve(playingState),
      playingState.seed,
    );

    // 各プレイヤーに13枚配る
    for (let i = 0; i < Number(playingState.playerCount); i++) {
      const hand: string[] = [];
      for (const tile of wall.dealHand()) {
        hand.push(stateSerializer.serializeTile(tile));
      }
      this.slotAt(playingState, i).hand = hand;
      this.slotAt(playingState, i).drawnTile = null;
      this.slotAt(playingState, i).furiten = false;
      this.slotAt(playingState, i).riichiFuriten = false;
      this.slotAt(playingState, i).ippatsu = false;
      this.slotAt(playingState, i).doubleRiichi = false;
    }

    // 親にツモ牌を配る
    const dealerDrawn = wall.draw();
    if (dealerDrawn) {
      this.slotAt(playingState, Number(playingState.dealer)).drawnTile =
        stateSerializer.serializeTile(dealerDrawn);
    }

    // 壁情報を同期状態に書き込む
    playingState.liveWallTiles = stateSerializer.serializeTiles(wall.tiles);
    playingState.deadWallTiles = stateSerializer.serializeTiles(wall.deadWall);
    playingState.wallCount = wall.remainingCount;
    playingState.drawIdx = UdonTypeConverters.toUdonInt(
      13 * Number(playingState.playerCount) + 1,
    ); // 配牌13枚×人数 + 親のツモ1枚

    // ドラ表示牌を設定
    const indicators = wall.getVisibleDoraIndicators(
      UdonTypeConverters.toUdonInt(0),
    );
    const indicatorTiles: string[] = [];
    for (const tile of indicators) {
      indicatorTiles.push(stateSerializer.serializeTile(tile));
    }
    playingState.doraIndicators = indicatorTiles;
    playingState.doraCount = UdonTypeConverters.toUdonInt(1);

    // On a refused publish the game stays in "waiting" until the next accepted event; there is
    // no retry here because the same state would be refused again.
    if (!this.updateAndSync(playingState)) return;
    this.processNextTurn();
  }

  /**
   * 指定されたプレイヤーIDがマスタースロットかどうか確認
   */
  private isMasterSlot(playerId: string): boolean {
    for (const slot of this.syncState.slots) {
      if (slot.pid === playerId && slot.master) {
        return true;
      }
    }
    return false;
  }

  /**
   * ゲーム終了処理
   *
   * @param requesterId 終了をリクエストしたプレイヤーID
   * @returns 成功時 true
   */
  handleEndGame(requesterId: string): boolean {
    // マスターのみがゲーム終了可能
    if (
      this.adapter.getLocalPlayerId() !== requesterId &&
      !this.isMasterSlot(requesterId)
    ) {
      return false;
    }

    if (this.syncState.phase !== "ended") {
      return false;
    }

    const next = this.roundResult.resetForNewGame(this.syncState);
    next.seed = this.drawDealSeed(this.syncState.seed);
    return this.updateAndSync(next);
  }

  private drawDealSeed(excluded: UdonInt | null): UdonInt {
    const seed = UdonTypeConverters.toUdonInt(
      Math.floor(Math.random() * 1000000),
    );
    // Standard start consumes the lobby seed; don't redeal the old wall.
    return seed === excluded
      ? UdonTypeConverters.toUdonInt((seed + 1n) % 1000000n)
      : seed;
  }

  /**
   * 表示中の局結果を反映して次の局へ進む（対局が終わったときはロビーへ戻る）
   *
   * @returns 進めた場合 true
   */
  advanceRound(scenarioSeed: UdonInt | null = null): boolean {
    if (this.syncState.phase !== "ended") {
      return false;
    }

    const outcome = this.roundResult.calculate(this.syncState);
    // Explicit scenario seeds stay exact. Only a normally generated seed
    // for a new match excludes the completed wall's seed.
    const nextSeed =
      scenarioSeed ??
      this.drawDealSeed(
        outcome.finalSettlement === null ? null : this.syncState.seed,
      );
    const newState = this.roundResult.applyToNextRound(
      this.syncState,
      outcome,
      nextSeed,
    );
    if (!this.updateAndSync(newState)) return false;

    if (newState.phase === "waiting") {
      this.pendingStartPlayingPhase = true;
      this.adapter.scheduleDelayedEvent("StartPlayingPhase", false);
    }
    return true;
  }

  /**
   * ネットワークイベントを処理
   */
  handleNetworkEvent(event: NetworkEvent, senderId: string): void {
    switch (event.type) {
      case "playerAction": {
        if (event.action !== undefined && event.seq !== undefined) {
          this.processPlayerAction(senderId, event.action, event.seq);
        }
        break;
      }
      case "callResponse": {
        if (event.seq !== undefined)
          this.processCallResponse(senderId, event.action ?? null, event.seq);
        break;
      }
      case "joinRequest": {
        if (event.asPlayer === true) {
          this.handleJoinAsPlayer(senderId, event.slotIndex);
        }
        break;
      }
      case "leaveGame":
        this.handleLeaveGame(senderId);
        break;
      case "setTableMode": {
        if (event.playerCount !== undefined)
          this.handleSetTableMode(senderId, event.playerCount);
        break;
      }
      case "startGame":
        this.handleStartGame(senderId);
        break;
      case "rematchPropose": {
        if (
          event.shuffleSeats !== undefined &&
          event.assignmentSeed !== undefined &&
          event.wallSeed !== undefined
        )
          this.handleRematchPropose(
            senderId,
            event.shuffleSeats,
            event.assignmentSeed,
            event.wallSeed,
          );
        break;
      }
      case "rematchConfirm": {
        if (event.proposalId !== undefined)
          this.handleRematchConfirm(senderId, event.proposalId);
        break;
      }
      case "endGame":
        this.handleEndGame(senderId);
        break;
    }
  }

  /**
   * リソースをクリーンアップ
   */
  dispose(): void {
    // 遅延イベントは Udon 側で取り消せないため、発火時に無視させる
    this.pendingProcessNextTurn = false;
    this.pendingStartPlayingPhase = false;
    this.onStateChangeListener = null;
  }
}
