/**
 * VRChatTileRenderer
 *
 * 3D牌モデルをGameObjectとして配置するVRChat向けレンダラー。
 * VRChatUIRendererBase を実装する。
 */

import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonFloat,
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  type GameObject,
  type Material,
  Quaternion,
  Renderer,
  type TextMeshPro,
  type TextMeshProUGUI,
  type Transform,
  Vector3,
} from "@ootr/typeudon/stubs/UnityTypes";
import { RuleSets } from "../../core/config/RuleSet";
import { Tile } from "../../core/domain/value-objects/Tile";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import { PlayerIndex } from "../../core/network/types/PlayerIndex";
import type { UIElementRef } from "../ports/VRChatUIRendererBase";
import { VRChatUIRendererBase } from "../ports/VRChatUIRendererBase";
import { LocalHandOrder } from "../utils/LocalHandOrder";
import type { TileInteractRelay } from "./relays/TileInteractRelay";

/** Store the face that was actually drawn, not the pre-sort meld or concealed backing data. */
class DrawnSlot {
  face = "";
  atlasVisual: GameObject | null = null;
  atlasVisualIndex = -1;
  private parsed: Tile | null = null;
  // Only this renderer writes the material, so the last one written is current.
  material: Material | null = null;
  // The last transform values and relay index this renderer wrote. The unity object is only
  // moved from here, so an equal write is skipped; NaN equals nothing, so the first one lands.
  placedX = Number.NaN;
  placedY = Number.NaN;
  placedZ = Number.NaN;
  placedYaw = Number.NaN;
  placedStanding = false;
  /** A hand tile that lies face up for every seat, as after a round. */
  laidOpen = false;
  placedTileIndex: UdonInt = UdonTypeConverters.toUdonInt(-2);

  constructor(
    readonly object: GameObject | null,
    readonly meshRenderer: Renderer | null,
    readonly relay: TileInteractRelay | null,
  ) {}

  replaceFace(face: string): void {
    if (face === this.face) return;
    this.face = face;
    this.parsed = null;
  }

  visibleTile(): Tile | null {
    if (this.face === "") return null;
    if (this.parsed === null) this.parsed = Tile.parse(this.face);
    return this.parsed;
  }
}

/** The configured root is not evidence that its cached faces were drawn there. */
class PresentedTileRoot {
  private root: Transform | null = null;

  isCurrent(root: Transform | null): boolean {
    return root !== null && this.root === root;
  }

  invalidateChanged(root: Transform | null): boolean {
    if (this.root === null || this.root === root) return false;
    this.root = null;
    return true;
  }

  complete(root: Transform): void {
    this.root = root;
  }
}

export type PublicTileRow = "discard" | "meld" | "kita";
type TilePresentationStatus = "missing" | "current" | "redraw";

@UdonBehaviour()
export class VRChatTileRenderer extends VRChatUIRendererBase {
  // ---------------------------------------------------------------------------
  // Serialized Fields (assign in Unity)
  // ---------------------------------------------------------------------------

  @SerializeField
  private tilePrefab: GameObject | null = null;

  @SerializeField
  private poolRoot: Transform | null = null;

  @SerializeField
  private tileBackMaterial: Material | null = null;

  @SerializeField
  private tileCodes: string[] = [];

  @SerializeField
  private tileMaterials: (Material | null)[] = [];

  // Indexed by tileCodes, followed by blank (unknown) and green back.
  // Older/custom scenes with no atlas visuals keep their assigned materials.
  @SerializeField
  private tileAtlasVisuals: (GameObject | null)[] = [];

  private readonly atlasVisualPools: (GameObject | null)[][] = [];

  @SerializeField
  private handRoots: (Transform | null)[] = [];

  @SerializeField
  private discardRoots: (Transform | null)[] = [];

  @SerializeField
  private meldRoots: (Transform | null)[] = [];

  @SerializeField
  private kitaRoots: (Transform | null)[] = [];

  @SerializeField
  private doraRoot: Transform | null = null;
  // The root that actually received the current indicator presentation.
  private readonly presentedDoraRoot = new PresentedTileRoot();

  @SerializeField
  private currentPlayerIndicators: (GameObject | null)[] = [];

  @SerializeField
  private riichiStickObjects: (GameObject | null)[] = [];

  @SerializeField
  private elementIds: string[] = [];

  @SerializeField
  private elementObjects: (GameObject | null)[] = [];

  @SerializeField
  private elementTextUGUIs: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private elementTextMeshes: (TextMeshPro | null)[] = [];

  @SerializeField
  private handSpacing: UdonFloat = 0 as UdonFloat;

  // Positive only when the authored atlas hand should stand. Legacy scenes stay flat.
  @SerializeField
  private standingHandLift: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private discardSpacingX: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private discardSpacingZ: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private meldSpacing: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private meldGap: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private kitaSpacing: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private highlightOffsetY: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private stackOffsetY: UdonFloat = 0 as UdonFloat;

