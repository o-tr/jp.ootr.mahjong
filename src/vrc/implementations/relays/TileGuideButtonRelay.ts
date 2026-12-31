import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatTileRenderer } from "../VRChatTileRenderer";

@UdonBehaviour()
export class TileGuideButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private tileRenderer: VRChatTileRenderer | null = null;

  override Interact(): void {
    if (this.tileRenderer !== null) this.tileRenderer.toggleTileGuides();
  }
}
