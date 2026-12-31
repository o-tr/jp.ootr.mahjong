import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { NetworkUIBootstrap } from "../NetworkUIBootstrap";

/** Local presentation only: no action identifier and no network event. */
@UdonBehaviour()
export class LocalLanguageButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private bootstrap: NetworkUIBootstrap | null = null;

  override Interact(): void {
    const controller = this.bootstrap;
    if (controller !== null) controller.toggleLanguage();
  }
}
