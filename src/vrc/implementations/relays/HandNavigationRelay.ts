import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { VRChatInputController } from "../VRChatInputController";

/** Physical buttons only: no global input binding or polling. */
@UdonBehaviour()
export class HandNavigationRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  /** 0 = toggle, 1 = previous, 2 = next, 3 = commit. */
  @SerializeField
  private operation: UdonInt = -1n as UdonInt;

  override Interact(): void {
    const input = this.inputController;
    if (input === null) return;
    if (this.operation === 0n) input.toggleNavigation();
    else if (this.operation === 1n) input.moveNavigation(false);
    else if (this.operation === 2n) input.moveNavigation(true);
    else if (this.operation === 3n) input.commitNavigation();
  }
}
