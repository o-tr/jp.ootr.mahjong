/**
 * ResultConfirmationFlag
 *
 * 結果パネルの確認状態を席ごとに持つ。席に座ったプレイヤーだけがこの
 * オブジェクトのオーナーになり、同期変数を書けるのもオーナーだけ。
 * Udon のネットワークイベントは送信者を運ばないため、パネルのオーナーが
 * イベントを受けて席の確認を記録する形では、改造クライアントが他の席の
 * 確認を送れてしまう。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
  UdonSynced,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  Networking,
  type VRCPlayerApi,
} from "@ootr/typeudon/stubs/VRChatTypes";
import type { VRChatResultDisplay } from "./VRChatResultDisplay";

@UdonBehaviour({ syncMode: "Manual" })
export class ResultConfirmationFlag extends TypeUdonBehaviour {
  @SerializeField
  private resultDisplay: VRChatResultDisplay | null = null;

  // 最後に確認した結果の id。どの結果の確認かを持つので、結果ごとに
  // 消す必要がない。-1 は一度も確認していない状態。
  @UdonSynced()
  private confirmedResultId: UdonInt = UdonTypeConverters.toUdonInt(-1);

  // この席に座っているプレイヤーの id(ロビーの席割り当て)。空は空席。
  private seatPlayerId = "";

  setSeatPlayerId(playerId: string): void {
    this.seatPlayerId = playerId;
  }

  /**
   * オーナー権の移譲を、この席に座っているプレイヤーが自分に対して求めた
   * ときだけ許可する。改造クライアントが他の席の確認を書けないようにする。
   */
  override OnOwnershipRequest(
    requestingPlayer: VRCPlayerApi,
    requestedOwner: VRCPlayerApi,
  ): boolean {
    if (this.seatPlayerId === "") return false;
    return (
      `${requestingPlayer.playerId}` === this.seatPlayerId &&
      `${requestedOwner.playerId}` === this.seatPlayerId
    );
  }

  /** この席に座った自分がオーナーになる。 */
  claim(): void {
    const player = Networking.LocalPlayer;
    if (player === null) return;
    Networking.SetOwner(player, this.gameObject);
  }

  /** この席の確認として、結果 `resultId` を確認済みにする。 */
  confirm(resultId: UdonInt): void {
    // 席の割り当てがオーナーに届く前の要求は拒否されうるので、確認の時点で
    // もう一度オーナー権を求める
    if (!Networking.IsOwner(this.gameObject)) this.claim();
    if (!Networking.IsOwner(this.gameObject)) return;
    this.confirmedResultId = resultId;
    this.RequestSerialization();
  }

  isConfirmed(resultId: UdonInt): boolean {
    return this.confirmedResultId === resultId;
  }

  override OnDeserialization(): void {
    if (this.resultDisplay) this.resultDisplay.refreshConfirmation();
  }
}
