/**
 * VRChatInputProviderBase
 *
 * GameObjectインタラクトとCanvas UI入力のためのイベント/状態取得型基底クラス。
 * VRChat UdonSharp実装が継承すべきメソッドを定義する。
 * TypeScript側ではスタブとして使用し、実際の実装はUdonSharp (C#) で行う。
 *
 * 設計原則:
 * - イベント駆動: poll()は使用せず、OnInteract/OnClick等から直接ハンドラを呼び出す
 * - consume パターン: イベントを読み取ると同時にクリアする
 * - 2回インタラクト確認方式: VR精密操作対応のため、選択→確認の2段階操作
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { TurnActionDTO } from "@/application/dtos/TurnActionDTO";
import { PlayerIndex } from "../../core/network/types/PlayerIndex";
import type { VRChatUIRendererBase } from "./VRChatUIRendererBase";

// =============================================================================
// 型定義
// =============================================================================

/**
 * VRChat入力ソース種別
 *
 * UdonSharpでの入力イベントの発生元を識別する。
 */
export type VRChatInputSource =
  | "none"
  | "interact"
  | "canvas_button"
  | "canvas_toggle"
  | "pickup"
  | "station";

/**
 * 牌選択イベント
 *
 * プレイヤーが牌を選択・打牌した際に発生するイベント。
 * 2回インタラクト確認方式により、選択状態から再インタラクトで発火する。
 */
export type TileSelectEvent = {
  /** 牌インデックス（手牌内の位置） */
  tileIndex: UdonInt;
  /** 牌コード（TileCode: 0-36） */
  tileCode: UdonInt;
  /** 入力ソース */
  source: VRChatInputSource;
  /** マスターからのリクエストID（turn検証用） */
  requestId: UdonInt;
};

/**
 * アクション選択イベント
 *
 * プレイヤーがアクションボタン（リーチ、ツモ、ポン等）を押した際に発生。
 */
export type ActionSelectEvent = {
  /** アクション種別 */
  actionType: TurnActionDTO["type"];
  /** 入力ソース */
  source: VRChatInputSource;
  /** マスターからのリクエストID（turn検証用） */
  requestId: UdonInt;
};

/**
 * 確認イベント
 *
 * Yes/No確認ダイアログへの応答。
 */
export type ConfirmEvent = {
  /** 確認結果（true=Yes, false=No） */
  result: boolean;
  /** 入力ソース */
  source: VRChatInputSource;
};

/**
 * オプション選択イベント
 *
 * 選択肢リスト（鳴きの組み合わせ等）からの選択。
 */
export type OptionSelectEvent = {
  /** 選択されたオプションID */
  optionId: string;
  /** 入力ソース */
  source: VRChatInputSource;
};

// =============================================================================
// 抽象基底クラス
// =============================================================================

/**
 * VRChat用入力プロバイダー抽象基底クラス
 *
 * UdonSharp実装が継承すべきメソッドを定義する。
 * 既存の IInputProvider とは別系統で、VRChatのイベント駆動モデルに適合。
 *
 * 設計パターン:
 * - consume: イベントを読み取り、同時にクリアする（単発イベント処理用）
 */
export abstract class VRChatInputProviderBase extends TypeUdonBehaviour {
  // ===========================================================================
  // 内部状態
  // ===========================================================================

  /**
   * UIRendererへの参照
   *
   * 選択状態変更時にハイライト更新を行うために使用。
   */
  protected renderer: VRChatUIRendererBase | null = null;

  /**
   * ローカルプレイヤーの座席インデックス（0-3）
   */
  protected localPlayerIndex = PlayerIndex.East;

  /**
   * 現在選択中の牌インデックス
   *
   * null = 未選択状態
   */
  protected selectedTileIndex: UdonInt = UdonTypeConverters.toUdonInt(-1);

