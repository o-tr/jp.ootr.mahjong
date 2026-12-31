/**
 * LobbyButtonRelay
 *
 * ロビーUIボタンのInteractイベントをVRChatLobbyUIに中継する。
 * buttonType により席選択・ゲーム開始・離脱を区別する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { VRChatLobbyUI } from "../VRChatLobbyUI";

@UdonBehaviour()
export class LobbyButtonRelay extends TypeUdonBehaviour {
  @SerializeField
  private lobbyUI: VRChatLobbyUI | null = null;

  @SerializeField
  private slotIndex: UdonInt = UdonTypeConverters.toUdonInt(0);

  /** "seat" | "start" | "leave" | "three" | "four" | "east" | "east-south"
   *  | "cpu-standard" | "cpu-tsumogiri" | "cpu-defensive"
   *  | "takeover-same" | "takeover-standard" | "takeover-tsumogiri" | "takeover-defensive"
   *  | "solo-random-dealer" | "solo-shuffle"
   *  | "rematch-propose" | "rematch-propose-shuffle" | "rematch-confirm" */
  @SerializeField
  private buttonType: string | null = "seat";

  override Interact(): void {
    if (!this.lobbyUI) return;

    switch (this.buttonType) {
      case "seat":
        this.lobbyUI.handleSeatSelected(this.slotIndex);
        break;
      case "three":
        this.lobbyUI.handleModePressed(3n as UdonInt);
        break;
      case "four":
        this.lobbyUI.handleModePressed(4n as UdonInt);
        break;
      case "east":
        this.lobbyUI.handleMatchLengthPressed(true);
        break;
      case "east-south":
        this.lobbyUI.handleMatchLengthPressed(false);
        break;
      case "cpu-standard":
        this.lobbyUI.handleCpuStylePressed("standard");
        break;
      case "cpu-tsumogiri":
        this.lobbyUI.handleCpuStylePressed("tsumogiri");
        break;
      case "cpu-defensive":
        this.lobbyUI.handleCpuStylePressed("defensive");
        break;
      case "takeover-same":
        this.lobbyUI.handleTakeoverStylePressed(null);
        break;
      case "takeover-standard":
        this.lobbyUI.handleTakeoverStylePressed("standard");
        break;
      case "takeover-tsumogiri":
        this.lobbyUI.handleTakeoverStylePressed("tsumogiri");
        break;
      case "takeover-defensive":
        this.lobbyUI.handleTakeoverStylePressed("defensive");
        break;
      case "start":
        this.lobbyUI.handleStartPressed();
        break;
      case "solo-random-dealer":
        this.lobbyUI.handleSoloRandomDealerPressed();
        break;
      case "solo-shuffle":
        this.lobbyUI.handleSoloShuffledStartPressed();
        break;
      case "rematch-propose":
        this.lobbyUI.handleRematchProposePressed(false);
        break;
      case "rematch-propose-shuffle":
        this.lobbyUI.handleRematchProposePressed(true);
        break;
      case "rematch-confirm":
        this.lobbyUI.handleRematchConfirmPressed();
        break;
      case "leave":
        this.lobbyUI.handleLeavePressed();
        break;
    }
  }
}
