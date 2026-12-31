import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { VRChatGameRenderer } from "../VRChatGameRenderer";

/** A local display switch; never submit an action or modify the tile colliders. */
@UdonBehaviour()
export class TileReadingButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private gameRenderer: VRChatGameRenderer | null = null;

  /** Leave off on the visibility button. A second button controls size only. */
  @SerializeField
  private toggleSize = false;

  override Interact(): void {
    if (this.gameRenderer === null) return;
    if (this.toggleSize) this.gameRenderer.toggleLargeTileReadings();
    else this.gameRenderer.toggleTileReadings();
  }
}