  private readonly noTileIndex: UdonInt = UdonTypeConverters.toUdonInt(-1);
  private readonly emptyTileSelectEvent: TileSelectEvent = {
    tileIndex: UdonTypeConverters.toUdonInt(-1),
    tileCode: UdonTypeConverters.toUdonInt(-1),
    source: "none",
    requestId: UdonTypeConverters.toUdonInt(-1),
  };
  private readonly emptyActionSelectEvent: ActionSelectEvent = {
    actionType: "draw",
    source: "none",
    requestId: UdonTypeConverters.toUdonInt(-1),
  };
  private readonly emptyConfirmEvent: ConfirmEvent = {
    result: false,
    source: "none",
  };
  private readonly emptyOptionSelectEvent: OptionSelectEvent = {
    optionId: "",
    source: "none",
  };

  /**
   * 手牌の牌コード配列（レンダリング順に一致）
   *
   * tileIndex → tileCode のマッピングに使用。
   * setSelectableTiles() で設定される。
   *
   * IMPORTANT: この配列はレンダリングされた手牌の順序と一致する必要がある。
   * handleTileInteract() の tileIndex はこの配列のインデックスとして使用される。
   */
  protected selectableTiles: UdonInt[] = [];

  /**
   * 打牌禁止牌のTileCode一覧
   *
   * forbiddenDiscards（食い替え等）を格納。
   * handleTileInteract() で選択可能性の検証に使用される。
   *
   * フラグ配列を TileCode で添字付けする形にしないのは、typeudon が
   * フィールドの配列への添字書き込みの範囲を証明できないため。
   */
  protected forbiddenTiles: UdonInt[] = [];

  /**
   * 現在のturnリクエストID
   *
   * マスターから渡され、TileSelectEvent/ActionSelectEventに付与される。
   */
  protected currentRequestId = UdonTypeConverters.toUdonInt(0);

  // 内部イベントバッファ
  protected pendingTileSelect: TileSelectEvent = this.emptyTileSelectEvent;
  protected pendingActionSelect: ActionSelectEvent =
    this.emptyActionSelectEvent;
  protected pendingConfirm: ConfirmEvent = this.emptyConfirmEvent;
  protected pendingOptionSelect: OptionSelectEvent =
    this.emptyOptionSelectEvent;

  // ===========================================================================
  // 初期化
  // ===========================================================================

  /**
   * UIRendererへの参照を設定
   *
   * 選択状態変更時にsetTileHighlight()を呼び出すために必要。
   */
  setRenderer(renderer: VRChatUIRendererBase): void {
    this.renderer = renderer;
  }

  /**
   * ローカルプレイヤーの座席インデックスを設定
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   */
  setLocalPlayerIndex(playerIndex: PlayerIndex): void {
    this.localPlayerIndex = playerIndex;
  }

  // ===========================================================================
  // 選択状態操作
  // ===========================================================================

  /**
   * 選択状態を設定
   *
   * 選択状態が変更された場合、renderer.setTileHighlight()を呼び出して
   * 視覚フィードバック（浮き上がり + 色変更）を更新する。
   *
   * @param index - 牌インデックス（未選択の場合は内部の無効インデックス）
   */
  setSelectedTile(index: UdonInt): void {
    const prevIndex = this.selectedTileIndex;

    // 変更なしの場合は早期リターン
    if (prevIndex === index) {
      return;
    }

    // 旧選択を解除
    if (prevIndex !== this.noTileIndex && this.renderer !== null) {
      this.renderer.setTileHighlight(this.localPlayerIndex, prevIndex, false);
    }

    // 新選択を設定
    this.selectedTileIndex = index;

    if (index !== this.noTileIndex && this.renderer !== null) {
      this.renderer.setTileHighlight(this.localPlayerIndex, index, true);
    } else if (index !== this.noTileIndex && this.renderer === null) {
      console.warn(
        "[VRChatInputProviderBase] Renderer not set - tile highlight will not be visible. Call setRenderer() first.",
      );
    }
  }

