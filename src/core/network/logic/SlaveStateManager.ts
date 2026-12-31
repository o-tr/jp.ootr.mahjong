/**
 * スレーブ状態マネージャー
 *
 * マスターから受信した同期状態の管理を行う。スレーブは以下の責務を持つ:
 * - マスターから受信した同期状態の管理
 * - ローカル表示用の状態変換
 * - プレイヤーアクションのマスターへの送信
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { DiscardStateDTO } from "../../application/dtos/DiscardStateDTO";
import type { GameStateDTO } from "../../application/dtos/GameStateDTO";
import { PlayerStateDTO } from "../../application/dtos/PlayerStateDTO";
import type { TurnActionDTO } from "../../application/dtos/TurnActionDTO";
import { MahjongConstants } from "../../config/mahjong";
import type { INetworkAdapter } from "../adapters/INetworkAdapter";
import type { ManagerStateChangedListener } from "../types/NetworkAdapterListeners";
import { actionEvent } from "../types/NetworkEvent";
import {
  type SyncGameState,
  type SyncPlayerSlot,
  SyncRules,
} from "../types/SyncState";
import { presentMelds } from "../utils/presentMelds";
import {
  StateSerializer,
  type StateSerializerPort,
} from "../utils/StateSerializer";
import { ActionDeadline } from "./ActionDeadline";

/**
 * スレーブ状態マネージャー
 */
export class SlaveStateManager {
  private localState: SyncGameState | null = null;
  /** 権威が替わった直後。次の状態をバージョンに関わらず受け入れる */
  private acceptNextState = false;
  private readonly adapter: INetworkAdapter;
  private readonly localPlayerId: string;
  private readonly allowTableModeSwitch: boolean;
  private stateSerializer: StateSerializerPort | null = null;

  /** 状態変更時のコールバック */
  private onStateChangedListener: ManagerStateChangedListener | null = null;

  /** 次のアクションシーケンス番号 */
  private nextActionSeq: UdonInt = UdonTypeConverters.toUdonInt(1);

  private requireStateSerializer(): StateSerializerPort {
    if (!this.stateSerializer) {
      throw new Error("StateSerializerService is not initialized");
    }
    return this.stateSerializer;
  }

  constructor(
    adapter: INetworkAdapter,
    deps?: { stateSerializer?: StateSerializerPort },
    allowTableModeSwitch = false,
  ) {
    this.adapter = adapter;
    this.allowTableModeSwitch = allowTableModeSwitch;
    this.localPlayerId = adapter.getLocalPlayerId();
    // Nested ifs instead of `?.`/`??`: conditional expressions cannot run while
    // an object is being built.
    let stateSerializer: StateSerializerPort | null = null;
    if (deps !== undefined) {
      if (deps.stateSerializer !== undefined) {
        stateSerializer = deps.stateSerializer;
      }
    }
    this.stateSerializer = stateSerializer;

    // 同期状態変更の購読は呼び出し側が一度だけ行い、handleSyncStateChanged へ渡す。
    // アダプタのリスナーは登録解除できないため、作り直すたびに登録すると増え続ける。
    // 既存の状態の取得（requestSync）も、呼び出し側がこのマネージャーを保持してから行う。
    // 同期的に通知するアダプタでは、コンストラクタの中で呼ぶと保持前の通知を取りこぼす
  }

  getAcceptedVersion(): UdonInt | null {
    return this.localState?.version ?? null;
  }

  private leastRemaining = -1;

  /** Only an observation of this accepted prompt survives a role change. */
  observedRemainingMs(snapshot: SyncGameState): number {
    const local = this.localState;
    if (
      local === null ||
      local.lastActionSeq !== snapshot.lastActionSeq ||
      local.current !== snapshot.current ||
      !this.hasLocalActionClock(
        snapshot.version,
        Number(snapshot.turnStartTime),
      )
    )
      return -1;
    return this.leastRemaining;
  }

  hasLocalActionClock(version: UdonInt, startMs: number): boolean {
    const state = this.localState;
    return (
      state !== null &&
      state.clock !== null &&
      state.phase === "playing" &&
      state.version === version &&
      Number(state.turnStartTime) === startMs
    );
  }

  getLocalActionRemainingMs(version: UdonInt, startMs: number): number {
    const state = this.localState;
    if (state === null || !this.hasLocalActionClock(version, startMs))
      return -1;
    const remaining = ActionDeadline.latch(
      this.leastRemaining,
      ActionDeadline.remainingForStateMs(state, this.adapter.serverTimeMs()),
    );
    if (remaining >= 0) this.leastRemaining = remaining;
    return remaining;
  }

