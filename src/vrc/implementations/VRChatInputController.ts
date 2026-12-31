/**
 * VRChatInputController
 *
 * VRChatInputBridge を拡張し、実際のUIを制御する。
 */

import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type {
  GameObject,
  TextMeshPro,
  TextMeshProUGUI,
} from "@ootr/typeudon/stubs/UnityTypes";
import type { TurnActionDTO } from "../../core/application/dtos/TurnActionDTO";
import type { NetworkGameOrchestrator } from "../../core/application/orchestrators/NetworkGameOrchestrator";
import { Tile } from "../../core/domain/value-objects/Tile";
import type { PlayerIndex } from "../../core/network/types/PlayerIndex";
import { VRChatInputBridge } from "../adapters/VRChatInputBridge";
import {
  actionLabel,
  japaneseRonConfirmLabel,
} from "../localization/ActionLabels";
import { tileReading } from "../localization/TileReading";
import type { OptionButtonRelay } from "./relays/OptionButtonRelay";
import type { VRChatTileRenderer } from "./VRChatTileRenderer";

@UdonBehaviour()
export class VRChatInputController extends VRChatInputBridge {
  @SerializeField
  private actionButtons: (GameObject | null)[] = [];

  // Inspector では与えない。Inspector が保存できるのは任意の string であり、
  // TurnActionDTO["type"] の外の値が入り得るため。actionButtons[i] は
  // この並び（TurnActionDTO["type"] の宣言順）の i 番目の種別に対応する。
  private actionButtonTypes: TurnActionDTO["type"][] = [
    "draw",
    "discard",
    "pon",
    "chi",
    "kan",
    "riichi",
    "tsumo",
    "ron",
    "abort",
    "kita",
  ];

  @SerializeField
  private actionButtonTextUGUIs: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private actionButtonTextMeshes: (TextMeshPro | null)[] = [];

  @SerializeField
  private passButton: GameObject | null = null;

  @SerializeField
  private passButtonTextUGUI: TextMeshProUGUI | null = null;

  @SerializeField
  private passButtonTextMesh: TextMeshPro | null = null;

  @SerializeField
  private confirmPanel: GameObject | null = null;

  @SerializeField
  private confirmMessageUGUI: TextMeshProUGUI | null = null;

  @SerializeField
  private confirmMessageMesh: TextMeshPro | null = null;

  @SerializeField
  private optionPanel: GameObject | null = null;

  @SerializeField
  private optionButtons: (GameObject | null)[] = [];

  @SerializeField
  private optionButtonTextUGUIs: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private optionButtonTextMeshes: (TextMeshPro | null)[] = [];

  @SerializeField
  private optionButtonRelays: (OptionButtonRelay | null)[] = [];

  @SerializeField
  private waitAdviceButton: GameObject | null = null;

  @SerializeField
  private waitAdvicePanel: GameObject | null = null;

  @SerializeField
  private waitAdviceText: TextMeshProUGUI | null = null;

  private waitAdviceSource: NetworkGameOrchestrator | null = null;
  private waitAdviceAvailable = false;
  private waitAdviceOpen = false;
  private cachedWaitAdvice: string | null = null;

  setWaitAdviceSource(source: NetworkGameOrchestrator): void {
    this.waitAdviceSource = source;
  }

  /** The bootstrap calls this only for game-state changes, never frame or seat-name polling. */
  updateWaitAdviceView(available: boolean): void {
    this.waitAdviceAvailable = available;
    this.cachedWaitAdvice = null;
    this.hideWaitAdvice();
    if (this.waitAdviceButton !== null)
      this.waitAdviceButton.SetActive(available);
  }

  private hideWaitAdvice(): void {
    this.waitAdviceOpen = false;
    const panel = this.waitAdvicePanel;
    if (panel !== null) panel.SetActive(false);
    const text = this.waitAdviceText;
    if (text !== null) text.text = "";
  }

  toggleWaitAdvice(): void {
    if (this.waitAdviceOpen) {
      this.hideWaitAdvice();
      return;
    }
    this.showWaitAdvice();
  }

