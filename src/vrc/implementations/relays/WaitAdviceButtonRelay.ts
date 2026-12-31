import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatInputController } from "../VRChatInputController";

/** Local presentation only: no action identifier and no network event. */
@UdonBehaviour()
export class WaitAdviceButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  override Interact(): void {
    const controller = this.inputController;
    if (controller !== null) controller.toggleWaitAdvice();
  }
}
