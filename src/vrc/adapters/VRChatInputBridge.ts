/**
 * VRChatInputBridge
 *
 * IInputProvider を実装し、VRChatInputProviderBase のイベントをコールバックに変換する。
 * イベント駆動設計（poll不要）で、handle*メソッドが直接コールバックを発火する。
 *
 * 設計方針:
 * - request* メソッドでUI設定を行い、入力待機状態にする
 * - handle* メソッドがイベントを受け取り、即座にコールバックへ通知
 * - cancelPendingRequest で内部状態をクリア
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  copyTurnAction,
  type TurnActionDTO,
} from "@/application/dtos/TurnActionDTO";
import type {
  CallActionContext,
  IInputProvider,
  InputProviderCallbackHandler,
  TurnActionContext,
} from "@/application/ports/IInputProvider";
import {
  AutoPlayPolicy,
  AutoPlaySettings,
} from "@/application/services/AutoPlayPolicy";
import { Tile } from "../../core/domain/value-objects/Tile";
import type { PlayerIndex } from "../../core/network/types/PlayerIndex";
import {
  type ActionSelectEvent,
  VRChatInputProviderBase,
} from "../ports/VRChatInputProviderBase";
import { orderHandCodes } from "../utils/HandOrder";

/**
 * 入力ブリッジの待機状態種別
 */
type PendingRequestType =
  | "none"
  | "turn_action"
  | "call_action"
  | "confirm"
  | "select_option";

/**
 * VRChat入力ブリッジ
 *
 * VRChatInputProviderBase を拡張し、IInputProvider インターフェースを実装する。
 * Orchestrator は IInputProvider として利用し、Udon側は handle* メソッドを呼び出す。
 */