  /** Use the current local view; never expose old advice when its source is invalid. */
  private showWaitAdvice(): void {
    const source = this.waitAdviceSource;
    const panel = this.waitAdvicePanel;
    const text = this.waitAdviceText;
    if (
      !this.waitAdviceAvailable ||
      source === null ||
      panel === null ||
      text === null
    ) {
      if (this.waitAdviceOpen) this.hideWaitAdvice();
      return;
    }
    const cached = this.cachedWaitAdvice;
    const label =
      cached === null
        ? source.getLocalWaitAdvice(this.englishActionLabels)
        : cached;
    this.cachedWaitAdvice = label;
    if (label === "") {
      if (this.waitAdviceOpen) this.hideWaitAdvice();
      return;
    }
    text.text = label;
    if (!this.waitAdviceOpen) {
      this.waitAdviceOpen = true;
      panel.SetActive(true);
    }
  }

  private englishActionLabels = false;

  usesEnglishActionLabels(): boolean {
    return this.englishActionLabels;
  }

  @SerializeField
  private discardModeText: TextMeshPro | null = null;

  @SerializeField
  private discardConfirm: GameObject | null = null;

  @SerializeField
  private discardConfirmText: TextMeshPro | null = null;

  @SerializeField
  private discardCancel: GameObject | null = null;

  @SerializeField
  private discardCancelText: TextMeshPro | null = null;

  // Focused physical controls, not global keyboard, movement or use bindings.
  @SerializeField
  private navigationStrip: GameObject | null = null;

  @SerializeField
  private navigationCommit: GameObject | null = null;

  @SerializeField
  private navigationMode: TextMeshPro | null = null;

  @SerializeField
  private navigationLabel: TextMeshPro | null = null;

  private navigationEnabled = false;
  private navigationAvailable = false;
  private navigationCode: UdonInt | null = null;
  private navigationActions: TurnActionDTO["type"][] = [];
  private actionCursor = -1;
  private navigationOptions: Array<{ id: string; label: string }> = [];
  private englishMeldLabels: string[] = [];

  toggleNavigation(): void {
    if (
      this.navigationStrip === null ||
      this.navigationCommit === null ||
      this.navigationLabel === null
    )
      return;
    this.navigationEnabled = !this.navigationEnabled;
    if (this.navigationCode !== null) this.clearSelectedTile();
    this.resetNavigation(this.navigationAvailable, true);
  }

  private resetNavigation(available: boolean, toggled = false): void {
    this.navigationAvailable = available;
    if (!this.navigationEnabled && !toggled) return;
    this.actionCursor = -1;
    this.navigationCode = null;
    const strip = this.navigationStrip;
    if (strip !== null) strip.SetActive(this.navigationEnabled && available);
    this.refreshNavigation();
  }

  private refreshNavigation(): void {
    const mode = this.navigationMode;
    if (mode !== null)
      mode.text =
        (this.englishActionLabels ? "Nav " : "操作補助 ") +
        (this.navigationEnabled ? "ON" : "OFF");
    const label = this.navigationLabel;
    const commit = this.navigationCommit;
    if (label === null || commit === null) return;
    let text = "";
    const code = this.navigationCode;
    if (code !== null) {
      text = `${this.getActionLabel("discard")} ${Tile.fromCode(code).toString()}`;
    } else if (this.pendingRequestType === "select_option") {
      const option = this.navigationOptions[this.actionCursor];
      if (option !== undefined)
        text = this.meldOptionLabel(this.actionCursor, option.label);
      else if (
        this.meldChooserOpen &&
        this.actionCursor === this.navigationOptions.length
      )
        text = this.getActionLabel("pass");
    } else if (this.actionCursor === this.navigationActions.length) {
      text = this.getActionLabel("pass");
    } else if (this.actionCursor >= 0) {
      const action = this.navigationActions[this.actionCursor];
      if (action !== undefined) text = this.getActionLabel(action);
    }
    label.text = text;
    commit.SetActive(text !== "");
  }