  getSyncState(): SyncGameState | null {
    const state = this.localState;
    return state === null
      ? null
      : this.requireStateSerializer().cloneSyncGameState(state);
  }

  findSeatIndex(playerId: string): UdonInt | null {
    const state = this.localState;
    return state === null
      ? null
      : StateSerializer.findSeatIndex(state, playerId);
  }

  isTurnFor(playerId: string): boolean {
    const state = this.localState;
    return state !== null && StateSerializer.isTurnFor(state, playerId);
  }

  /**
   * 権威が替わった。新しい権威は自分より 1 つ遅れた状態から公開しうるので、
   * 次に届く状態はバージョンに関わらず受け入れる。`latest` は権威の交代より先に
   * 届いて弾かれた状態（あれば）で、あればその場で取り込む。
   */
  followNewAuthority(latest: SyncGameState | null): void {
    if (
      latest !== null &&
      (this.localState === null ||
        !this.samePublication(latest, this.localState) ||
        this.acceptsConfigurationChange(latest, this.localState))
    ) {
      this.acceptNextState = true;
      this.handleSyncStateChanged(latest);
      return;
    }
    this.acceptNextState = true;
  }

  /**
   * A version number alone does not identify a state: a new authority that was
   * one state behind publishes its own under the number this client holds. Its
   * sequence, turn or seats then differ. Seat names are left out, since they are
   * filled in locally.
   */
  private samePublication(a: SyncGameState, b: SyncGameState): boolean {
    if (
      a.version !== b.version ||
      a.lastActionSeq !== b.lastActionSeq ||
      a.phase !== b.phase ||
      a.current !== b.current ||
      a.round !== b.round ||
      (a.clock !== null && a.turnStartTime !== b.turnStartTime) ||
      a.slots.length !== b.slots.length
    )
      return false;
    for (let i = 0; i < a.slots.length; i += 1) {
      if (
        a.slots[i]?.pid !== b.slots[i]?.pid ||
        a.clock?.reserveMs[i] !== b.clock?.reserveMs[i]
      )
        return false;
    }
    return true;
  }

  /**
   * 状態変更時のコールバックを設定
   */
  onStateChanged(listener: ManagerStateChangedListener): void {
    this.onStateChangedListener = listener;
  }

  /**
   * 同期状態変更を処理
   */
  handleSyncStateChanged(state: SyncGameState): void {
    // バージョンチェック: 古い状態は無視。権威が替わった直後の最初の状態は例外で、
    // 昇格したクライアントが 1 つ遅れた状態から始めても、他の全員が追従する
    if (
      !this.acceptNextState &&
      this.localState &&
      state.version <= this.localState.version
    ) {
      return;
    }
    // A fixed table keeps its configured match. A switchable table consumes the
    // authority’s canonical mode even when intermediate lobby states were coalesced.
    if (!SyncRules.isValid(state)) return;
    if (
      this.localState !== null &&
      !SyncRules.sameMatch(state, this.localState) &&
      !this.acceptsConfigurationChange(state, this.localState)
    )
      return;
    this.acceptNextState = false;

    // 状態を更新
    const cloned = this.requireStateSerializer().cloneSyncGameState(state);
    if (
      this.localState === null ||
      this.localState.phase !== cloned.phase ||
      this.localState.current !== cloned.current ||
      this.localState.lastActionSeq !== cloned.lastActionSeq ||
      this.localState.turnStartTime !== cloned.turnStartTime
    )
      this.leastRemaining = -1;
    this.localState = cloned;

    // シーケンス番号を同期
    this.nextActionSeq = UdonTypeConverters.toUdonInt(state.lastActionSeq + 1n);

    // コールバックを呼び出し
    const listener = this.onStateChangedListener;
    if (listener !== null)
      listener.onSyncStateChanged(
        this.requireStateSerializer().cloneSyncGameState(cloned),
      );
  }

  private acceptsConfigurationChange(
    next: SyncGameState,
    previous: SyncGameState,
  ): boolean {
    return (
      this.allowTableModeSwitch &&
      (SyncRules.isTableModeChange(next, previous) ||
        SyncRules.isLobbyMatchLengthChange(next, previous))
    );
  }

