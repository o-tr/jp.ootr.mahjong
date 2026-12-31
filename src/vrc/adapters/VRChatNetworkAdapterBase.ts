/**
 * VRChatNetworkAdapterBase
 *
 * VRChat UdonSharp 実装が継承する抽象基底クラス。
 * TypeScript側ではスタブとして使用し、実際の実装はUdonSharp (C#) で行う。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  Networking,
  VRCPlayerApi,
  VRCPlayerApiArray,
} from "@ootr/typeudon/stubs/VRChatTypes";
import type { PackedSyncGameState } from "../utils/SyncableTypes";
import type { VRChatNetworkAdapterBridge } from "./VRChatNetworkAdapterBridge";

/**
 * VRChat用ネットワークアダプタ抽象基底クラス
 *
 * UdonSharp実装が継承すべきメソッドを定義する。
 * TypeScript側ではブリッジを通じてINetworkAdapterとして使用可能。
 */
export type LocalNetworkEventTarget = "Local" | "Owner" | "All";

export abstract class VRChatNetworkAdapterBase extends TypeUdonBehaviour {
  /**
   * 席のメールボックスへ 1 つのイベントを書く。イベントはバージョン付きの数値配列で、送信者は
   * メールボックスの持ち主として受信側で決まる（引数では名乗れない）。
   * 席を使えない（取られている、要求が拒否された）場合は false。
   */
  abstract sendSeatEvent(seat: UdonInt, payload: number[]): boolean;

  /** 席の持ち主と権威の id を、メールボックスの所有権の判断のために伝える。 */
  setSeatOwners(
    _seat0: string,
    _seat1: string,
    _seat2: string,
    _seat3: string,
    _authorityId: string,
  ): void {}

  /**
   * 新しい権威が、席の持ち主でない人が持つ郵便受けを取り戻す。引数は席ごとの持ち主
   * （CPU 席は空文字）。
   */
  reclaimStrayMailboxes(
    _seat0: string,
    _seat1: string,
    _seat2: string,
    _seat3: string,
  ): void {}

  /**
   * 新しい権威が、郵便受けに残っているイベントを 1 件ずつ橋へ渡す
   * （`VRChatNetworkAdapterBridge.replaySeatEvent`）。
   */
  replayMailboxes(): void {}

  /** 権威がメールボックスを取り戻す（拒否した参加要求の後など）。 */
  reclaimMailbox(_seat: UdonInt): void {}

  getUdonPlayers(): (VRCPlayerApi | null)[] {
    // GetPlayers fills a native array; a JS array has holes and cannot stand for it.
    const native = new VRCPlayerApiArray(VRCPlayerApi.GetPlayerCount());
    VRCPlayerApi.GetPlayers(native);
    const players: (VRCPlayerApi | null)[] = [];
    for (let i = 0; i < Number(native.Length); i += 1) {
      players.push(native.Get(UdonTypeConverters.toUdonInt(i)));
    }
    return players;
  }

  /**
   * Whether this client is the authority: the one that holds the game state and validates events.
   * The default is the instance master; adapters bound to a state object answer with its owner.
   */
  isAuthority(): boolean {
    const local = Networking.LocalPlayer;
    return local !== null && local.isMaster;
  }

  /** The player id of the authority, or "" when nobody is known to be. */
  getAuthorityPlayerId(): string {
    const players = this.getUdonPlayers();
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      if (player && player.isMaster) return player.playerId.toString();
    }
    return "";
  }

  /**
   * Whether the role (authority or slave) can only be decided after the network settled. A state
   * object shared with other clients may still be handed over or filled in right after `Start`;
   * an adapter that owns its state alone has nothing to wait for.
   */
  needsSettle(): boolean {
    return false;
  }

  /** Shows a failure on the table. The default only logs; scene-bound adapters override it. */
  showFailure(message: string): void {
    console.error(message);
  }

  // Bridge reference for event delegation
  protected bridge: VRChatNetworkAdapterBridge | null = null;
  protected _lastTransferredPlayerId: string = "";
  protected _lastJoinedPlayerId: string = "";
  protected _lastLeftPlayerId: string = "";

  setBridge(bridge: VRChatNetworkAdapterBridge): void {
    this.bridge = bridge;
  }

  getLastJoinedPlayerId(): string {
    return this._lastJoinedPlayerId;
  }

  getLastLeftPlayerId(): string {
    return this._lastLeftPlayerId;
  }

  getLastTransferredPlayerId(): string {
    return this._lastTransferredPlayerId;
  }

  override OnDeserialization(): void {
    if (this.bridge) {
      this.bridge.HandleDeserialization();
    }
  }

  override OnPlayerJoined(player: VRCPlayerApi): void {
    this._lastJoinedPlayerId = player.playerId.toString();
    if (this.bridge) {
      this.bridge.HandlePlayerJoined();
    }
  }

  override OnPlayerLeft(player: VRCPlayerApi): void {
    this._lastLeftPlayerId = player.playerId.toString();
    if (this.bridge) {
      this.bridge.HandlePlayerLeft();
    }
  }

  override OnOwnershipTransferred(player: VRCPlayerApi): void {
    this._lastTransferredPlayerId = player.playerId.toString();
    if (this.bridge) {
      this.bridge.HandleOwnershipTransferred();
    }
  }

  // ==========================================================================
  // Serialization
  // ==========================================================================

  /**
   * パック済み同期状態を取得
   * @returns 現在のPackedSyncGameState（未設定の場合は空配列）
   */
  abstract getPackedSyncState(): PackedSyncGameState;

  /**
   * パック済み同期状態を設定
   * @param packed - 設定するPackedSyncGameState
   */
  abstract setPackedSyncState(packed: PackedSyncGameState): void;
}
