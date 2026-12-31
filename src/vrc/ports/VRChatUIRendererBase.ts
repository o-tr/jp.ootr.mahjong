/**
 * VRChatUIRendererBase
 *
 * 3D牌レンダリングとAnimator制御のための抽象基底クラス。
 * VRChat UdonSharp実装が継承すべきメソッドを定義する。
 * TypeScript側ではスタブとして使用し、実際の実装はUdonSharp (C#) で行う。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import type { UdonFloat, UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { PlayerIndex } from "../../core/network/types/PlayerIndex";

// =============================================================================
// 型定義
// =============================================================================

/**
 * Unity GameObject参照
 *
 * UdonSharpでは GameObject への参照を保持するが、
 * TypeScript側では識別子として文字列を使用する。
 */
export type UIElementRef = string;

// =============================================================================
// 抽象基底クラス
// =============================================================================

/**
 * VRChat用UIレンダラー抽象基底クラス
 *
 * UdonSharp実装が継承すべきメソッドを定義する。
 * 既存の IUIRenderer とは異なり、VRChatの3D UI向けに設計されている。
 *
 * 設計原則:
 * - 雀卓中心設計: すべての操作は雀卓の上またはその周辺で完結する
 * - 四面割り当て: 雀卓の四面を各プレイヤー/CPUに割り当て
 * - root position ベース: 各要素の配置は root position からの相対位置で計算
 */
export abstract class VRChatUIRendererBase extends TypeUdonBehaviour {
  // ===========================================================================
  // 牌表示
  // ===========================================================================

  // 牌の一覧は 1 枚ずつの呼び出しで渡す。配列や tuple を別 behaviour の引数に
  // すると、TypeUdon は参照の意味を保ったまま 1 変数で運べないためコンパイルを
  // 拒否する。

  /**
   * 手牌の更新を開始
   *
   * 指定プレイヤーの手牌を count 枚にそろえる。続けて setHandTile を
   * 0 から count - 1 まで呼び出す。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param count - 手牌の枚数
   */
  abstract beginHandTiles(playerIndex: PlayerIndex, count: UdonInt): void;

  /**
   * 手牌の 1 枚を設定
   *
   * 牌は手牌の基準位置から右方向へ等間隔で配置される。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param tileIndex - 牌インデックス（手牌内、ソート済みの順）
   * @param tileCode - 牌コード（例: "1m", "0m", "1z"）。Tile.toString() 形式
   * @param isFaceDown - 裏向きで表示するか（他家の手牌など）
   * @param allowSelection - 自席の牌を選択できるか
   */
  abstract setHandTile(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    tileCode: string,
    isFaceDown: boolean,
    allowSelection: boolean,
  ): void;

  /**
   * 捨て牌の更新を開始
   *
   * 指定プレイヤーの捨て牌を count 枚にそろえる。続けて setDiscardTile を
   * 0 から count - 1 まで呼び出す。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param count - 捨て牌の枚数
   */
  abstract beginDiscardPool(playerIndex: PlayerIndex, count: UdonInt): void;

  /**
   * 捨て牌の 1 枚を設定
   *
   * 6枚並べたら次の行へ改行する。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param tileIndex - 牌インデックス（捨て順）
   * @param tileCode - 牌コード
   * @param yawOffset - Yaw回転（度数）。リーチ宣言牌の横向きに使用
   */
  abstract setDiscardTile(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    tileCode: string,
    yawOffset: UdonFloat,
  ): void;

  /**
   * 副露の更新を開始
   *
   * 指定プレイヤーの副露牌を合計 tileCount 枚にそろえる。続けて addMeldTile を
   * 副露順・牌順に tileCount 回呼び出す。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param tileCount - 全副露の牌の合計枚数
   */
  abstract beginMelds(playerIndex: PlayerIndex, tileCount: UdonInt): void;

  /**
   * 副露の牌を 1 枚追加
   *
   * 副露は基準位置から左方向へ配置される（手牌とは逆）。
   * 鳴き元は牌の向きで表現（標準的な麻雀牌の配置に準拠）。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param tileCode - 牌コード
   * @param isFaceDown - 裏向きで表示するか（暗槓の両端）
   * @param yawOffset - Yaw回転（度数）。鳴いた牌の横向きに使用
   * @param offsetX - 追加のX位置オフセット（加槓の重ね表示に使用）
   * @param offsetY - 追加のY位置オフセット（加槓の重ね表示に使用）
   * @param startsMeld - 副露の先頭の牌かどうか
   */
  abstract addMeldTile(
    playerIndex: PlayerIndex,
    tileCode: string,
    isFaceDown: boolean,
    yawOffset: UdonFloat,
    offsetX: UdonFloat,
    offsetY: UdonFloat,
    startsMeld: boolean,
  ): void;

  /**
   * 個別牌のハイライト状態を設定
   *
   * InputProvider から使用される軽量メソッド。
   * 手牌配列全体の再構築を必要としない。
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param tileIndex - 牌インデックス（手牌内）
   * @param highlighted - ハイライト状態
   */
  abstract setTileHighlight(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    highlighted: boolean,
  ): void;

  // ===========================================================================
  // UI要素制御
  // ===========================================================================

  /**
   * UI要素の表示/非表示を設定
   *
   * @param elementId - UI要素の参照
   * @param visible - 表示状態
   */
  abstract setElementVisible(elementId: UIElementRef, visible: boolean): void;

  /**
   * テキストを更新
   *
   * @param elementId - テキスト要素の参照
   * @param text - 表示する文字列
   */
  abstract updateText(elementId: UIElementRef, text: string): void;

  /**
   * 現在のプレイヤーインジケータを設定
   *
   * 手番プレイヤーを視覚的に示すインジケータを更新する。
   *
   * @param playerIndex - 手番プレイヤーインデックス（0-3）
   */
  abstract setCurrentPlayerIndicator(playerIndex: PlayerIndex): void;

  /**
   * リーチ棒の表示を設定
   *
   * @param playerIndex - プレイヤーインデックス（0-3）
   * @param show - 表示状態
   */
  abstract showRiichiStick(playerIndex: PlayerIndex, show: boolean): void;
}