  /**
   * 選択状態を解除
   */
  clearSelectedTile(): void {
    this.setSelectedTile(this.noTileIndex);
  }

  /**
   * 選択状態を取得
   *
   * @returns 選択中の牌インデックス（無効インデックスの場合は未選択）
   */
  getSelectedTile(): UdonInt {
    return this.selectedTileIndex;
  }

  // ===========================================================================
  // 状態取得（consume = 読み取り＋クリア）
  // ===========================================================================

  /**
   * 牌選択イベントを消費（読み取り + クリア）
   */
  consumeTileSelected(): TileSelectEvent {
    const event = this.pendingTileSelect;
    this.pendingTileSelect = this.emptyTileSelectEvent;
    return event;
  }

  /**
   * アクション選択イベントを消費
   */
  consumeActionSelected(): ActionSelectEvent {
    const event = this.pendingActionSelect;
    this.pendingActionSelect = this.emptyActionSelectEvent;
    return event;
  }

  /**
   * 確認結果イベントを消費
   */
  consumeConfirmResult(): ConfirmEvent {
    const event = this.pendingConfirm;
    this.pendingConfirm = this.emptyConfirmEvent;
    return event;
  }

  /**
   * オプション選択イベントを消費
   */
  consumeOptionSelected(): OptionSelectEvent {
    const event = this.pendingOptionSelect;
    this.pendingOptionSelect = this.emptyOptionSelectEvent;
    return event;
  }

  // ===========================================================================
  // UI制御（実装は派生クラスで行う）
  // ===========================================================================

  /**
   * 牌選択の有効/無効を設定
   *
   * @param playerIndex - プレイヤーインデックス
   * @param enabled - 有効状態
   */
  abstract setTileSelectionEnabled(
    playerIndex: PlayerIndex,
    enabled: boolean,
  ): void;

  /**
   * 利用可能なアクションを設定
   *
   * 該当するアクションボタンを表示/非表示にする。
   *
   * @param actions - 利用可能なアクション種別の配列
   */
  abstract setAvailableActions(actions: TurnActionDTO["type"][]): void;

  /**
   * 選択可能な牌を設定
   *
   * tileIndex → tileCode のマッピングに使用。
   * forbiddenDiscards を除いた牌のみを渡す。
   *
   * @param tileCodes - 選択可能な牌コードの配列
   */
  /**
   * 手牌配列と禁止牌を設定する
   *
   * @param tileCodes - 手牌の牌コード配列（drawnTile含む、レンダリング順）
   * @param forbiddenDiscards - 打牌禁止牌の配列（食い替え等）
   */
  setSelectableTiles(
    tileCodes: UdonInt[],
    forbiddenDiscards: UdonInt[] = [],
  ): void {
    this.selectableTiles = tileCodes;
    this.forbiddenTiles = [];
    for (const code of forbiddenDiscards) {
      if (code === undefined) continue;
      this.forbiddenTiles.push(code);
    }
  }

  /**
   * 確認プロンプトを設定
   *
   * Yes/Noボタンと共にメッセージを表示する。
   *
   * @param message - 確認メッセージ
   */
  abstract setConfirmPrompt(message: string): void;

  /**
   * 選択肢候補を設定
   *
   * 鳴きの組み合わせ選択等に使用。
   *
   * @param options - 選択肢の配列（id と label）
   */
  abstract setOptionCandidates(
    options: Array<{ id: string; label: string }>,
  ): void;

  /**
   * 現在のturnリクエストIDを設定
   *
   * マスターから渡され、イベントに付与される。
   * turn アクションのみでリクエストID検証を行う。
   *
   * @param requestId - リクエストID
   */
  setCurrentRequestId(requestId: UdonInt): void {
    this.currentRequestId = requestId;
  }

  // ===========================================================================
  // イベントハンドラ（Udonから直接呼び出し、poll不要）
  // ===========================================================================