  moveNavigation(forward: boolean): void {
    if (!this.navigationEnabled || !this.navigationAvailable) return;
    const step = forward ? 1 : -1;
    if (this.pendingRequestType === "select_option") {
      // Pass is the final choice of a meld chooser.
      const size =
        this.navigationOptions.length + (this.meldChooserOpen ? 1 : 0);
      if (size === 0) return;
      this.actionCursor += step;
      if (this.actionCursor < 0) this.actionCursor = size - 1;
      if (this.actionCursor >= size) this.actionCursor = 0;
      this.refreshNavigation();
      return;
    }
    if (this.pendingRequestType === "call_action") {
      // Pass is the final choice, even when no meld is available.
      const last = this.navigationActions.length;
      this.actionCursor += step;
      if (this.actionCursor < 0) this.actionCursor = last;
      if (this.actionCursor > last) this.actionCursor = 0;
      this.refreshNavigation();
      return;
    }
    if (!this.tileSelectionEnabled || this.pendingRequestType !== "turn_action")
      return;
    const size = this.selectableTiles.length;
    const order = this.handOrderRenderer;
    let column =
      order === null
        ? Number(this.selectedTileIndex)
        : Number(order.getLocalHandColumn(this.selectedTileIndex));
    // Append target-independent actions after the rendered columns.
    // Riichi and kan still require their separate tile selection.
    const total = size + this.navigationActions.length;
    if (this.actionCursor >= 0) column = size + this.actionCursor;
    for (let count = 0; count < total; count++) {
      column += step;
      if (column < 0) column = total - 1;
      if (column >= total) column = 0;
      if (column >= size) {
        this.clearSelectedTile();
        this.actionCursor = column - size;
        this.refreshNavigation();
        return;
      }
      const index =
        order === null
          ? column
          : Number(
              order.getLocalHandSlot(UdonTypeConverters.toUdonInt(column)),
            );
      if (index < 0 || index >= size) continue;
      const code = this.selectableTiles[index];
      const slot = UdonTypeConverters.toUdonInt(index);
      if (
        code === undefined ||
        this.forbiddenTiles.includes(code) ||
        !this.allowsDiscardSlot(slot, code)
      )
        continue;
      // Never synthesize another click: it might commit the sole legal tile.
      this.setSelectedTile(slot);
      this.navigationCode = code;
      this.refreshNavigation();
      return;
    }
  }

  commitNavigation(): void {
    if (!this.navigationEnabled || !this.navigationAvailable) return;
    if (this.pendingRequestType === "select_option") {
      const option = this.navigationOptions[this.actionCursor];
      if (option !== undefined) this.handleOptionButton(option.id);
      else if (this.actionCursor === this.navigationOptions.length)
        this.handlePassButton();
      return;
    }
    if (this.pendingRequestType === "call_action") {
      if (this.actionCursor < 0) return;
      if (this.actionCursor === this.navigationActions.length) {
        this.handlePassButton();
      } else {
        const action = this.navigationActions[this.actionCursor];
        if (action !== undefined) this.handleActionButton(action);
      }
      return;
    }
    if (this.pendingRequestType !== "turn_action" || !this.tileSelectionEnabled)
      return;
    if (this.actionCursor >= 0) {
      const action = this.navigationActions[this.actionCursor];
      if (action !== undefined) this.handleActionButton(action);
      return;
    }
    const code = this.navigationCode;
    if (
      code === null ||
      this.selectedCode() !== code ||
      this.forbiddenTiles.includes(code)
    )
      return;
    if (this.explicitDiscard) this.confirmSelectedDiscard();
    else this.handleTileInteract(this.selectedTileIndex);
  }

  @SerializeField
  private handOrderRenderer: VRChatTileRenderer | null = null;

  @SerializeField
  private handOrderControls: GameObject | null = null;

  private handOrderAvailable = false;

  moveSelectedHandTile(forward: boolean): void {
    if (!this.handOrderAvailable || this.pendingRequestType !== "turn_action")
      return;
    const renderer = this.handOrderRenderer;
    const code = this.selectedCode();
    if (renderer === null || code === null) return;
    renderer.moveLocalHandTile(
      this.localPlayerIndex,
      this.selectedTileIndex,
      Tile.fromCode(code).toString(),
      UdonTypeConverters.toUdonInt(this.selectableTiles.length),
      forward,
    );
  }

  restoreHandOrder(): void {
    const renderer = this.handOrderRenderer;
    if (renderer !== null) renderer.resetLocalHandOrder();
  }

  private updateHandOrderControls(): void {
    const controls = this.handOrderControls;
    if (controls === null) return;
    const available =
      this.handOrderAvailable && this.pendingRequestType === "turn_action";
    const hasSelection = this.selectedTileIndex >= 0n;
    const renderer = this.handOrderRenderer;
    if (renderer === null) controls.SetActive(available && hasSelection);
    else renderer.setLocalHandOrderControls(controls, available, hasSelection);
  }

  private explicitDiscard = false;
  private discardCandidate: UdonInt | null = null;

