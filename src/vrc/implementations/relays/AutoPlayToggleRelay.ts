/**
 * AutoPlayToggleRelay
 *
 * 自動操作スイッチ（自動和了・鳴きスキップ・自動ツモ切り・リーチ後自動打牌）の
 * トグルボタンを VRChatInputController に中継する。スイッチはローカルの設定で、
 * 同期されない。1つのボタンが1つのスイッチを受け持ち、Interact のたびに入れ替わる。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { GameObject } from "@ootr/typeudon/stubs/UnityTypes";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class AutoPlayToggleRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  /** 0=自動和了, 1=鳴きスキップ, 2=自動ツモ切り, 3=リーチ後自動打牌 */
  @SerializeField
  private setting: UdonInt = 0n as UdonInt;

  /** 入のときだけ表示する印。なくてもよい。 */
  @SerializeField
  private onIndicator: GameObject | null = null;

  private enabled = false;

  override Interact(): void {
    const controller = this.inputController;
    if (controller === null) return;
    this.enabled = !this.enabled;
    if (this.setting === 0n) controller.setAutoWin(this.enabled);
    else if (this.setting === 1n) controller.setSkipCalls(this.enabled);
    else if (this.setting === 2n) controller.setAutoTsumogiri(this.enabled);
    else if (this.setting === 3n) controller.setRiichiAutoDiscard(this.enabled);
    else return;
    const indicator = this.onIndicator;
    if (indicator !== null) indicator.SetActive(this.enabled);
  }
}
