/**
 * VRChatLobbyUI
 *
 * テーブル横の立ちパネルでシート選択・ゲーム開始を行うロビーUI。
 * SyncGameState の lobby フェーズで表示され、席の埋まり具合を表示する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  type GameObject,
  type TextMeshProUGUI,
  Time,
} from "@ootr/typeudon/stubs/UnityTypes";
import {
  Networking,
  Utilities,
  VRCPlayerApi,
} from "@ootr/typeudon/stubs/VRChatTypes";
import type { NetworkGameOrchestrator } from "../../core/application/orchestrators/NetworkGameOrchestrator";
import { GameLength } from "../../core/domain/value-objects/GameLength";
import type { LobbyRules, LobbyView } from "../../core/network/types/LobbyView";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import type { SyncCpuStyle } from "../../core/network/types/SyncState";
import {
  type LobbyStatus,
  lobbyCpuStyleLabel,
  lobbyPresetLabel,
  lobbyRematchPendingLabel,
  lobbyStatusLabel,
  lobbyWindLabel,
} from "../localization/LobbyLabels";

@UdonBehaviour()
export class VRChatLobbyUI extends TypeUdonBehaviour {
  // ---------------------------------------------------------------------------
  // Serialized Fields
  // ---------------------------------------------------------------------------

  @SerializeField
  private lobbyRoot: GameObject | null = null;

  @SerializeField
  private seatButtonTexts: (TextMeshProUGUI | null)[] = [];

  /** Optional manual-seat controls; roster text is rendered independently. */
  @SerializeField
  private seatButtons: (GameObject | null)[] = [];

  @SerializeField
  private startButton: GameObject | null = null;

  @SerializeField
  private leaveButton: GameObject | null = null;

  @SerializeField
  private lobbyStatusText: TextMeshProUGUI | null = null;

  @SerializeField
  private playerCountText: TextMeshProUGUI | null = null;

  @SerializeField
  private ruleSummaryText: TextMeshProUGUI | null = null;

  @SerializeField
  private modeControls: GameObject | null = null;

  /** Optional individual control in switchable playtest scenes. */
  @SerializeField
  private threeSeatModeButton: GameObject | null = null;

  @SerializeField
  private fourthSeatButton: GameObject | null = null;

  /** Optional (owner only): propose a rematch keeping the seats. Unassigned in older scenes. */
  @SerializeField
  private rematchProposeButton: GameObject | null = null;

  /** Optional (owner only): propose a rematch with shuffled seats. */
  @SerializeField
  private rematchProposeShuffleButton: GameObject | null = null;

  /** Optional (seated non-owner humans): confirm the open rematch proposal. */
  @SerializeField
  private rematchConfirmButton: GameObject | null = null;

  @SerializeField
  private orchestrator: NetworkGameOrchestrator | null = null;

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  private localJoined = false;
  private readonly openSeats: boolean[] = [false, false, false, false];
  private pendingSeat = -1;
  private pendingUntil = 0;
  private rematchOpen = false;
  /** The local seat's bit is set in the synced confirmation set. */
  private rematchConfirmedLocal = false;
  private rematchPendingCount = 0;
  private rematchPendingNames = "";

  // Only the public display values are needed to repaint after a local language change.
  private english = false;
  private seatCount = 0;
  private readonly seatNames: string[] = ["", "", "", ""];
  private status: LobbyStatus = "cpu";
  private preset: LobbyRules | null = null;
  private length = GameLength.Hanchan;
  private takeoverStyle: SyncCpuStyle | null = null;
  private cpuStyle: SyncCpuStyle = "standard";
  private startPoints = 0n as UdonInt;

  // ---------------------------------------------------------------------------
  // Public methods
  // ---------------------------------------------------------------------------

  setLobbyLanguage(english: boolean): void {
    if (english === this.english) return;
    this.english = english;
    if (this.seatCount > 0) this.renderLabels();
  }

  usesEnglishLobbyLabels(): boolean {
    return this.english;
  }

  updateLobbyState(view: LobbyView): void {
    this.seatCount = view.seats.length;
    const localPlayerId = this.getLocalPlayerId();
    const manual = this.usesManualSeating();
    let playerCount = 0;
    let localJoined = false;
    let localSeat = -1;

    for (let i = 0; i < view.seats.length; i++) {
      const slot = view.seats[i];
      if (slot === undefined) continue;
      this.openSeats[i] = slot.pid === null;
      if (slot.pid !== null) {
        playerCount++;
        if (this.pendingSeat === i) this.pendingSeat = -1;
        this.seatNames[i] = this.resolveSeatName(slot.pid, slot.name);
        if (slot.pid === localPlayerId) {
          localJoined = true;
          localSeat = i;
        }
      } else {
        this.seatNames[i] = "CPU";
      }
    }

    this.setLocalSeated(localJoined);

    // Seat eligibility follows the authoritative roster, not a scene object.
    const four = this.seatCount === Number(PlayerCount.Four);
    if (!four) {
      this.openSeats[3] = false;
      this.setSeatText(3n as UdonInt, "");
      if (this.pendingSeat >= this.seatCount) this.pendingSeat = -1;
    }
    // Older playtest scenes own only the fourth seat's mode visibility.
    const fourth = this.seatButtons[3];
    if (
      this.fourthSeatButton !== null &&
      (!manual || fourth === undefined || fourth === null)
    )
      this.fourthSeatButton.SetActive(four);
    if (manual) {
      for (let i = 0; i < this.seatButtons.length; i++) {
        const button = this.seatButtons[i];
        if (button !== undefined && button !== null)
          button.SetActive(this.canSelectManualSeat(i, localPlayerId !== null));
      }
    }
    // The authority refuses to drop an occupied North seat.
    const northOccupied = four && !this.openSeats[3];
    const three = this.threeSeatModeButton;
    if (three !== null) three.SetActive(!northOccupied);
    const controls = this.modeControls;
    if (controls !== null) {
      controls.SetActive(
        view.open && (localJoined || (playerCount === 0 && this.isAuthority())),
      );
    }

    // プレイヤー数テキスト
    if (this.playerCountText) {
      this.playerCountText.text = `${playerCount}/${view.seats.length}`;
    }

    if (this.ruleSummaryText) {
      this.preset = view.rules;
      this.length = view.matchLength;
      this.cpuStyle = view.cpuStyle;
      this.takeoverStyle = view.takeoverStyle;
      this.startPoints = view.startingPoints;
    }

    if (this.lobbyStatusText) {
      if (controls !== null && view.open && northOccupied && localJoined) {
        this.status = "northOccupied";
      } else if (
        view.open &&
        manual &&
        !localJoined &&
        playerCount < view.seats.length
      ) {
        this.status = "choose";
      } else if (playerCount === view.seats.length) {
        this.status = "full";
      } else {
        this.status = view.open ? "cpu" : "join";
      }
    }

    // The proposal id is published with the lobby revision; 0 means none.
    this.rematchOpen = view.open && view.rematchProposalId > 0n;
    const owner = this.isAuthority();
    this.updateRematchConfirmations(view, localSeat);
    if (this.rematchOpen && localJoined) {
      if (owner) this.status = "rematchWaiting";
      else if (this.rematchConfirmedLocal) this.status = "rematchConfirmed";
      else this.status = "rematchOpen";
    }

    this.renderLabels();
    this.updateRematchButtons(view.open, localJoined, playerCount);

    const startButton = this.startButton;
    if (startButton) {
      const allowed =
        view.open &&
        (manual ? localJoined : this.isAuthority() && playerCount > 0);
      startButton.SetActive(allowed);
    }
  }

  private usesManualSeating(): boolean {
    const orchestrator = this.orchestrator;
    if (orchestrator === null) {
      console.error("[VRChatLobbyUI] orchestrator is not assigned");
      return false;
    }
    return orchestrator.usesManualSeating();
  }

  /** Leave is separate from the lobby panel in manual scenes, also during play. */
  setLocalSeated(seated: boolean): void {
    this.localJoined = seated;
    if (seated) this.pendingSeat = -1;
    if (this.leaveButton) {
      this.leaveButton.SetActive(
        seated && (this.usesManualSeating() || !this.isAuthority()),
      );
    }
  }

  isLocalSeated(): boolean {
    return this.localJoined;
  }

  /** A navigation hint, never a seat grant. A dropped request cannot trap the player. */
  isLocalJoinPending(): boolean {
    return (
      this.pendingSeat >= 0 && Time.realtimeSinceStartup < this.pendingUntil
    );
  }

  handleSeatSelected(slotIndex: UdonInt): void {
    const orchestrator = this.orchestrator;
    if (this.localJoined || !orchestrator) return;
    if (orchestrator.usesManualSeating()) {
      const index = Number(slotIndex);
      if (!this.canSelectManualSeat(index, this.getLocalPlayerId() !== null))
        return;
      // Set before dispatch: a local authority processes the request synchronously.
      this.pendingSeat = index;
      this.pendingUntil = Time.realtimeSinceStartup + 8;
    }
    orchestrator.requestJoinAsPlayer(slotIndex);
  }

  private canSelectManualSeat(index: number, hasLocalPlayer: boolean): boolean {
    return (
      hasLocalPlayer &&
      !this.localJoined &&
      index >= 0 &&
      index < 4 &&
      index < this.seatCount &&
      this.openSeats[index] === true
    );
  }

  handleModePressed(count: UdonInt): void {
    if (this.orchestrator) this.orchestrator.requestTableMode(count);
  }

  /** Optional owner-local action; the accepted state supplies the preset label. */
  handleMatchLengthPressed(eastOnly: boolean): void {
    if (this.orchestrator) this.orchestrator.requestLobbyMatchLength(eastOnly);
  }

  /** Optional owner-local action; the accepted state supplies the CPU label. */
  handleTakeoverStylePressed(style: SyncCpuStyle | null): void {
    if (this.orchestrator) this.orchestrator.requestLobbyTakeoverStyle(style);
  }

  handleCpuStylePressed(cpuStyle: SyncCpuStyle): void {
    if (this.orchestrator) this.orchestrator.requestLobbyCpuStyle(cpuStyle);
  }

  handleStartPressed(): void {
    if (this.orchestrator) {
      this.orchestrator.requestStartGame();
    }
  }

  /** Optional lobby button: keep seats, randomly choose the initial dealer. */
  handleSoloRandomDealerPressed(): void {
    if (this.localJoined && this.isAuthority() && this.orchestrator)
      this.orchestrator.requestSoloRematch(false);
  }

  /** Optional lobby button: shuffle seats and randomly choose the initial dealer. */
  handleSoloShuffledStartPressed(): void {
    if (this.localJoined && this.isAuthority() && this.orchestrator)
      this.orchestrator.requestSoloRematch(true);
  }

  /** Optional owner button: ask the seated humans to confirm a rematch. */
  handleRematchProposePressed(shuffleSeats: boolean): void {
    if (this.isAuthority() && this.orchestrator)
      this.orchestrator.requestRematchPropose(shuffleSeats);
  }

  /** Optional button for a seated non-owner human while a proposal is open. */
  handleRematchConfirmPressed(): void {
    if (
      this.localJoined &&
      this.rematchOpen &&
      !this.rematchConfirmedLocal &&
      !this.isAuthority() &&
      this.orchestrator
    )
      this.orchestrator.requestRematchConfirm();
  }

  handleLeavePressed(): void {
    const orchestrator = this.orchestrator;
    if (!orchestrator) return;
    if (!orchestrator.usesManualSeating()) {
      if (this.isAuthority()) return;
    } else if (!this.localJoined) return;
    orchestrator.requestLeaveGame();
  }

  show(): void {
    if (this.lobbyRoot) {
      this.lobbyRoot.SetActive(true);
    }
  }

  hide(): void {
    this.pendingSeat = -1;
    if (this.lobbyRoot) {
      this.lobbyRoot.SetActive(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Absent scene objects are tolerated; each button follows the authoritative lobby only. */
  private updateRematchButtons(
    lobby: boolean,
    localJoined: boolean,
    playerCount: number,
  ): void {
    const owner = this.isAuthority();
    const propose = lobby && owner && playerCount >= 2;
    if (this.rematchProposeButton !== null)
      this.rematchProposeButton.SetActive(propose);
    if (this.rematchProposeShuffleButton !== null)
      this.rematchProposeShuffleButton.SetActive(propose);
    if (this.rematchConfirmButton !== null)
      this.rematchConfirmButton.SetActive(
        this.rematchOpen &&
          localJoined &&
          !owner &&
          !this.rematchConfirmedLocal,
      );
  }

  /**
   * Reads the synced confirmation seat mask (bit i = slot i). Only meaningful while a proposal
   * is open; a stale mask after an owner change is cleared by the next publication.
   */
  private updateRematchConfirmations(view: LobbyView, localSeat: number): void {
    this.rematchConfirmedLocal = false;
    this.rematchPendingCount = 0;
    this.rematchPendingNames = "";
    if (!this.rematchOpen) return;
    const mask = Number(view.rematchConfirmed);
    let bit = 1;
    for (let i = 0; i < view.seats.length; i++) {
      const seatBit = bit;
      bit *= 2;
      if ((view.seats[i]?.pid ?? null) === null) continue;
      if (Math.floor(mask / seatBit) % 2 === 1) {
        if (i === localSeat) this.rematchConfirmedLocal = true;
        continue;
      }
      if (this.rematchPendingCount > 0) this.rematchPendingNames += ", ";
      this.rematchPendingNames += this.seatNames[i];
      this.rematchPendingCount++;
    }
  }

  private renderLabels(): void {
    for (let i = 0; i < this.seatCount; i++) {
      this.setSeatText(
        UdonTypeConverters.toUdonInt(i),
        `${lobbyWindLabel(i, this.english)} - ${this.seatNames[i]}`,
      );
    }
    if (this.ruleSummaryText) {
      this.ruleSummaryText.text = lobbyPresetLabel(
        this.preset,
        this.length,
        this.startPoints,
        this.english,
      );
      if (this.cpuStyle !== "standard" || this.takeoverStyle !== null)
        this.ruleSummaryText.text += lobbyCpuStyleLabel(
          this.cpuStyle,
          this.english,
        );
      if (this.takeoverStyle !== null)
        this.ruleSummaryText.text += lobbyCpuStyleLabel(
          this.takeoverStyle,
          this.english,
          true,
        );
    }
    if (this.lobbyStatusText) {
      let text = lobbyStatusLabel(this.status, this.english);
      if (
        this.status === "rematchOpen" ||
        this.status === "rematchWaiting" ||
        this.status === "rematchConfirmed"
      )
        text += lobbyRematchPendingLabel(
          this.rematchPendingCount,
          this.rematchPendingNames,
          this.english,
        );
      this.lobbyStatusText.text = text;
    }
  }

  private setSeatText(index: UdonInt, text: string): void {
    const seatText = this.seatButtonTexts[Number(index)];
    if (seatText) {
      seatText.text = text;
    }
  }

  /** 同期状態の名前は未設定のことがあるため、接続中プレイヤーの表示名を優先する */
  private resolveSeatName(pid: string, syncedName: string): string {
    const player = VRCPlayerApi.GetPlayerById(
      UdonTypeConverters.toUdonInt(Number(pid)),
    );
    if (Utilities.IsValid(player)) {
      const name = player.displayName;
      if (name !== null && name !== "") return name;
    }
    // packed state には名前が載らないため、受信側では空になる
    return syncedName !== "" ? syncedName : `Player-${pid}`;
  }

  /** The authority is whoever holds the game state, which is not always the instance master. */
  private isAuthority(): boolean {
    return this.orchestrator ? this.orchestrator.isAuthority() : false;
  }

  private getLocalPlayerId(): string | null {
    const localPlayer = Networking.LocalPlayer;
    if (!localPlayer) return null;
    return `${localPlayer.playerId}`;
  }
}