  toggleDiscardConfirmation(): void {
    // Do not strand a turn in an old or incompletely wired scene.
    if (this.discardConfirm === null || this.discardCancel === null) return;
    this.clearSelectedTile();
    this.explicitDiscard = !this.explicitDiscard;
    this.refreshDiscardLabels();
  }

  cancelDiscardSelection(): void {
    if (this.explicitDiscard) this.clearSelectedTile();
  }

  confirmSelectedDiscard(): void {
    if (!this.canConfirmDiscard()) return;
    // Re-enter the standard click-again validation. The bridge retires this
    // request before notifying the orchestrator, which may issue a new one.
    super.handleTileInteract(this.selectedTileIndex);
  }

  private canConfirmDiscard(): boolean {
    if (
      !this.explicitDiscard ||
      !this.tileSelectionEnabled ||
      this.pendingRequestType !== "turn_action"
    )
      return false;
    const code = this.discardCandidate;
    return (
      code !== null &&
      this.selectedCode() === code &&
      this.allowsDiscardSlot(this.selectedTileIndex, code) &&
      !this.forbiddenTiles.includes(code)
    );
  }

  private selectedCode(): UdonInt | null {
    const i = Number(this.selectedTileIndex);
    if (i < 0 || i >= this.selectableTiles.length) return null;
    return this.selectableTiles[i] ?? null;
  }

  private refreshDiscardLabels(): void {
    const english = this.englishActionLabels;
    const mode = this.discardModeText;
    if (mode !== null)
      mode.text =
        (english ? "Confirm: " : "打牌確認 ") +
        (this.explicitDiscard ? "ON" : "OFF");
    const cancel = this.discardCancelText;
    if (cancel !== null) cancel.text = english ? "Cancel" : "取消";
    const confirm = this.discardConfirmText;
    if (confirm !== null) {
      const code = this.discardCandidate;
      confirm.text =
        code === null
          ? ""
          : this.getActionLabel("discard") +
            " " +
            Tile.fromCode(code).toString();
    }
  }

  override setSelectedTile(index: UdonInt): void {
    if (this.pendingRequestType === "turn_action" && this.actionCursor >= 0) {
      this.actionCursor = -1;
      this.refreshNavigation();
    }
    if (index === this.selectedTileIndex) return;
    if (this.navigationCode !== null) {
      this.navigationCode = null;
      this.refreshNavigation();
    }
    super.setSelectedTile(index);
    this.updateHandOrderControls();
    if (!this.explicitDiscard) return;
    this.discardCandidate = this.selectedCode();
    this.refreshDiscardLabels();
    const cancel = this.discardCancel;
    const confirm = this.discardConfirm;
    if (cancel !== null)
      cancel.SetActive(
        index >= 0n &&
          this.tileSelectionEnabled &&
          this.pendingRequestType === "turn_action",
      );
    if (confirm !== null) confirm.SetActive(this.canConfirmDiscard());
  }

  override setCurrentRequestId(requestId: UdonInt): void {
    if (requestId !== this.currentRequestId) {
      if (this.pendingRequestType === "select_option")
        this.cancelPendingRequest();
      this.clearSelectedTile();
      this.restoreHandOrder();
    }
    super.setCurrentRequestId(requestId);
  }

  override setLocalPlayerIndex(playerIndex: PlayerIndex): void {
    if (playerIndex !== this.localPlayerIndex) {
      // The new seat must receive its own offer. Clearing the highlight alone
      // still lets tile relays reselect and submit the previous seat's hand.
      if (
        this.pendingRequestType === "turn_action" ||
        this.pendingRequestType === "call_action" ||
        this.pendingRequestType === "select_option"
      ) {
        this.cancelPendingRequest();
      } else {
        this.setTileSelectionEnabled(this.localPlayerIndex, false);
      }
    }
    super.setLocalPlayerIndex(playerIndex);
  }

  override setSelectableTiles(
    tileCodes: UdonInt[],
    forbiddenDiscards: UdonInt[] = [],
  ): void {
    this.clearSelectedTile();
    this.restoreHandOrder();
    super.setSelectableTiles(tileCodes, forbiddenDiscards);
  }

