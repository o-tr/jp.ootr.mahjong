/**
 * PassButtonRelay
 *
 * 鳴きパスボタンのInteractイベントをVRChatInputControllerに中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class PassButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  override Interact(): void {
    if (this.inputController) {
      this.inputController.handlePassButton();
    }
  }
}
