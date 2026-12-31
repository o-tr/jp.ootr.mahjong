/**
 * ConfirmButtonRelay
 *
 * 確認ボタンをVRChatInputControllerに中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class ConfirmButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  @SerializeField
  private result: boolean = false;

  override Interact(): void {
    if (this.inputController) {
      this.inputController.handleConfirmButton(this.result);
    }
  }
}