  private tileSelectionEnabled = false;
  private ronConfirmationEnglish: string | null = null;
  private ronConfirmationJapanese = "";
  override cancelPendingRequest(): void {
    this.ronConfirmationEnglish = null;
    this.ronConfirmationJapanese = "";
    this.navigationOptions = [];
    this.englishMeldLabels = [];
    super.cancelPendingRequest();
    this.hideAllPanels();
  }

  /** A read-only view of legal discard input for scene/UI automation. */
  getFirstDiscardableIndex(): UdonInt {
    if (
      this.tileSelectionEnabled &&
      this.pendingRequestType === "turn_action"
    ) {
      for (let i = 0; i < this.selectableTiles.length; i++) {
        const tile = this.selectableTiles[i];
        const slot = UdonTypeConverters.toUdonInt(i);
        if (
          tile !== undefined &&
          !this.forbiddenTiles.includes(tile) &&
          this.allowsDiscardSlot(slot, tile)
        )
          return slot;
      }
    }
    return UdonTypeConverters.toUdonInt(-1);
  }

  // ---------------------------------------------------------------------------
  // UI Control (abstract method implementations)
  // ---------------------------------------------------------------------------

  override setTileSelectionEnabled(
    playerIndex: PlayerIndex,
    enabled: boolean,
  ): void {
    const local = enabled && playerIndex === this.localPlayerIndex;
    this.handOrderAvailable = local;
    if (!local) {
      this.clearSelectedTile();
      this.restoreHandOrder();
    }
    this.tileSelectionEnabled = local;
    this.updateHandOrderControls();
    this.resetNavigation(local && this.pendingRequestType === "turn_action");
  }

  override setAvailableActions(actions: TurnActionDTO["type"][]): void {
    for (let i = 0; i < this.actionButtons.length; i++) {
      const button = this.actionButtons[i];
      const type = this.actionButtonTypes[i];
      // actionButtons は Inspector で与えるため actionButtonTypes より長くなり得る。
      // 添字の範囲検査では typeudon が type の存在を証明できないため、要素自体を調べる。
      if (type === undefined) {
        if (button) {
          button.SetActive(false);
        }
        continue;
      }
      const visible = actions.includes(type) && type !== "discard";
      if (button) {
        button.SetActive(visible);
      }
      if (visible) {
        this.setActionButtonText(i, this.getActionLabel(type));
      }
    }

    const showPass = this.pendingRequestType === "call_action";
    this.navigationActions = [];
    if (this.pendingRequestType === "turn_action") {
      for (const action of actions) {
        if (action === "tsumo" || action === "kita" || action === "abort")
          this.navigationActions.push(action);
      }
      this.resetNavigation(this.navigationAvailable);
    } else if (showPass) {
      for (const action of actions) {
        if (
          action === "pon" ||
          action === "chi" ||
          action === "kan" ||
          action === "ron"
        )
          this.navigationActions.push(action);
      }
      this.resetNavigation(true);
    }
    if (this.passButton) {
      this.passButton.SetActive(showPass);
      if (showPass) {
        this.setPassButtonText(this.getActionLabel("pass"));
      }
    }
  }

  override requestRonConfirm(tile: UdonInt, message: string): void {
    this.beginConfirmRequest();
    this.ronConfirmationEnglish = message;
    this.ronConfirmationJapanese = japaneseRonConfirmLabel(
      Tile.fromCode(tile).toString(),
    );
    this.refreshRonConfirmationText();
    this.confirmPanel?.SetActive(true);
  }

  private refreshRonConfirmationText(): void {
    const original = this.ronConfirmationEnglish;
    if (this.pendingRequestType !== "confirm" || original === null) return;
    this.setConfirmText(
      this.englishActionLabels ? original : this.ronConfirmationJapanese,
    );
  }

  override setConfirmPrompt(message: string): void {
    if (this.confirmPanel) {
      this.confirmPanel.SetActive(true);
    }
    this.setConfirmText(message);
  }

  private setConfirmText(message: string): void {
    if (this.confirmMessageUGUI) {
      this.confirmMessageUGUI.text = message;
    } else if (this.confirmMessageMesh) {
      this.confirmMessageMesh.text = message;
    }
  }

