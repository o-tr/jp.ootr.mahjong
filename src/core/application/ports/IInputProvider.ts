import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";

/**
 * Context for turn action request
 */
export type TurnActionContext = {
  /** Network game: whether a first-draw nine-terminals abort is legal. */
  canAbort?: boolean;
  canKita: boolean;
  canTsumo: boolean;
  forbiddenDiscards: UdonInt[];
  canRiichi: boolean;
  /** Explicit riichi targets supplied by the network turn authority. */
  riichiDiscards?: UdonInt[];
  canKan: boolean;
  /** Whether the player has already declared riichi. */
  isRiichi: boolean;
  /**
   * Hand tiles (excluding drawnTile) - required for VRChat input bridge
   * TileCode[] (0-36)
   */
  handTiles: UdonInt[];
  /**
   * Drawn tile (null if not present) - required for VRChat input bridge
   * TileCode (0-36)
   */
  drawnTile: UdonInt | null;
  /**
   * Every tile of the pons the player holds. The VRChat input bridge uses it to
   * tell an added kan (kakan) from a selection that cannot declare a kan.
   */
  ponTiles: UdonInt[];
  /**
   * Request ID for turn validation - used by VRChat input bridge
   */
  requestId: UdonInt;
};

/**
 * Context for call action request
 */
export type CallActionContext = {
  discardedTile: UdonInt;
  canPon: boolean;
  canChi: boolean;
  canKan: boolean;
  canRon: boolean;
};

/**
 * Callback handler for input provider events.
 * Implement this interface to receive callbacks.
 */
export interface InputProviderCallbackHandler {
  /**
   * Called when a turn action is selected.
   * @param action The selected action
   * @param requestId The request ID of the turn action request this answers, for validation
   */
  onTurnActionSelected(action: TurnActionDTO, requestId: UdonInt): void;
  onCallActionSelected(action: TurnActionDTO | null): void;
  onConfirmResult(result: boolean): void;
  onOptionSelected(value: TurnActionDTO): void;
}

/**
 * Input provider interface - callback-based API for local player input only.
 *
 * This interface is designed for UdonSharp compatibility:
 * - No async/await
 * - Callback-based event handling
 * - Single pending request at a time
 *
 * Network player actions are handled separately via network events.
 */
export type IInputProvider = {
  /**
   * Set the callback handler for input events
   */
  setCallbackHandler(handler: InputProviderCallbackHandler): void;

  /**
   * Request a turn action from the player.
   * When player selects an action, onTurnActionSelected will be called.
   */
  requestTurnAction(context: TurnActionContext): void;

  /**
   * Request a call action (pon/chi/kan/ron/skip) from the player.
   * When player responds, onCallActionSelected will be called.
   */
  requestCallAction(context: CallActionContext): void;

  /**
   * Request a yes/no confirmation from the player.
   * When player responds, onConfirmResult will be called.
   */
  requestConfirm(message: string): void;

  /** Present an ordinary ron offer; the original message remains the default. */
  requestRonConfirm(tile: UdonInt, message: string): void;

  /**
   * Request selection from a list of options.
   * When player selects, onOptionSelected will be called.
   */
  requestSelectOption(
    message: string,
    options: { label: string; value: TurnActionDTO }[],
  ): void;

  /**
   * Cancel any pending input request.
   * Should be called when state changes and old input is no longer valid.
   */
  cancelPendingRequest(): void;
};
