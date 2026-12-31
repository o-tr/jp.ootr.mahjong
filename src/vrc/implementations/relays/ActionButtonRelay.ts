/**
 * ActionButtonRelay
 *
 * アクションボタンのInteractイベントをVRChatInputControllerに中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { TurnActionDTO } from "../../../core/application/dtos/TurnActionDTO";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class ActionButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  @SerializeField
  private actionType: TurnActionDTO["type"] = "discard";

  override Interact(): void {
    if (this.inputController) {
      this.inputController.handleActionButton(this.actionType);
    }
  }
}
