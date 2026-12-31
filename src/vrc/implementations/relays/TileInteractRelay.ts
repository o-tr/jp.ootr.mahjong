/**
 * TileInteractRelay
 *
 * 牌GameObjectのInteractイベントをVRChatInputControllerに中継する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { VRChatInputController } from "../VRChatInputController";

@UdonBehaviour()
export class TileInteractRelay extends TypeUdonBehaviour {
  @SerializeField
  private inputController: VRChatInputController | null = null;

  @SerializeField
  private tileIndex: UdonInt = UdonTypeConverters.toUdonInt(0);

  setTileIndex(index: UdonInt): void {
    this.tileIndex = index;
  }

  override Interact(): void {
    if (this.inputController) {
      this.inputController.handleTileInteract(this.tileIndex);
    }
  }
}