  /**
   * 牌インタラクトハンドラ
   *
   * OnInteract から呼び出される。2回インタラクト確認方式:
   * - 未選択時: tileIndex を選択状態に（視覚フィードバック: 浮き上がり + 色変更）
   * - 同じ牌を再インタラクト: 打牌処理を発火（TileSelectEvent を生成）
   * - 別の牌をインタラクト: 選択を切り替え（旧選択解除 → 新選択）
   *
   * @param tileIndex - インタラクトされた牌のインデックス
   */
  handleTileInteract(tileIndex: UdonInt): void {
    // Early return if selectableTiles is not initialized
    if (this.selectableTiles.length === 0) {
      // Debug log for UdonSharp implementers to diagnose issues
      console.warn(
        "[VRChatInputProviderBase] Tile interaction ignored: selectableTiles is empty. " +
          "Ensure requestTurnAction() was called before tile interaction.",
      );
      return;
    }

    // 選択可能範囲外の牌は無視
    if (tileIndex < 0n || Number(tileIndex) >= this.selectableTiles.length) {
      console.warn(
        `[VRChatInputProviderBase] Tile interaction ignored: index ${tileIndex} out of bounds [0, ${this.selectableTiles.length})`,
      );
      return;
    }

    const tileCode = this.selectableTiles[Number(tileIndex)];
    // The range check above already excludes this for every index, so the
    // branch never runs. It is not dropped because typeudon does not carry the
    // bound from that check to the element read and otherwise
    // refuses to store the element in pendingTileSelect.
    if (tileCode === undefined) {
      return;
    }

    // 禁止牌はハイライトのみ許可（打牌不可）
    let isForbidden = false;
    for (let i = 0; i < this.forbiddenTiles.length; i += 1) {
      if (this.forbiddenTiles[i] === tileCode) {
        isForbidden = true;
      }
    }

    if (this.selectedTileIndex === tileIndex) {
      // 同じ牌を再インタラクト
      if (isForbidden) {
        // 禁止牌の場合は打牌できない旨をログ
        console.warn(
          `[VRChatInputProviderBase] Cannot discard forbidden tile (code=${tileCode})`,
        );
        return;
      }
      // 打牌処理を発火
      this.pendingTileSelect = {
        tileIndex,
        tileCode,
        source: "interact",
        requestId: this.currentRequestId,
      };
      // 選択状態をクリア
      this.clearSelectedTile();
    } else {
      // 未選択または別の牌: 選択を切り替え（禁止牌でもハイライト可能）
      this.setSelectedTile(tileIndex);
    }
  }

  /**
   * アクションボタンハンドラ
   *
   * OnClick から呼び出される。
   *
   * @param actionType - 選択されたアクション種別
   */
  handleActionButton(actionType: TurnActionDTO["type"]): void {
    this.pendingActionSelect = {
      actionType,
      source: "canvas_button",
      requestId: this.currentRequestId,
    };
  }

  /**
   * 確認ボタンハンドラ
   *
   * OnClick から呼び出される。
   *
   * @param result - 確認結果（true=Yes, false=No）
   */
  handleConfirmButton(result: boolean): void {
    this.pendingConfirm = {
      result,
      source: "canvas_button",
    };
  }

  /**
   * オプション選択ボタンハンドラ
   *
   * OnClick から呼び出される。
   *
   * @param optionId - 選択されたオプションID
   */
  handleOptionButton(optionId: string): void {
    this.pendingOptionSelect = {
      optionId,
      source: "canvas_button",
    };
  }

  // ===========================================================================
  // 状態リセット
  // ===========================================================================

  /**
   * すべての保留イベントをクリア
   *
   * 状態変更時などに古い入力を無効化するために使用。
   */
  clearPendingEvents(): void {
    this.pendingTileSelect = this.emptyTileSelectEvent;
    this.pendingActionSelect = this.emptyActionSelectEvent;
    this.pendingConfirm = this.emptyConfirmEvent;
    this.pendingOptionSelect = this.emptyOptionSelectEvent;
    this.clearSelectedTile();
  }
}
