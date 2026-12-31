/**
 * ResultContinueButtonRelay
 *
 * 結果パネルの「次へ」ボタンを VRChatResultDisplay に中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatResultDisplay } from "../VRChatResultDisplay";

@UdonBehaviour()
export class ResultContinueButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private resultDisplay: VRChatResultDisplay | null = null;

  override Interact(): void {
    if (this.resultDisplay) {
      this.resultDisplay.handleLocalContinue();
    }
  }
}
