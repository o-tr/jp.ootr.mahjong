/**
 * OptionButtonRelay
 *
 * オプション選択ボタンをVRChatInputControllerに中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class OptionButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  @SerializeField
  private optionId: string | null = null;

  setOptionId(optionId: string): void {
    this.optionId = optionId;
  }

  /** What a click does; also called by the matrix probe, since a custom event cannot be named like Interact. */
  choose(): void {
    if (this.inputController) {
      this.inputController.handleOptionButton(this.optionId ?? "");
    }
  }

  override Interact(): void {
    this.choose();
  }
}