  override requestSelectOption(
    message: string,
    options: Array<{ label: string; value: TurnActionDTO }>,
  ): void {
    super.requestSelectOption(message, options);
    // Continue an existing meld modal by ID, without deriving tile targets.
    if (!this.meldChooserOpen) return;
    if (this.passButton) {
      this.passButton.SetActive(true);
      this.setPassButtonText(this.getActionLabel("pass"));
    }
    if (options.length < 2) return;
    for (const option of options) {
      const tiles = option.value.meldTiles;
      if (tiles !== undefined)
        this.englishMeldLabels.push(tileReading(tiles, false, true));
    }
    this.refreshMeldOptionLabels();
    this.resetNavigation(this.navigationOptions.length === options.length);
  }

  override setOptionCandidates(
    options: Array<{ id: string; label: string }>,
  ): void {
    if (this.optionPanel) {
      this.optionPanel.SetActive(true);
    }

    this.navigationOptions = options;
    this.resetNavigation(false);
    for (let i = 0; i < this.optionButtons.length; i++) {
      const button = this.optionButtons[i];
      const relay = this.optionButtonRelays[i];
      const option = options[i];
      const visible =
        option !== undefined && relay !== null && relay !== undefined;

      if (button) {
        button.SetActive(visible);
      }
      if (visible) {
        relay.setOptionId(option.id);
        this.setOptionButtonText(i, option.label);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Interaction guard
  // ---------------------------------------------------------------------------

  override handleTileInteract(tileIndex: UdonInt): void {
    if (!this.tileSelectionEnabled) return;
    if (Number(tileIndex) < 0) return;
    if (this.explicitDiscard && tileIndex === this.selectedTileIndex) return;
    super.handleTileInteract(tileIndex);
  }

  override handleActionButton(actionType: TurnActionDTO["type"]): void {
    // Generic discard relays are second clicks, not independent actions.
    // Reuse tile validation, including the explicit-confirmation guard.
    if (actionType === "discard") {
      this.handleTileInteract(this.selectedTileIndex);
      return;
    }
    super.handleActionButton(actionType);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private hideAllPanels(): void {
    if (this.confirmPanel) this.confirmPanel.SetActive(false);
    if (this.optionPanel) this.optionPanel.SetActive(false);
    if (this.passButton) this.passButton.SetActive(false);
    for (const button of this.actionButtons) {
      if (button) button.SetActive(false);
    }
  }

  private setActionButtonText(index: number, label: string): void {
    const ugui = this.actionButtonTextUGUIs[index];
    if (ugui) {
      ugui.text = label;
      return;
    }
    const mesh = this.actionButtonTextMeshes[index];
    if (mesh) {
      mesh.text = label;
    }
  }

  private meldOptionLabel(index: number, original: string): string {
    return this.englishActionLabels
      ? (this.englishMeldLabels[index] ?? original)
      : original;
  }

  private refreshMeldOptionLabels(): void {
    if (this.englishMeldLabels.length === 0) return;
    for (let i = 0; i < this.optionButtons.length; i++) {
      const option = this.navigationOptions[i];
      if (option !== undefined)
        this.setOptionButtonText(i, this.meldOptionLabel(i, option.label));
    }
  }

  private setOptionButtonText(index: number, label: string): void {
    const ugui = this.optionButtonTextUGUIs[index];
    if (ugui) {
      ugui.text = label;
      return;
    }
    const mesh = this.optionButtonTextMeshes[index];
    if (mesh) {
      mesh.text = label;
    }
  }

  private setPassButtonText(label: string): void {
    if (this.passButtonTextUGUI) {
      this.passButtonTextUGUI.text = label;
    } else if (this.passButtonTextMesh) {
      this.passButtonTextMesh.text = label;
    }
  }

  /**
   * Refresh only the labels: switching language must not change an active request,
   * selection, button visibility, or action identifiers.
   */
  setEnglishActionLabels(enabled: boolean): void {
    if (enabled === this.englishActionLabels) return;
    this.englishActionLabels = enabled;
    this.refreshRonConfirmationText();
    this.refreshMeldOptionLabels();
    this.refreshNavigation();
    this.refreshDiscardLabels();
    this.cachedWaitAdvice = null;
    if (this.waitAdviceOpen) this.showWaitAdvice();
    for (let i = 0; i < this.actionButtonTypes.length; i++) {
      const action = this.actionButtonTypes[i];
      if (action === undefined) continue;
      this.setActionButtonText(i, this.getActionLabel(action));
    }
    this.setPassButtonText(this.getActionLabel("pass"));
  }

  private getActionLabel(action: TurnActionDTO["type"] | "pass"): string {
    return actionLabel(action, this.englishActionLabels);
  }
}