export class VRChatInputBridge
  extends VRChatInputProviderBase
  implements IInputProvider
{
  // ===========================================================================
  // コールバックハンドラ
  // ===========================================================================

  private callbackHandler: InputProviderCallbackHandler | null = null;

  // ===========================================================================
  // 待機状態
  // ===========================================================================

  protected pendingRequestType: PendingRequestType = "none";
  /** The open option chooser picks the tiles of a call, so it can be passed. */
  protected meldChooserOpen = false;

  /**
   * requestSelectOption で渡された options を保持
   * optionId ("opt_0", "opt_1", ...) → TurnActionDTO のマッピング
   */
  private optionMap: Map<string, TurnActionDTO> = new Map();

  /**
   * turnリクエスト時のポン済みの全牌を保持
   */
  private ponTiles: UdonInt[] = [];

  /**
   * turnリクエスト時の可能アクションを保持
   */
  private availableTurnActions: Set<TurnActionDTO["type"]> = new Set();

  /**
   * callリクエスト時のコンテキストを保持
   */
  private callContext: CallActionContext | null = null;

  // ===========================================================================
  // ローカル自動操作
  // ===========================================================================

  private readonly autoPlaySettings = new AutoPlaySettings();
  private readonly autoPlayPolicy = new AutoPlayPolicy();

  /** 応答待ちのturnリクエスト。自動操作の再評価に使い、キャンセルで消える。 */
  private turnContext: TurnActionContext | null = null;

  /** 応答待ちの選択肢に和了（ツモ）が含まれるか。リーチ中の手番はこの形で問われる。 */
  private optionsOfferTsumo = false;

  // ===========================================================================
  // IInputProvider 実装 - コールバック設定
  // ===========================================================================

  /**
   * コールバックハンドラを設定
   */
  setCallbackHandler(handler: InputProviderCallbackHandler): void {
    this.callbackHandler = handler;
  }

  // ===========================================================================
  // IInputProvider 実装 - リクエスト
  // ===========================================================================

  /**
   * ターンアクションをリクエスト
   *
   * UI設定:
   * - setAvailableActions に discard/riichi/tsumo/kan/kita を設定
   * - setTileSelectionEnabled(localPlayerIndex, true) を有効化
   * - setCurrentRequestId で requestId を設定
   * - setSelectableTiles に全手牌と forbiddenDiscards を設定
   */
  requestTurnAction(context: TurnActionContext): void {
    this.cancelPendingRequest();

    this.pendingRequestType = "turn_action";
    this.turnContext = context;
    this.ponTiles = [];
    for (const ponTile of context.ponTiles) {
      if (ponTile === undefined) continue;
      this.ponTiles.push(ponTile);
    }

    // リクエストIDを設定
    this.setCurrentRequestId(context.requestId);

    // 全手牌（レンダリング順）と禁止牌を設定
    // IMPORTANT: selectableTiles はレンダリングされた手牌の順序と一致する必要がある
    const allTileCodes: UdonInt[] = [];
    for (const code of context.handTiles) {
      if (code === undefined) continue;
      allTileCodes.push(code);
    }
    if (context.drawnTile !== null) {
      allTileCodes.push(context.drawnTile);
    }
    this.setSelectableTiles(
      orderHandCodes(allTileCodes),
      context.forbiddenDiscards,
    );

    // 利用可能なアクションを設定
    const actions: TurnActionDTO["type"][] = ["discard"];
    if (context.canRiichi) actions.push("riichi");
    if (context.canTsumo) actions.push("tsumo");
    if (context.canKan) actions.push("kan");
    if (context.canKita) actions.push("kita");
    if (context.canAbort === true) actions.push("abort");

    this.availableTurnActions.clear();
    for (const action of actions) {
      this.availableTurnActions.add(action);
    }
    this.setAvailableActions(actions);

    // 牌選択を有効化
    this.setTileSelectionEnabled(this.localPlayerIndex, true);

    this.armAutoPlay();
  }

  /**
   * コールアクションをリクエスト
   *
   * UI設定:
   * - setAvailableActions に pon/chi/kan/ron を設定
   * - pass は専用UIボタンで onCallActionSelected(null) を発火
   */
  requestCallAction(context: CallActionContext): void {
    this.cancelPendingRequest();

    this.pendingRequestType = "call_action";
    this.callContext = context;

    const actions: TurnActionDTO["type"][] = [];
    if (context.canPon) actions.push("pon");
    if (context.canChi) actions.push("chi");
    if (context.canKan) actions.push("kan");
    if (context.canRon) actions.push("ron");

    this.setAvailableActions(actions);

    this.armAutoPlay();
  }

  /**
   * 確認をリクエスト
   *
   * UI設定:
   * - setConfirmPrompt(message) を表示し、handleConfirmButton で結果を受け取る
   */
  requestConfirm(message: string): void {
    this.beginConfirmRequest();
    this.setConfirmPrompt(message);
  }

  requestRonConfirm(_tile: UdonInt, message: string): void {
    this.requestConfirm(message);
  }

  protected beginConfirmRequest(): void {
    this.cancelPendingRequest();
    this.pendingRequestType = "confirm";
  }

  /**
   * オプション選択をリクエスト
   *
   * optionId = "opt_" + index で ID を発行し setOptionCandidates に渡す。
   * optionId を TurnActionDTO に逆引きして onOptionSelected を呼ぶ。
   */
  requestSelectOption(
    _message: string,
    options: Array<{ label: string; value: TurnActionDTO }>,
  ): void {
    this.cancelPendingRequest();

    this.pendingRequestType = "select_option";
    this.optionMap.clear();
    this.optionsOfferTsumo = false;
    let callTiles = options.length > 0;
    for (const option of options) {
      const action = option.value;
      if (
        (action.type !== "chi" &&
          action.type !== "pon" &&
          action.type !== "kan") ||
        action.meldTiles === undefined
      )
        callTiles = false;
    }
    this.meldChooserOpen = callTiles;

    const candidates: Array<{ id: string; label: string }> = [];
    for (let i = 0; i < options.length; i++) {
      const optionId = `opt_${i}`;
      const option = options[i];
      if (option === undefined) continue;
      this.optionMap.set(optionId, option.value);
      if (option.value.type === "tsumo") this.optionsOfferTsumo = true;
      candidates.push({ id: optionId, label: option.label });
    }

    this.setOptionCandidates(candidates);

    this.armAutoPlay();
  }

  /**
   * 保留中のリクエストをキャンセル
   *
   * UI を無効化し、内部の option マップと待機状態をクリア。
   * clearSelectedTile() を呼び出して選択状態をクリア。
   */
  cancelPendingRequest(): void {
    this.pendingRequestType = "none";
    this.optionMap.clear();
    this.availableTurnActions.clear();
    this.callContext = null;
    this.turnContext = null;
    this.optionsOfferTsumo = false;
    this.meldChooserOpen = false;

    // UI無効化
    this.setTileSelectionEnabled(this.localPlayerIndex, false);
    this.setAvailableActions([]);

    // 選択状態クリア
    this.clearSelectedTile();

    // 保留イベントクリア
    this.clearPendingEvents();

    // Note: currentRequestId はデバッグ/ログ目的で保持される
  }

  // ===========================================================================
  // ローカル自動操作の設定
  // 設定変更は応答待ちのリクエストにも効く。リクエストが替わればその時点の
  // 設定で改めて評価され、キャンセルされたリクエストには何も送らない。
  // ===========================================================================

  setAutoWin(enabled: boolean): void {
    this.autoPlaySettings.autoWin = enabled;
    this.armAutoPlay();
  }

  setSkipCalls(enabled: boolean): void {
    this.autoPlaySettings.skipCalls = enabled;
    this.armAutoPlay();
  }

  setAutoTsumogiri(enabled: boolean): void {
    this.autoPlaySettings.autoTsumogiri = enabled;
    this.armAutoPlay();
  }

  setRiichiAutoDiscard(enabled: boolean): void {
    this.autoPlaySettings.riichiAutoDiscard = enabled;
    this.armAutoPlay();
  }

  /**
   * 自動操作が答える見込みなら、次のフレームに答えを送る予約をする。
   *
   * behaviour 間の呼び出しは、呼び出し先が実行中の間に自分へ戻る循環を作れない。
   * request* は受け取り側の呼び出しの中で実行されるので、その中で答えを返さずに
   * 予約だけして、HandleAutoPlay というイベントの入口から答える。
   */
  private armAutoPlay(): void {
    if (this.pendingRequestType === "turn_action") {
      const context = this.turnContext;
      if (context === null) return;
      if (!this.autoPlayPolicy.decideTurn(this.autoPlaySettings, context).act)
        return;
    } else if (this.pendingRequestType === "call_action") {
      const context = this.callContext;
      if (context === null) return;
      if (!this.autoPlayPolicy.decideCall(this.autoPlaySettings, context).act)
        return;
    } else if (this.pendingRequestType === "select_option") {
      if (!this.autoPlaySettings.autoWin || !this.optionsOfferTsumo) return;
    } else {
      return;
    }
    this.SendCustomEventDelayedFrames(
      "HandleAutoPlay",
      UdonTypeConverters.toUdonInt(1),
    );
  }

  /**
   * 予約された自動操作。予約から今までに設定やリクエストが変わっていても、
   * その時点の設定と待機中のリクエストで改めて評価するので、取り消された
   * リクエストや切られたスイッチには何も送らない。
   *
   * 答えは手動入力と同じコールバックに、リクエスト自身のIDを付けて渡す。
   * 合法性の検証と古いリクエストの棄却は受け取り側の通常経路が行う。
   */
  HandleAutoPlay(): void {
    if (this.pendingRequestType === "turn_action") {
      const context = this.turnContext;
      if (context === null) return;
      const decision = this.autoPlayPolicy.decideTurn(
        this.autoPlaySettings,
        context,
      );
      if (!decision.act) return;
      this.cancelPendingRequest();
      // The literals stay in the argument position, as in handleCallActionEvent.
      if (decision.kind === "tsumo") {
        this.callbackHandler?.onTurnActionSelected(
          { type: "tsumo" },
          context.requestId,
        );
      } else if (decision.kind === "discard" && context.drawnTile !== null) {
        this.callbackHandler?.onTurnActionSelected(
          context.handTiles.includes(context.drawnTile)
            ? {
                type: "discard",
                targetTile: context.drawnTile,
                discardDrawn: true,
              }
            : { type: "discard", targetTile: context.drawnTile },
          context.requestId,
        );
      }
    } else if (this.pendingRequestType === "select_option") {
      if (!this.autoPlaySettings.autoWin || !this.optionsOfferTsumo) return;
      this.cancelPendingRequest();
      this.callbackHandler?.onOptionSelected({ type: "tsumo" });
    } else if (this.pendingRequestType === "call_action") {
      const context = this.callContext;
      if (context === null) return;
      const decision = this.autoPlayPolicy.decideCall(
        this.autoPlaySettings,
        context,
      );
      if (!decision.act) return;
      this.cancelPendingRequest();
      if (decision.kind === "ron") {
        this.callbackHandler?.onCallActionSelected({
          type: "ron",
          targetTile: context.discardedTile,
        });
      } else {
        this.callbackHandler?.onCallActionSelected(null);
      }
    }
  }

  // ===========================================================================
  // イベントハンドラのオーバーライド（コールバック発火）
  // コールバック内で次の入力要求が同期的に届くため、古い要求の解除は通知より前に行う。
  // ===========================================================================

  /**
   * 牌インタラクトハンドラ（オーバーライド）
   *
   * 基底クラスの処理を呼び出した後、TileSelectEvent を処理してコールバックを発火。
   */
  override handleTileInteract(tileIndex: UdonInt): void {
    // A first click can preview any tile. Reject an ineligible held copy on
    // the second click before the base consumes the selection.
    if (
      this.pendingRequestType === "turn_action" &&
      tileIndex >= 0n &&
      tileIndex === this.selectedTileIndex &&
      Number(tileIndex) < this.selectableTiles.length
    ) {
      const code = this.selectableTiles[Number(tileIndex)];
      if (code !== undefined && !this.allowsDiscardSlot(tileIndex, code))
        return;
    }
    // 基底クラスの処理（選択状態管理 + イベント生成）
    super.handleTileInteract(tileIndex);

    // イベントをconsumeしてコールバック発火
    const event = this.consumeTileSelected();
    if (event.source !== "none" && this.pendingRequestType === "turn_action") {
      // The base also updates the renderer. Keep the consumed-event check at
      // the callback boundary instead of relying on the earlier preview check.
      if (!this.allowsDiscardSlot(event.tileIndex, event.tileCode)) return;
      const drawn = this.ambiguousDiscardSource(
        event.tileIndex,
        event.tileCode,
      );
      const action: TurnActionDTO = {
        type: "discard",
        targetTile: event.tileCode,
      };
      if (drawn !== undefined) action.discardDrawn = drawn;
      this.cancelPendingRequest();
      this.callbackHandler?.onTurnActionSelected(action, event.requestId);
    }
  }

  /**
   * アクションボタンハンドラ（オーバーライド）
   *
   * 基底クラスの処理を呼び出した後、ActionSelectEvent を処理してコールバックを発火。
   */
  override handleActionButton(actionType: TurnActionDTO["type"]): void {
    // 基底クラスの処理（イベント生成）
    super.handleActionButton(actionType);

    // イベントをconsumeしてコールバック発火
    const event = this.consumeActionSelected();
    if (event.source === "none") return;

    // Validate we're in an expected state before processing
    if (this.pendingRequestType === "turn_action") {
      this.handleTurnActionEvent(event);
    } else if (this.pendingRequestType === "call_action") {
      this.handleCallActionEvent(event);
    } else {
      // Event was from a previous request that's no longer valid
      console.debug(
        `[VRChatInputBridge] Ignoring action event: unexpected pendingRequestType=${this.pendingRequestType}`,
      );
    }
  }

  /**
   * 確認ボタンハンドラ（オーバーライド）
   *
   * 基底クラスの処理を呼び出した後、ConfirmEvent を処理してコールバックを発火。
   */
  override handleConfirmButton(result: boolean): void {
    // 基底クラスの処理（イベント生成）
    super.handleConfirmButton(result);

    // イベントをconsumeしてコールバック発火
    const event = this.consumeConfirmResult();
    if (event.source !== "none" && this.pendingRequestType === "confirm") {
      this.cancelPendingRequest();
      this.callbackHandler?.onConfirmResult(event.result);
    }
  }

  /**
   * オプション選択ボタンハンドラ（オーバーライド）
   *
   * 基底クラスの処理を呼び出した後、OptionSelectEvent を処理してコールバックを発火。
   */
  override handleOptionButton(optionId: string): void {
    // 基底クラスの処理（イベント生成）
    super.handleOptionButton(optionId);

    // イベントをconsumeしてコールバック発火
    const event = this.consumeOptionSelected();
    if (
      event.source !== "none" &&
      this.pendingRequestType === "select_option"
    ) {
      const action = this.optionMap.get(event.optionId);
      if (action) {
        this.cancelPendingRequest();
        this.callbackHandler?.onOptionSelected(copyTurnAction(action));
      }
    }
  }

  /**
   * パスボタンハンドラ
   *
   * call_action 待機時、または鳴きの牌を選ぶ画面でパス（スキップ）が
   * 選択された場合に呼び出す。
   */
  handlePassButton(): void {
    if (this.pendingRequestType === "call_action" || this.meldChooserOpen) {
      this.cancelPendingRequest();
      this.callbackHandler?.onCallActionSelected(null);
    }
  }

  // ===========================================================================
  // 内部ヘルパー
  // ===========================================================================

  /**
   * ターンアクションイベントを処理
   */
  /** Identical held copies are not a legal discard while the hand is locked. */
  protected allowsDiscardSlot(index: UdonInt, tile: UdonInt): boolean {
    return (
      this.turnContext?.isRiichi !== true ||
      this.ambiguousDiscardSource(index, tile) !== false
    );
  }

  /** Within exact equal tile codes the last displayed copy represents the draw. */
  private ambiguousDiscardSource(
    index: UdonInt,
    tile: UdonInt,
  ): boolean | undefined {
    const context = this.turnContext;
    if (
      context === null ||
      context.drawnTile !== tile ||
      !context.handTiles.includes(tile)
    )
      return undefined;
    for (let i = Number(index) + 1; i < this.selectableTiles.length; i++) {
      if (this.selectableTiles[i] === tile) return false;
    }
    return true;
  }

  private handleTurnActionEvent(event: ActionSelectEvent): void {
    if (!this.availableTurnActions.has(event.actionType)) {
      return; // 利用不可のアクション
    }

    const action: TurnActionDTO = {
      type: event.actionType,
    };

    // 打牌、リーチ、カンの場合は選択中の牌を使用
    if (
      (event.actionType === "discard" ||
        event.actionType === "riichi" ||
        event.actionType === "kan") &&
      this.selectedTileIndex !== null &&
      this.selectedTileIndex >= 0n &&
      Number(this.selectedTileIndex) < this.selectableTiles.length
    ) {
      action.targetTile = this.selectableTiles[Number(this.selectedTileIndex)];
      if (event.actionType !== "kan" && action.targetTile !== undefined) {
        if (!this.allowsDiscardSlot(this.selectedTileIndex, action.targetTile))
          return;
        const drawn = this.ambiguousDiscardSource(
          this.selectedTileIndex,
          action.targetTile,
        );
        if (drawn !== undefined) action.discardDrawn = drawn;
      }
    }

    if (event.actionType === "riichi") {
      // Without a tile the authority would choose the wait for the player.
      if (action.targetTile === undefined) return;
      // The authority may treat an invalid declaration as an ordinary
      // discard. Leave the current offer and focus intact instead.
      const context = this.turnContext;
      if (context !== null) {
        const choices = context.riichiDiscards;
        if (choices !== undefined && !choices.includes(action.targetTile))
          return;
      }
    }

    if (event.actionType === "kan") {
      // マスターは4枚の meldTiles が無いと手牌から牌を除去しない
      if (action.targetTile === undefined) return;
      const kanTiles = this.collectKanTiles(action.targetTile);
      if (kanTiles === null) return;
      action.meldTiles = kanTiles;
    } else if (event.actionType === "kita") {
      // 北抜きは手牌（ツモ牌を含む）の北1枚を対象にする
      const northCode = Tile.parse("4z").code;
      let found = false;
      for (const code of this.selectableTiles) {
        if (code === northCode) {
          found = true;
          break;
        }
      }
      if (!found) return;
      action.targetTile = northCode;
    }

    this.cancelPendingRequest();
    this.callbackHandler?.onTurnActionSelected(
      copyTurnAction(action),
      event.requestId,
    );
  }

  /**
   * 槓に使う4枚を集める
   *
   * 手牌に同種牌が4枚あれば暗槓としてその4枚、ポンがある種類なら加槓として
   * ポンの牌に選択牌を加えた4枚（手牌から除かれるのは選択牌の1枚のみ）。
   * どちらでもなければ槓できないので null。
   */
  private collectKanTiles(target: UdonInt): UdonInt[] | null {
    const kind = Tile.fromCode(target).kind;
    const tiles: UdonInt[] = [];
    for (const code of this.selectableTiles) {
      if (tiles.length < 4 && Tile.fromCode(code).kind === kind) {
        tiles.push(code);
      }
    }
    if (tiles.length === 4) return tiles;

    // 加槓はポンの3枚に選択牌を加える（赤牌を含むポンの牌を保つ）
    const ponKindTiles: UdonInt[] = [];
    for (const ponTile of this.ponTiles) {
      if (Tile.fromCode(ponTile).kind === kind) ponKindTiles.push(ponTile);
    }
    if (ponKindTiles.length === 0) return null;
    ponKindTiles.push(target);
    return ponKindTiles;
  }

  /**
   * コールアクションイベントを処理
   */
  private handleCallActionEvent(event: ActionSelectEvent): void {
    const callContext = this.callContext;
    if (callContext === null) return;

    // アクション種別の可否チェック
    const actionType = event.actionType;
    let allowed = false;
    switch (actionType) {
      case "pon":
        allowed = callContext.canPon;
        break;
      case "chi":
        allowed = callContext.canChi;
        break;
      case "kan":
        allowed = callContext.canKan;
        break;
      case "ron":
        allowed = callContext.canRon;
        break;
    }

    if (!allowed) return;

    const targetTile = callContext.discardedTile;
    this.cancelPendingRequest();
    // The literal stays in the argument position: the receiver keeps the record, and
    // TypeUdon hands a record to another behaviour for keeping only when it can see that
    // nobody else holds it. A local variable here throws in Unity.
    this.callbackHandler?.onCallActionSelected({
      type: actionType,
      targetTile,
    });
  }

  // ===========================================================================
  // 抽象メソッド実装（UI制御 - スタブ）
  // ===========================================================================
  // 注: これらはUdonSharp側で実装されるため、ブリッジでは最小限の実装または
  // 委譲パターンを使用する。ここではスタブとして例外をスロー。

  setTileSelectionEnabled(_playerIndex: PlayerIndex, _enabled: boolean): void {
    // UI制御はUdonSharp側で実装
    // ブリッジ単体テスト時はこのまま無視
  }

  setAvailableActions(_actions: TurnActionDTO["type"][]): void {
    // UI制御はUdonSharp側で実装
  }

  setConfirmPrompt(_message: string): void {
    // UI制御はUdonSharp側で実装
  }

  setOptionCandidates(_options: Array<{ id: string; label: string }>): void {
    // UI制御はUdonSharp側で実装
  }
}
