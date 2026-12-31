import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class HandOrderRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  /** 0 = move left, 1 = move right, 2 = restore automatic order. */
  @SerializeField
  private operation: UdonInt = -1n as UdonInt;

  override Interact(): void {
    const input = this.inputController;
    if (input === null) return;
    if (this.operation === 0n) input.moveSelectedHandTile(false);
    else if (this.operation === 1n) input.moveSelectedHandTile(true);
    else if (this.operation === 2n) input.restoreHandOrder();
  }
}