  @SerializeField
  private discardColumns: UdonInt = UdonTypeConverters.toUdonInt(6);

  // ---------------------------------------------------------------------------
  // Internal state
  // ---------------------------------------------------------------------------

  private guideSeatCount: UdonInt = UdonTypeConverters.toUdonInt(0);

  @SerializeField
  private guideIndicator: GameObject | null = null;

  private guidesEnabled = false;
  private refreshGuides = false;
  private selectedSlot: DrawnSlot | null = null;
  private readonly shownGuides: (GameObject | null)[] = [];

  private readonly pool: DrawnSlot[] = [];

  private readonly handTileObjects: DrawnSlot[][] = [[], [], [], []];
  private readonly handTileCodes: string[][] = [[], [], [], []];
  private readonly handTileFaceDown: boolean[][] = [[], [], [], []];

  private readonly discardTileObjects: DrawnSlot[][] = [[], [], [], []];
  private readonly meldTileObjects: DrawnSlot[][] = [[], [], [], []];
  private readonly kitaTileObjects: DrawnSlot[][] = [[], [], [], []];
  private readonly doraTileObjects: DrawnSlot[] = [];
  private readonly presentedDiscards = [
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
  ];
  private readonly presentedMelds = [
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
  ];
  private readonly presentedKitas = [
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
    new PresentedTileRoot(),
  ];

  // Where the next addMeldTile call lands: the slot in the player's meld
  // objects, the X of the current meld's first tile, and the position in it.
  private meldNextTile: UdonInt = UdonTypeConverters.toUdonInt(0);
  private meldCursorX: UdonFloat = 0 as UdonFloat;
  private meldSlot: UdonInt = UdonTypeConverters.toUdonInt(0);

  private localPlayerIndex: PlayerIndex | null = null;
  private readonly localHandOrder = new LocalHandOrder();
  private orderLockedForReadings = false;
  private localHandOrderControls: GameObject | null = null;
  private localHandOrderControlsAvailable = false;
  private localHandOrderHasSelection = false;

  setLocalHandOrderControls(
    controls: GameObject,
    available: boolean,
    hasSelection: boolean,
  ): void {
    this.localHandOrderControls = controls;
    this.localHandOrderControlsAvailable = available;
    this.localHandOrderHasSelection = hasSelection;
    this.refreshLocalHandOrderControls();
  }

  private refreshLocalHandOrderControls(): void {
    const controls = this.localHandOrderControls;
    if (controls !== null) {
      // Order can be reset here without a new input, e.g. by a reading toggle
      // or a hand refresh. Do not leave a restore-only strip active after it.
      controls.SetActive(
        this.localHandOrderControlsAvailable &&
          (this.localHandOrderHasSelection || this.localHandOrder.active),
      );
    }
  }

  setLocalHandOrderLocked(locked: boolean): void {
    this.orderLockedForReadings = locked;
    if (locked) this.resetLocalHandOrder();
  }

  // Unlike the auto-sort button, a context change also ends the selection.
  // Lower the old tile before changing seats, even if the next hand is cached.
  resetLocalHandPresentation(): void {
    const reposition = this.localHandOrder.active || this.selectedSlot !== null;
    this.resetTileGuides();
    if (!reposition) return;
    this.localHandOrder.reset();
    this.positionLocalHand();
    this.refreshLocalHandOrderControls();
  }

  resetLocalHandOrder(): void {
    if (!this.localHandOrder.active) return;
    this.localHandOrder.reset();
    this.positionLocalHand();
    this.refreshLocalHandOrderControls();
  }

  getLocalHandColumn(slot: UdonInt): UdonInt {
    return UdonTypeConverters.toUdonInt(
      this.localHandOrder.columnFor(Number(slot)),
    );
  }

  getLocalHandSlot(column: UdonInt): UdonInt {
    return UdonTypeConverters.toUdonInt(
      this.localHandOrder.slotAt(Number(column)),
    );
  }

  moveLocalHandTile(
    player: PlayerIndex,
    slotIndex: UdonInt,
    expectedFace: string,
    handSize: UdonInt,
    forward: boolean,
  ): void {
    if (this.orderLockedForReadings || player !== this.localPlayerIndex) return;
    const slots = this.handTileObjects[Number(player)];
    const slot = slots?.[Number(slotIndex)];
    if (
      !slots ||
      slots.length !== Number(handSize) ||
      !slot ||
      slot.face !== expectedFace ||
      slot !== this.selectedSlot
    )
      return;
    if (this.localHandOrder.move(Number(slotIndex), forward, slots.length)) {
      this.positionLocalHand();
      this.refreshLocalHandOrderControls();
    }
  }