  /**
   * 席名だけを取り込む。バージョンは進めず、受信済みの状態の他の値は触らない
   */
  applySeatNames(state: SyncGameState): void {
    const local = this.localState;
    if (!local || local.version !== state.version) {
      return;
    }
    this.localState = StateSerializer.withSeatNames(local, state);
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
   * アクションをマスターに送信
   */
  sendAction(action: TurnActionDTO): void {
    // Not advanced here: only a published state moves the sequence, so a refused send
    // does not leave this client numbering ahead of the authority.
    this.adapter.sendEventToMaster(
      actionEvent("playerAction", action, this.nextActionSeq),
    );
  }

  /**
   * プレイヤーとして参加リクエストを送信
   */
  requestJoinAsPlayer(slotIndex?: UdonInt): void {
    this.adapter.sendEventToMaster({
      type: "joinRequest",
      asPlayer: true,
      slotIndex,
    });
  }

  /**
   * ゲーム離脱リクエストを送信
   */
  requestLeaveGame(): void {
    this.adapter.sendEventToMaster({
      type: "leaveGame",
    });
  }

  /**
   * ゲーム開始リクエストを送信
   */
  requestStartGame(): void {
    this.adapter.sendEventToMaster({
      type: "startGame",
    });
  }

  /**
   * The rematch proposal the owner published with the lobby revision this client holds, or 0.
   * Confirm it with requestRematchConfirm; the master decides whether it is still live.
   */
  getOpenRematchProposalId(): UdonInt {
    const state = this.localState;
    if (!state || state.phase !== "lobby")
      return UdonTypeConverters.toUdonInt(0);
    return state.rematchProposalId;
  }

  /** Confirm rematch proposal `proposalId`. The sender is the transport's, never this payload's. */
  requestRematchConfirm(proposalId: UdonInt): void {
    this.adapter.sendEventToMaster({ type: "rematchConfirm", proposalId });
  }

  /**
   * ゲーム終了リクエストを送信
   */
  requestEndGame(): void {
    this.adapter.sendEventToMaster({
      type: "endGame",
    });
  }

  /**
   * 自分のスロットを取得
   */
  getMySlot(): SyncPlayerSlot | null {
    if (!this.localState) {
      return null;
    }

    for (const slot of this.localState.slots) {
      if (slot.pid === this.localPlayerId) {
        return slot;
      }
    }

    return null; // 観戦者
  }

  /**
   * 自分のスロットインデックスを取得
   */
  getMySlotIndex(): UdonInt | null {
    const state = this.localState;
    if (!state) {
      return null;
    }

    let index = 0;
    for (const slot of state.slots) {
      if (slot.pid === this.localPlayerId) {
        return UdonTypeConverters.toUdonInt(index);
      }
      index += 1;
    }

    return null; // 観戦者
  }

  /**
   * 自分のターンかどうかを確認
   */
  isMyTurn(): boolean {
    const state = this.localState;
    if (!state || state.phase !== "playing") {
      return false;
    }

    const mySlotIndex = this.getMySlotIndex();
    return (
      mySlotIndex !== null && Number(mySlotIndex) === Number(state.current)
    );
  }

  /**
   * 自分が観戦者かどうかを確認
   */
  isObserver(): boolean {
    return this.getMySlotIndex() === null;
  }

  /**
   * 空きCPUスロットがあるかどうかを確認
   */
  hasAvailableSlot(): boolean {
    if (!this.localState) {
      return false;
    }

    for (const slot of this.localState.slots) {
      if (slot.pid === null) {
        return true;
      }
    }
    return false;
  }

  /**
   * SyncGameState から GameStateDTO に変換（ローカル表示用）
   */
  toGameStateDTO(): GameStateDTO | null {
    if (!this.localState) {
      return null;
    }

    return this.createGameStateDTO(this.localState);
  }

  /**
   * SyncGameState から GameStateDTO を作成
   */
  private createGameStateDTO(state: SyncGameState): GameStateDTO {
    const mySlotIndex = this.getMySlotIndex();
    const stateSerializer = this.requireStateSerializer();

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
          // 振聴は終局後も本人だけに見せる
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
    const offset = MahjongConstants.relativeSeatOffset(
      Number(playerIndex),
      Number(state.dealer),
      Number(state.playerCount),
    );
    const wind = MahjongConstants.windAtOffset(offset);
    if (wind === undefined) {
      throw new Error(`Invalid seat offset: ${offset}`);
    }
    return wind;
  }

  /**
   * 同期をリクエスト
   */
  requestSync(): void {
    this.adapter.requestSync();
  }

  /**
   * リソースをクリーンアップ
   */
  dispose(): void {
    this.onStateChangedListener = null;
    this.localState = null;
  }
}
