import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { VRChatInputController } from "../VRChatInputController";

/** The same local Interact entry handles desktop clicks and VR controller use. */
@UdonBehaviour()
export class DiscardControlRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  /** 0 = toggle, 1 = confirm, 2 = cancel. Unwired buttons do nothing. */
  @SerializeField
  private operation: UdonInt = -1n as UdonInt;

  override Interact(): void {
    const input = this.inputController;
    if (input === null) return;
    if (this.operation === 0n) input.toggleDiscardConfirmation();
    else if (this.operation === 1n) input.confirmSelectedDiscard();
    else if (this.operation === 2n) input.cancelDiscardSelection();
  }
}