  private positionLocalHand(): void {
    const player = this.localPlayerIndex;
    if (player === null) return;
    const slots = this.handTileObjects[Number(player)];
    if (slots === undefined) return;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot === undefined) continue;
      this.positionHandTile(
        slot,
        this.localHandOrder.columnFor(i),
        slot === this.selectedSlot,
      );
    }
  }

  private positionHandTile(
    slot: DrawnSlot,
    column: number,
    raised: boolean,
  ): void {
    const lift = this.standingHandLift + (raised ? this.highlightOffsetY : 0);
    this.placeTile(
      slot,
      new Vector3(
        UdonTypeConverters.toUdonFloat(this.handSpacing * column),
        UdonTypeConverters.toUdonFloat(slot.laidOpen ? 0 : lift),
        UdonTypeConverters.toUdonFloat(0),
      ),
      UdonTypeConverters.toUdonFloat(0),
      this.standingHandLift > 0 && !slot.laidOpen,
    );
  }

  private movePosition(slot: DrawnSlot, position: Vector3): void {
    if (
      slot.placedX === position.x &&
      slot.placedY === position.y &&
      slot.placedZ === position.z
    )
      return;
    slot.placedX = position.x;
    slot.placedY = position.y;
    slot.placedZ = position.z;
    const object = slot.object;
    if (object === null) return;
    object.transform.localPosition = position;
  }

  // ---------------------------------------------------------------------------
  // Public accessors for layout parameters
  // ---------------------------------------------------------------------------

  // Every other public method takes arguments or returns a value, which the TypeUdon compiler
  // does not accept as a program's entry, so a behaviour that other behaviours only call
  // cannot omit this method.
  Start(): void {}

  getMeldTileSpacing(): UdonFloat {
    return this.meldSpacing;
  }

  getStackOffsetY(): UdonFloat {
    return this.stackOffsetY;
  }

  setLocalPlayerIndex(playerIndex: PlayerIndex | null): void {
    if (this.localPlayerIndex !== playerIndex) {
      this.resetLocalHandPresentation();
    }
    this.localPlayerIndex = playerIndex;
  }

  // ---------------------------------------------------------------------------
  // VRChatUIRendererBase implementations
  // ---------------------------------------------------------------------------

  override beginHandTiles(playerIndex: PlayerIndex, count: UdonInt): void {
    const root = this.handRoot(playerIndex);
    if (!root) return;
    const player = Number(playerIndex);
    if (playerIndex === this.localPlayerIndex) {
      this.resetLocalHandPresentation();
    }
    this.ensureGroup(this.handTileObjects, player, Number(count), root);

    const codes: string[] | undefined = this.handTileCodes[player];
    const faceDowns: boolean[] | undefined = this.handTileFaceDown[player];
    if (!codes || !faceDowns) return;
    while (codes.length > 0) codes.pop();
    while (faceDowns.length > 0) faceDowns.pop();
  }

  override setHandTile(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    tileCode: string,
    isFaceDown: boolean,
    allowSelection: boolean,
  ): void {
    if (!this.handRoot(playerIndex)) return;
    const player = Number(playerIndex);
    const i = Number(tileIndex);
    const objects: DrawnSlot[] | undefined = this.handTileObjects[player];
    const codes: string[] | undefined = this.handTileCodes[player];
    const faceDowns: boolean[] | undefined = this.handTileFaceDown[player];
    if (!objects || !codes || !faceDowns) return;
    if (i < 0 || i >= objects.length) return;
    // The TypeUdon compiler admits a store into an array only at an index it can prove inside
    // the length, which a test against `length` does not give it, so the per-tile state is
    // appended instead. beginHandTiles emptied it and the tiles arrive in order from 0, so the
    // next tile's index is the current length.
    if (i !== codes.length) return;
    const slot = objects[i];
    if (!slot) return;

    // An upright tile shows its face to its own seat only.
    slot.laidOpen = !isFaceDown && !allowSelection;
    this.positionHandTile(slot, i, false);

    codes.push(tileCode);
    faceDowns.push(isFaceDown);

    this.applyAppearance(slot, tileCode, isFaceDown);
    const selectable =
      allowSelection &&
      !isFaceDown &&
      this.localPlayerIndex !== null &&
      player === Number(this.localPlayerIndex);
    slot.replaceFace(selectable ? tileCode : "");
    this.assignTileIndex(
      slot,
      selectable ? tileIndex : UdonTypeConverters.toUdonInt(-1),
    );
  }

  override beginDiscardPool(playerIndex: PlayerIndex, count: UdonInt): void {
    const root = this.discardRoot(playerIndex);
    if (!root) return;
    this.invalidateTileGuides();
    this.ensureGroup(
      this.discardTileObjects,
      Number(playerIndex),
      Number(count),
      root,
    );
  }

  override setDiscardTile(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    tileCode: string,
    yawOffset: UdonFloat,
  ): void {
    if (!this.discardRoot(playerIndex)) return;
    const i = Number(tileIndex);
    const slot = this.groupTile(
      this.discardTileObjects,
      Number(playerIndex),
      i,
    );
    if (!slot) return;
    this.invalidateTileGuides();
    slot.replaceFace(tileCode);

    const columns = Number(this.discardColumns);
    const col = columns > 0 ? i % columns : i;
    const row = columns > 0 ? Math.floor(i / columns) : 0;
    this.placeTile(
      slot,
      new Vector3(
        UdonTypeConverters.toUdonFloat(this.discardSpacingX * col),
        UdonTypeConverters.toUdonFloat(0),
        UdonTypeConverters.toUdonFloat(0 - this.discardSpacingZ * row),
      ),
      yawOffset,
    );
    this.applyAppearance(slot, tileCode, false);
  }

  override beginMelds(playerIndex: PlayerIndex, tileCount: UdonInt): void {
    const root = this.meldRoot(playerIndex);
    if (!root) return;
    this.invalidateTileGuides();
    this.ensureGroup(
      this.meldTileObjects,
      Number(playerIndex),
      Number(tileCount),
      root,
    );
    this.meldNextTile = UdonTypeConverters.toUdonInt(0);
    this.meldCursorX = UdonTypeConverters.toUdonFloat(0);
    this.meldSlot = UdonTypeConverters.toUdonInt(0);
  }

  override addMeldTile(
    playerIndex: PlayerIndex,
    tileCode: string,
    isFaceDown: boolean,
    yawOffset: UdonFloat,
    offsetX: UdonFloat,
    offsetY: UdonFloat,
    startsMeld: boolean,
  ): void {
    if (!this.meldRoot(playerIndex)) return;
    const tileIndex = Number(this.meldNextTile);
    if (startsMeld && tileIndex > 0) {
      this.meldCursorX = UdonTypeConverters.toUdonFloat(
        this.meldCursorX -
          this.meldSpacing * Number(this.meldSlot) -
          this.meldGap,
      );
      this.meldSlot = UdonTypeConverters.toUdonInt(0);
    }
    const drawn = this.groupTile(
      this.meldTileObjects,
      Number(playerIndex),
      tileIndex,
    );
    const slot = Number(this.meldSlot);
    this.meldNextTile = UdonTypeConverters.toUdonInt(tileIndex + 1);
    this.meldSlot = UdonTypeConverters.toUdonInt(slot + 1);
    if (!drawn) return;
    drawn.replaceFace(isFaceDown ? "" : tileCode);

    this.placeTile(
      drawn,
      new Vector3(
        UdonTypeConverters.toUdonFloat(
          this.meldCursorX - this.meldSpacing * slot + offsetX,
        ),
        offsetY,
        UdonTypeConverters.toUdonFloat(0),
      ),
      yawOffset,
    );
    this.applyAppearance(drawn, tileCode, isFaceDown);
  }

  override setTileHighlight(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    highlighted: boolean,
  ): void {
    const player = Number(playerIndex);
    const index = Number(tileIndex);
    const objects: DrawnSlot[] | undefined = this.handTileObjects[player];
    const codes: string[] | undefined = this.handTileCodes[player];
    const faceDowns: boolean[] | undefined = this.handTileFaceDown[player];
    if (!objects || !codes || !faceDowns) return;

    if (index < 0 || index >= objects.length) return;
    if (index >= codes.length || index >= faceDowns.length) return;

    const slot = objects[index];
    if (!slot) return;
    if (playerIndex === this.localPlayerIndex) {
      this.resetTileGuides();
      if (highlighted) {
        this.selectedSlot = slot;
        this.showTileGuides();
      }
    }

    const column =
      playerIndex === this.localPlayerIndex
        ? this.localHandOrder.columnFor(index)
        : index;
    this.positionHandTile(slot, column, highlighted);
  }

  setGuideSeatCount(count: UdonInt): void {
    this.resetLocalHandPresentation();
    if (
      this.guideSeatCount === PlayerCount.Four &&
      count === PlayerCount.Three
    ) {
      // A latest-only receiver may never draw the empty four-seat lobby.
      this.clearRetiredSeat(PlayerIndex.North);
    }
    this.guideSeatCount = count;
  }

  private clearRetiredSeat(playerIndex: PlayerIndex): void {
    const index = Number(playerIndex);
    const zero = UdonTypeConverters.toUdonInt(0);
    if (this.groupTile(this.handTileObjects, index, 0) !== null)
      this.beginHandTiles(playerIndex, zero);
    if (this.groupTile(this.discardTileObjects, index, 0) !== null)
      this.beginDiscardPool(playerIndex, zero);
    if (this.groupTile(this.meldTileObjects, index, 0) !== null)
      this.beginMelds(playerIndex, zero);
    if (this.groupTile(this.kitaTileObjects, index, 0) !== null)
      this.beginKitas(playerIndex, zero);
    this.showRiichiStick(playerIndex, false);
  }

  /** Local only. Turning the guide on mid-selection never changes the input. */
  toggleTileGuides(): void {
    this.guidesEnabled = !this.guidesEnabled;
    const indicator = this.guideIndicator;
    if (indicator !== null) indicator.SetActive(this.guidesEnabled);
    if (this.guidesEnabled) this.showTileGuides();
    else this.hideTileGuides();
  }

  resetTileGuides(): void {
    this.refreshGuides = false;
    this.selectedSlot = null;
    this.hideTileGuides();
  }

  // Detach before pooling or replacing a visible face. A redraw of another
  // seat's concealed hand is not a dependency of the local guides.
  private invalidateTileGuides(): void {
    if (this.refreshGuides || !this.guidesEnabled || this.selectedSlot === null)
      return;
    this.hideTileGuides();
    this.refreshGuides = true;
  }

  private prepareRoot(
    receipt: PresentedTileRoot | undefined,
    root: Transform | null,
  ): TilePresentationStatus {
    if (receipt === undefined) return "missing";
    if (receipt.invalidateChanged(root)) this.invalidateTileGuides();
    if (root === null) return "missing";
    return receipt.isCurrent(root) ? "current" : "redraw";
  }

  /** Resolve the exact configured root before a cached public row is accepted. */
  preparePublicTileRow(
    playerIndex: PlayerIndex,
    row: PublicTileRow,
  ): TilePresentationStatus {
    return this.publicTileRowPresentation(playerIndex, row, false);
  }

  completePublicTileRow(playerIndex: PlayerIndex, row: PublicTileRow): void {
    this.publicTileRowPresentation(playerIndex, row, true);
  }

  private publicTileRowPresentation(
    playerIndex: PlayerIndex,
    row: PublicTileRow,
    complete: boolean,
  ): TilePresentationStatus {
    const index = Number(playerIndex);
    if (row === "discard")
      return this.updatePublicRoot(
        this.presentedDiscards[index],
        this.discardRoot(playerIndex),
        complete,
      );
    if (row === "meld")
      return this.updatePublicRoot(
        this.presentedMelds[index],
        this.meldRoot(playerIndex),
        complete,
      );
    return this.updatePublicRoot(
      this.presentedKitas[index],
      this.kitaRoot(playerIndex),
      complete,
    );
  }

  private updatePublicRoot(
    receipt: PresentedTileRoot | undefined,
    root: Transform | null,
    complete: boolean,
  ): TilePresentationStatus {
    if (complete && root !== null && receipt !== undefined)
      receipt.complete(root);
    return this.prepareRoot(receipt, root);
  }

  /** Refresh pending guides and report whether the indicator root is current. */
  finishTilePresentation(): boolean {
    const current = this.prepareRoot(this.presentedDoraRoot, this.doraRoot);
    if (this.refreshGuides) {
      this.refreshGuides = false;
      this.showTileGuides();
    }
    return current === "current";
  }

  private hideTileGuides(): void {
    while (this.shownGuides.length > 0) {
      const marker = this.shownGuides.pop();
      if (marker) marker.SetActive(false);
    }
  }

  private mark(slot: DrawnSlot, name: string): void {
    const child = slot.object?.transform.Find(name);
    if (!child) return;
    const marker = child.gameObject;
    marker.SetActive(true);
    this.shownGuides.push(marker);
  }

  private showTileGuides(): void {
    const local = this.localPlayerIndex;
    const selected = this.selectedSlot;
    if (
      this.refreshGuides ||
      !this.guidesEnabled ||
      local === null ||
      selected === null
    )
      return;
    const target = selected.visibleTile();
    if (target === null) return;
    const count = Number(this.guideSeatCount);
    if ((count !== 3 && count !== 4) || Number(local) >= count) return;
    const rules = RuleSets.forSeatCount(count);
    const dora: UdonInt[] = [];
    // Unavailable indicator displays cannot authorize cached dora faces.
    if (this.presentedDoraRoot.isCurrent(this.doraRoot)) {
      for (const slot of this.doraTileObjects) {
        const tile = slot.visibleTile();
        if (tile !== null)
          dora.push(Tile.nextDoraKind(tile.kind, rules.reducedManzu));
      }
    }
    const own = Number(local);
    for (let i = 0; i < count; i++) {
      const player = UdonTypeConverters.toUdonInt(i);
      if (this.presentedDiscards[i]?.isCurrent(this.discardRoot(player)))
        this.markMatches(this.discardTileObjects[i], target.kind);
      if (this.presentedMelds[i]?.isCurrent(this.meldRoot(player)))
        this.markMatches(this.meldTileObjects[i], target.kind);
    }
    this.markDora(this.handTileObjects[own], dora, rules.redFives);
    if (this.presentedMelds[own]?.isCurrent(this.meldRoot(local)))
      this.markDora(this.meldTileObjects[own], dora, rules.redFives);
    const extracted = this.kitaTileObjects[own];
    if (
      rules.allowKita &&
      extracted &&
      this.presentedKitas[own]?.isCurrent(this.kitaRoot(local))
    ) {
      for (const slot of extracted) {
        if (slot.face === "4z") this.mark(slot, "OwnDora");
      }
    }
  }

  private markMatches(row: DrawnSlot[] | undefined, kind: UdonInt): void {
    if (!row) return;
    for (const slot of row) {
      if (slot.visibleTile()?.kind === kind) this.mark(slot, "SameKind");
    }
  }

  private markDora(
    row: DrawnSlot[] | undefined,
    dora: UdonInt[],
    redFives: boolean,
  ): void {
    if (!row) return;
    for (const slot of row) {
      const tile = slot.visibleTile();
      if (
        tile !== null &&
        ((redFives && tile.isRed) || dora.includes(tile.kind))
      ) {
        this.mark(slot, "OwnDora");
      }
    }
  }

  override setElementVisible(elementId: UIElementRef, visible: boolean): void {
    const index = this.elementIds.indexOf(elementId);
    if (index < 0) return;
    const obj = this.elementObjects[index];
    if (obj) {
      obj.SetActive(visible);
    }
  }

  override updateText(elementId: UIElementRef, text: string): void {
    const index = this.elementIds.indexOf(elementId);
    if (index < 0) return;
    const ugui = this.elementTextUGUIs[index];
    if (ugui) {
      ugui.text = text;
      return;
    }
    const mesh = this.elementTextMeshes[index];
    if (mesh) {
      mesh.text = text;
    }
  }

  override setCurrentPlayerIndicator(playerIndex: PlayerIndex): void {
    this.applyCurrentPlayerIndicator(Number(playerIndex));
  }

  clearCurrentPlayerIndicator(): void {
    this.applyCurrentPlayerIndicator(-1);
  }

  private applyCurrentPlayerIndicator(target: number): void {
    for (let i = 0; i < this.currentPlayerIndicators.length; i++) {
      const obj = this.currentPlayerIndicators[i];
      const show = i === target;
      if (obj && obj.activeSelf !== show) {
        obj.SetActive(show);
      }
    }
  }

  override showRiichiStick(playerIndex: PlayerIndex, show: boolean): void {
    const idx = Number(playerIndex);
    if (idx < 0 || idx >= this.riichiStickObjects.length) return;
    const obj = this.riichiStickObjects[idx];
    if (obj && obj.activeSelf !== show) {
      obj.SetActive(show);
    }
  }

  // ---------------------------------------------------------------------------
  // Additional rendering helpers (not part of base interface)
  // ---------------------------------------------------------------------------

  beginKitas(playerIndex: PlayerIndex, count: UdonInt): void {
    const root = this.kitaRoot(playerIndex);
    if (!root) return;
    this.invalidateTileGuides();
    this.ensureGroup(
      this.kitaTileObjects,
      Number(playerIndex),
      Number(count),
      root,
    );
  }

  setKitaTile(
    playerIndex: PlayerIndex,
    tileIndex: UdonInt,
    tileCode: string,
  ): void {
    if (!this.kitaRoot(playerIndex)) return;
    const i = Number(tileIndex);
    const slot = this.groupTile(this.kitaTileObjects, Number(playerIndex), i);
    if (!slot) return;
    this.invalidateTileGuides();
    slot.replaceFace(tileCode);
    this.placeRowTile(
      slot,
      UdonTypeConverters.toUdonFloat(this.kitaSpacing * i),
    );
    this.applyAppearance(slot, tileCode, false);
  }

  beginDoraIndicators(count: UdonInt): void {
    const root = this.doraRoot;
    if (root === null) {
      this.prepareRoot(this.presentedDoraRoot, root);
      return;
    }
    this.invalidateTileGuides();
    this.presentedDoraRoot.complete(root);
    this.ensureSingleGroup(this.doraTileObjects, Number(count), root);
  }

  setDoraIndicator(tileIndex: UdonInt, tileCode: string): void {
    if (this.doraRoot === null) {
      this.prepareRoot(this.presentedDoraRoot, this.doraRoot);
      return;
    }
    const i = Number(tileIndex);
    if (i < 0 || i >= this.doraTileObjects.length) return;
    const slot = this.doraTileObjects[i];
    if (!slot) return;
    this.invalidateTileGuides();
    slot.replaceFace(tileCode);
    this.placeRowTile(
      slot,
      UdonTypeConverters.toUdonFloat(this.handSpacing * i),
    );
    this.applyAppearance(slot, tileCode, false);
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  // The Inspector owns these arrays, so the compiler admits only indexed reads and `length` on
  // them; passing the array itself to a helper is rejected. The helper takes the length instead.
  private rootIndex(rootCount: number, playerIndex: PlayerIndex): number {
    const idx = Number(playerIndex);
    if (idx < 0 || idx >= rootCount) return -1;
    return idx;
  }

  private handRoot(playerIndex: PlayerIndex): Transform | null {
    const idx = this.rootIndex(this.handRoots.length, playerIndex);
    return idx < 0 ? null : (this.handRoots[idx] ?? null);
  }

  private discardRoot(playerIndex: PlayerIndex): Transform | null {
    const idx = this.rootIndex(this.discardRoots.length, playerIndex);
    return idx < 0 ? null : (this.discardRoots[idx] ?? null);
  }

  private meldRoot(playerIndex: PlayerIndex): Transform | null {
    const idx = this.rootIndex(this.meldRoots.length, playerIndex);
    return idx < 0 ? null : (this.meldRoots[idx] ?? null);
  }

  private kitaRoot(playerIndex: PlayerIndex): Transform | null {
    const idx = this.rootIndex(this.kitaRoots.length, playerIndex);
    return idx < 0 ? null : (this.kitaRoots[idx] ?? null);
  }

  private placeTile(
    slot: DrawnSlot,
    position: Vector3,
    yaw: UdonFloat,
    standing = false,
  ): void {
    this.movePosition(slot, position);
    this.rotateTile(slot, yaw, standing);
  }

  private rotateTile(slot: DrawnSlot, yaw: UdonFloat, standing: boolean): void {
    if (slot.placedYaw === yaw && slot.placedStanding === standing) return;
    slot.placedYaw = yaw;
    slot.placedStanding = standing;
    // Upright hand: atlas face +Y points toward local -Z (seat) and glyph top
    // +Z points up. A flat atlas glyph then already reads upright from the seat;
    // the top face of the plain cube has its glyph the other way round.
    const object = slot.object;
    if (object === null) return;
    const halfTurn = this.usesAtlasVisuals() ? 0 : 180;
    object.transform.localRotation = Quaternion.Euler(
      UdonTypeConverters.toUdonFloat(standing ? -90 : 0),
      UdonTypeConverters.toUdonFloat(standing ? 0 : yaw + halfTurn),
      UdonTypeConverters.toUdonFloat(0),
    );
  }

  private placeRowTile(slot: DrawnSlot, x: UdonFloat): void {
    this.placeTile(
      slot,
      new Vector3(
        x,
        UdonTypeConverters.toUdonFloat(0),
        UdonTypeConverters.toUdonFloat(0),
      ),
      UdonTypeConverters.toUdonFloat(0),
    );
  }

  private ensureGroup(
    groups: DrawnSlot[][],
    playerIndex: number,
    count: number,
    root: Transform,
  ): void {
    const list: DrawnSlot[] | undefined = groups[playerIndex];
    if (!list) return;
    this.ensureSingleGroup(list, count, root);
  }

  private groupTile(
    groups: DrawnSlot[][],
    playerIndex: number,
    tileIndex: number,
  ): DrawnSlot | null {
    const list: DrawnSlot[] | undefined = groups[playerIndex];
    if (!list) return null;
    if (tileIndex < 0 || tileIndex >= list.length) return null;
    return list[tileIndex] ?? null;
  }

  private ensureSingleGroup(
    list: DrawnSlot[],
    count: number,
    root: Transform,
  ): DrawnSlot[] {
    const previousLength = list.length;
    while (list.length < count) {
      const obj = this.spawnTile(root);
      list.push(obj);
    }
    while (list.length > count) {
      const obj = list.pop();
      if (obj) this.recycleTile(obj);
    }

    // spawnTile already binds added slots. Retained ones may have been moved
    // or disabled, but ordinary tail growth does not change those bindings.
    for (let i = 0; i < list.length && i < previousLength; i++) {
      const slot = list[i];
      if (slot) {
        const object = slot.object;
        if (object === null) continue;
        this.reparentTile(slot, object, root, true);
        if (!object.activeSelf) object.SetActive(true);
      }
    }

    return list;
  }

  private reparentTile(
    slot: DrawnSlot,
    object: GameObject,
    root: Transform,
    retainPose: boolean,
  ): void {
    const transform = object.transform;
    if (transform.parent === root) return;
    // Unity preserves world pose/scale: a local-pose cache no longer describes the object.
    transform.SetParent(root);
    const x = slot.placedX;
    const y = slot.placedY;
    const z = slot.placedZ;
    const yaw = slot.placedYaw;
    slot.placedX = Number.NaN;
    slot.placedY = Number.NaN;
    slot.placedZ = Number.NaN;
    slot.placedYaw = Number.NaN;
    if (!retainPose) return;
    // A retained face may skip the usual placement call, so restore only the known parts.
    if (!Number.isNaN(x) && !Number.isNaN(y) && !Number.isNaN(z))
      this.movePosition(
        slot,
        new Vector3(
          UdonTypeConverters.toUdonFloat(x),
          UdonTypeConverters.toUdonFloat(y),
          UdonTypeConverters.toUdonFloat(z),
        ),
      );
    if (!Number.isNaN(yaw))
      this.rotateTile(
        slot,
        UdonTypeConverters.toUdonFloat(yaw),
        slot.placedStanding,
      );
  }

  private spawnTile(root: Transform): DrawnSlot {
    let slot = this.pool.pop();
    // A pooled tile can have been destroyed from outside; drop it.
    while (slot !== undefined && slot.object === null) slot = this.pool.pop();
    const spawned = slot ?? this.instantiateUnassignedTile();
    const object = spawned.object;
    if (object !== null) {
      this.reparentTile(spawned, object, root, false);
      object.SetActive(true);
    }
    return spawned;
  }

  private instantiateUnassignedTile(): DrawnSlot {
    const prefab = this.tilePrefab;
    if (prefab === null) {
      console.error("[VRChatTileRenderer] tilePrefab is not assigned");
    }
    const object =
      prefab === null ? null : VRChatTileRenderer.VRCInstantiate(prefab);
    // A custom prefab can carry a live hand index. The renderer assigns input
    // only when it places the tile into the local hand, never for public groups.
    const slot = new DrawnSlot(
      object,
      object === null ? null : object.GetComponent(Renderer),
      object === null ? null : object.GetComponent<TileInteractRelay>(),
    );
    this.assignTileIndex(slot, UdonTypeConverters.toUdonInt(-1));
    return slot;
  }

  private recycleTile(slot: DrawnSlot): void {
    slot.replaceFace("");
    this.releaseAtlasVisual(slot);
    const obj = slot.object;
    // A destroyed tile is not pooled.
    if (obj === null) return;
    obj.SetActive(false);
    // A public group can reuse this object without assigning a hand slot.
    this.assignTileIndex(slot, UdonTypeConverters.toUdonInt(-1));
    if (this.poolRoot) {
      this.reparentTile(slot, obj, this.poolRoot, false);
    }
    this.pool.push(slot);
  }

  private usesAtlasVisuals(): boolean {
    return (
      this.tileAtlasVisuals.length === this.tileCodes.length + 2 &&
      this.poolRoot !== null
    );
  }

  private applyAppearance(
    slot: DrawnSlot,
    tileCode: string,
    faceDown: boolean,
  ): void {
    const count = this.tileCodes.length;
    if (this.usesAtlasVisuals()) {
      // Resolve concealment before the code. A hidden tile must never acquire
      // a visible face mesh, even for malformed or recycled input.
      const codeIndex = faceDown ? -1 : this.tileCodes.indexOf(tileCode);
      const index = faceDown ? count + 1 : codeIndex < 0 ? count : codeIndex;
      if (slot.atlasVisualIndex === index && slot.atlasVisual !== null) return;
      this.releaseAtlasVisual(slot);
      const source = this.tileAtlasVisuals[index];
      if (!source) return;
      while (this.atlasVisualPools.length <= index)
        this.atlasVisualPools.push([]);
      const pool = this.atlasVisualPools[index];
      if (pool === undefined) return;
      const object = slot.object;
      if (object === null) return;
      let pooled = pool.pop();
      // A pooled visual can have been destroyed from outside; drop it.
      while (pooled === null) pooled = pool.pop();
      const visual = pooled ?? VRChatTileRenderer.VRCInstantiate(source);
      visual.transform.SetParent(object.transform, false);
      visual.SetActive(true);
      slot.atlasVisual = visual;
      slot.atlasVisualIndex = index;
      return;
    }
    this.applyMaterial(slot, tileCode, faceDown);
  }

  private releaseAtlasVisual(slot: DrawnSlot): void {
    const visual = slot.atlasVisual;
    if (visual === null) return;
    visual.SetActive(false);
    visual.transform.SetParent(this.poolRoot, false);
    const pool = this.atlasVisualPools[slot.atlasVisualIndex];
    if (pool !== undefined) pool.push(visual);
    slot.atlasVisual = null;
    slot.atlasVisualIndex = -1;
  }

  private applyMaterial(
    slot: DrawnSlot,
    tileCode: string,
    faceDown: boolean,
  ): void {
    const renderer = slot.meshRenderer;
    if (!renderer) return;
    const mat = this.resolveMaterial(tileCode, faceDown);
    if (mat && mat !== slot.material) {
      renderer.material = mat;
      slot.material = mat;
    }
  }

  private resolveMaterial(
    tileCode: string,
    faceDown: boolean,
  ): Material | null {
    if (faceDown && this.tileBackMaterial) {
      return this.tileBackMaterial;
    }
    const idx = this.tileCodes.indexOf(tileCode);
    if (idx >= 0 && idx < this.tileMaterials.length) {
      return this.tileMaterials[idx] ?? null;
    }
    return this.tileMaterials.length > 0
      ? (this.tileMaterials[0] ?? null)
      : null;
  }

  private assignTileIndex(slot: DrawnSlot, tileIndex: UdonInt): void {
    if (slot.placedTileIndex === tileIndex) return;
    slot.placedTileIndex = tileIndex;
    const relay = slot.relay;
    if (relay) {
      relay.setTileIndex(tileIndex);
    }
  }
}
