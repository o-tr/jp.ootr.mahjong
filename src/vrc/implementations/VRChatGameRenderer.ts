/**
 * VRChatGameRenderer
 *
 * IUIRenderer 実装。座席と卓の表示データを 3D牌表示に変換し、
 * VRChatTileRenderer に委譲する。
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
import type {
  TextMeshPro,
  TextMeshProUGUI,
} from "@ootr/typeudon/stubs/UnityTypes";
import type {
  DiscardDisplayData,
  IRoundResultConfirmation,
  IUIRenderer,
  MeldDisplayData,
  RoundResultDisplayData,
  SeatDisplayData,
  SeatNamesData,
  TableDisplayData,
} from "../../core/application/ports/IUIRenderer";
import { Tile } from "../../core/domain/value-objects/Tile";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import {
  PlayerIndex,
  PlayerIndexHelpers,
} from "../../core/network/types/PlayerIndex";
import { tileReading } from "../localization/TileReading";
import { orderHandCodes } from "../utils/HandOrder";
import type { VRChatPlayerInfoDisplay } from "./VRChatPlayerInfoDisplay";
import type { VRChatResultDisplay } from "./VRChatResultDisplay";
import type { VRChatStatusIndicator } from "./VRChatStatusIndicator";
import type { VRChatTableCenterDisplay } from "./VRChatTableCenterDisplay";
import type { VRChatTileRenderer } from "./VRChatTileRenderer";

@UdonBehaviour()
export class VRChatGameRenderer
  extends TypeUdonBehaviour
  implements IUIRenderer, IRoundResultConfirmation
{
  @SerializeField
  private tileRenderer: VRChatTileRenderer | null = null;

  @SerializeField
  private messageTextUGUI: TextMeshProUGUI | null = null;

  @SerializeField
  private messageTextMesh: TextMeshPro | null = null;

  @SerializeField
  private errorTextUGUI: TextMeshProUGUI | null = null;

  @SerializeField
  private errorTextMesh: TextMeshPro | null = null;

  @SerializeField
  private tableCenterDisplay: VRChatTableCenterDisplay | null = null;

  @SerializeField
  private playerInfoDisplay: VRChatPlayerInfoDisplay | null = null;

  @SerializeField
  private statusIndicator: VRChatStatusIndicator | null = null;

  @SerializeField
  private resultDisplay: VRChatResultDisplay | null = null;

  @SerializeField
  private tileReadingText: TextMeshProUGUI | null = null;

  @SerializeField
  private largeTileReadingText: TextMeshProUGUI | null = null;

  private showTileReadings = false;
  private largeTileReadings = false;
  private readingHand: UdonInt[] = [];

  private localFuriten = false;
  private localRiichiFuriten = false;
  private localPlayerIndex: UdonInt = UdonTypeConverters.toUdonInt(0);
  private observerMode = false;
  private localContextReady = false;
  private turnActive = true;
  private lastTurnIndex: PlayerIndex | null = null;

  private guideSeatCount = UdonTypeConverters.toUdonInt(0);
  private handsPublic = false;
  private renderedHands: UdonInt[][] = [[], [], [], []];
  private renderedDora: UdonInt[] = [];
  private renderedDiscards: UdonInt[][] = [[], [], [], []];
  private renderedMelds: UdonInt[][] = [[], [], [], []];
  private renderedKitas: UdonInt[][] = [[], [], [], []];
  private playerInfoReady: boolean[] = [false, false, false, false];
  private renderedNames: string[] = ["", "", "", ""];
  private renderedScores: UdonInt[] = [
    UdonTypeConverters.toUdonInt(0),
    UdonTypeConverters.toUdonInt(0),
    UdonTypeConverters.toUdonInt(0),
    UdonTypeConverters.toUdonInt(0),
  ];
  private renderedWinds: string[] = ["", "", "", ""];
  private renderedDealers: boolean[] = [false, false, false, false];
  private roundInfoReady = false;
  private englishRoundInfo = false;
  private renderedRoundWind = "";
  private renderedRoundNumber = UdonTypeConverters.toUdonInt(0);
  private renderedHonba = UdonTypeConverters.toUdonInt(0);
  private renderedRiichiSticks = UdonTypeConverters.toUdonInt(0);
  private renderedWallRemaining = UdonTypeConverters.toUdonInt(0);
  private displaysVisible = false;
  private displayedSeatCount: UdonInt = UdonTypeConverters.toUdonInt(0);

  setShowTileReadings(showReadings: boolean): void {
    // Only a configured reading strip needs the automatic order. Keep the
    // visibility choice even on tables that omit both optional layouts.
    this.getTileRenderer()?.setLocalHandOrderLocked(
      showReadings && this.hasTileReadingLayout(),
    );
    this.showTileReadings = showReadings;
    this.refreshTileReadings();
  }

  toggleTileReadings(): void {
    this.setShowTileReadings(!this.showTileReadings);
  }

  setLargeTileReadings(large: boolean): void {
    if (this.largeTileReadings === large) return;
    this.largeTileReadings = large;
    this.refreshTileReadings();
  }

  toggleLargeTileReadings(): void {
    this.setLargeTileReadings(!this.largeTileReadings);
  }

  private hasTileReadingLayout(): boolean {
    return this.tileReadingText !== null || this.largeTileReadingText !== null;
  }

  private refreshTileReadings(): void {
    // World authors place the two text-only layouts independently. Never move
    // shared geometry or change the player's selection to switch between them.
    const normal = this.tileReadingText;
    const large = this.largeTileReadingText;
    if (normal === null && large === null) return;
    const expanded =
      large !== null && (this.largeTileReadings || normal === null);
    const text = this.showTileReadings
      ? tileReading(this.readingHand, expanded, this.englishRoundInfo)
      : "";
    if (expanded && large !== null) {
      if (normal !== null) normal.text = "";
      large.text = text;
    } else if (normal !== null) {
      if (large !== null) large.text = "";
      normal.text = text;
    }
  }

  setLocalPlayerIndex(index: UdonInt): void {
    if (
      !this.localContextReady ||
      this.observerMode ||
      this.localPlayerIndex !== index
    ) {
      this.invalidateHands();
    }
    this.localPlayerIndex = index;
    this.observerMode = false;
    this.localContextReady = true;
    this.getTileRenderer()?.setLocalPlayerIndex(index);
    if (this.resultDisplay) this.resultDisplay.setLocalSeat(index);
  }

  setObserverMode(enabled: boolean): void {
    if (!this.localContextReady || this.observerMode !== enabled) {
      this.invalidateHands();
    }
    this.observerMode = enabled;
    this.localContextReady = true;
    if (enabled) {
      this.getTileRenderer()?.setLocalPlayerIndex(null);
      if (this.resultDisplay) this.resultDisplay.clearLocalSeat();
    }
  }

  /** Seats occupied by people confirm a round result; CPU seats do not. */
  setResultSeatRequired(seat: UdonInt, required: boolean): void {
    if (this.resultDisplay) {
      this.resultDisplay.setSeatRequired(seat, required);
    }
  }

  /** Tells the seat's confirmation flag which player may own it. */
  setResultSeatPlayerId(seat: UdonInt, playerId: string): void {
    if (this.resultDisplay) {
      this.resultDisplay.setSeatPlayerId(seat, playerId);
    }
  }

  hideResultDisplay(): void {
    if (this.resultDisplay) this.resultDisplay.hide();
  }

  /**
   * Whether a seat is currently to act. The game state carries a current seat
   * in every phase, so the caller that knows the phase turns the turn markers
   * of the status displays off outside play.
   */
  setTurnActive(active: boolean): void {
    if (this.turnActive !== active) {
      this.invalidateTilePresentation();
      if (!active && this.statusIndicator)
        this.statusIndicator.hideFuritenWarning();
    }
    this.turnActive = active;
    this.applyTurnMarkers();
  }

  // The phase and the game state reach this renderer through separate
  // listeners in either order, so the markers are re-applied on both events
  // from the last seat rendered instead of waiting for the next state.
  private applyTurnMarkers(): void {
    let turnIndex = this.turnActive ? this.lastTurnIndex : null;
    if (
      turnIndex !== null &&
      ((this.displayedSeatCount > 0n && turnIndex >= this.displayedSeatCount) ||
        (this.guideSeatCount > 0n && turnIndex >= this.guideSeatCount))
    ) {
      turnIndex = null;
    }
    if (turnIndex === null) {
      this.getTileRenderer()?.clearCurrentPlayerIndicator();
    } else {
      this.getTileRenderer()?.setCurrentPlayerIndicator(turnIndex);
    }
    if (this.tableCenterDisplay) {
      if (turnIndex === null) {
        this.tableCenterDisplay.clearCurrentTurn();
      } else {
        this.tableCenterDisplay.updateCurrentTurn(turnIndex);
      }
    }
    if (this.playerInfoDisplay) {
      if (turnIndex === null) {
        this.playerInfoDisplay.clearCurrentTurn();
      } else {
        this.playerInfoDisplay.updateCurrentTurn(turnIndex);
      }
    }
  }

  setStatusDisplaysVisible(visible: boolean, seatCount: UdonInt): void {
    const seatCountChanged = this.displayedSeatCount !== seatCount;
    if (this.displaysVisible !== visible || seatCountChanged) {
      this.invalidateTilePresentation();
    }
    this.displaysVisible = visible;
    this.displayedSeatCount = seatCount;
    if (this.tableCenterDisplay) this.tableCenterDisplay.setVisible(visible);
    if (this.playerInfoDisplay) {
      this.playerInfoDisplay.setVisible(visible, seatCount);
    }
    if (seatCountChanged) this.applyTurnMarkers();
  }

  getTileRenderer(): VRChatTileRenderer | null {
    const tileRenderer = this.tileRenderer;
    if (tileRenderer === null) {
      console.error("[VRChatGameRenderer] tileRenderer is not assigned");
    }
    return tileRenderer;
  }

  renderSeat(seat: SeatDisplayData): void {
    if (this.guideSeatCount !== seat.seatCount) {
      const retiresNorth =
        this.guideSeatCount === PlayerCount.Four &&
        seat.seatCount === PlayerCount.Three;
      if (this.hasTileReadingLayout() && this.guideSeatCount !== 0n)
        this.invalidateHands();
      this.guideSeatCount = seat.seatCount;
      this.getTileRenderer()?.setGuideSeatCount(seat.seatCount);
      // The presenter only visits seats in the latest snapshot. It may not
      // have seen the empty lobby that would otherwise clear the fourth seat.
      if (retiresNorth) this.invalidateSeatTiles(PlayerIndex.North);
    }
    const playerIndex = PlayerIndexHelpers.toPlayerIndex(seat.index);
    if (playerIndex === null) return;
    // A real 1m and a concealed placeholder both have code zero. Presentation
    // can also arrive before the separate turn marker update.
    if (this.handsPublic !== seat.handsPublic) {
      this.handsPublic = seat.handsPublic;
      this.invalidateHands();
    }
    const shouldReveal = seat.handsPublic || this.isLocalSeat(seat);

    const previousHand: UdonInt[] | undefined =
      this.renderedHands[Number(playerIndex)];
    if (
      previousHand === undefined ||
      !this.matchesSnapshot(previousHand, seat.hand)
    ) {
      this.renderHand(playerIndex, seat.hand, !shouldReveal);
      if (previousHand !== undefined)
        this.rememberTiles(previousHand, seat.hand);
    }
    this.renderDiscards(playerIndex, seat.discards);
    this.renderMelds(playerIndex, seat.melds, seat.seatCount);
    this.renderKitas(playerIndex, seat.kitas);

    this.getTileRenderer()?.showRiichiStick(playerIndex, seat.isRiichi);

    this.renderPlayerInfo(
      playerIndex,
      seat.name,
      seat.score,
      seat.wind,
      seat.isDealer,
    );
    if (!seat.handsPublic && this.isLocalSeat(seat)) {
      this.localFuriten = seat.isTemporaryFuriten || seat.isRiichiFuriten;
      this.localRiichiFuriten = seat.isRiichiFuriten;
    }
  }

  renderTable(table: TableDisplayData): void {
    if (!this.matchesSnapshot(this.renderedDora, table.doraIndicators)) {
      this.renderDoraIndicators(table.doraIndicators);
      this.rememberTiles(this.renderedDora, table.doraIndicators);
    }
    this.renderRoundInfo(table);
    this.lastTurnIndex = PlayerIndexHelpers.toPlayerIndex(
      table.currentPlayerIndex,
    );
    this.applyTurnMarkers();
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null || !tileRenderer.finishTilePresentation()) {
      // A display that did not receive the indicators cannot justify caching
      // them. The next successful presentation must redraw every face.
      this.forgetTiles(this.renderedDora);
    }

    if (this.statusIndicator) {
      // A completed hand can still carry the last accepted furiten flags.
      if (this.turnActive && this.localFuriten) {
        this.statusIndicator.showFuritenWarning(this.localRiichiFuriten);
      } else {
        this.statusIndicator.hideFuritenWarning();
      }
    }
    // The next round of renderSeat decides again; a seat that is not drawn
    // must not keep the warning of an earlier table.
    this.localFuriten = false;
    this.localRiichiFuriten = false;
  }

  renderSeatNames(seatNames: SeatNamesData): void {
    for (const seat of seatNames.seats) {
      const playerIndex = PlayerIndexHelpers.toPlayerIndex(seat.index);
      if (playerIndex === null) continue;
      this.renderPlayerInfo(
        playerIndex,
        seat.name,
        seat.score,
        seat.wind,
        seat.isDealer,
      );
    }
  }

  private renderPlayerInfo(
    playerIndex: PlayerIndex,
    name: string,
    score: UdonInt,
    wind: string,
    isDealer: boolean,
  ): void {
    if (!this.playerInfoDisplay) return;
    const index = Number(playerIndex);
    const inCache = index >= 0 && index < this.playerInfoReady.length;
    if (
      inCache &&
      this.playerInfoReady[index] &&
      this.renderedNames[index] === name &&
      this.renderedScores[index] === score &&
      this.renderedWinds[index] === wind &&
      this.renderedDealers[index] === isDealer
    ) {
      return;
    }
    this.playerInfoDisplay.updatePlayerInfoLocalized(
      playerIndex,
      name,
      score,
      wind,
      isDealer,
      this.englishRoundInfo,
    );
    if (inCache) {
      this.renderedNames[index] = name;
      this.renderedScores[index] = score;
      this.renderedWinds[index] = wind;
      this.renderedDealers[index] = isDealer;
      this.playerInfoReady[index] = true;
    }
  }

  private renderRoundInfo(table: TableDisplayData): void {
    if (!this.tableCenterDisplay) return;
    if (
      this.roundInfoReady &&
      this.renderedRoundWind === table.roundWind &&
      this.renderedRoundNumber === table.roundNumber &&
      this.renderedHonba === table.honba &&
      this.renderedRiichiSticks === table.riichiSticks &&
      this.renderedWallRemaining === table.wallRemaining
    ) {
      return;
    }
    this.renderedRoundWind = table.roundWind;
    this.renderedRoundNumber = table.roundNumber;
    this.renderedHonba = table.honba;
    this.renderedRiichiSticks = table.riichiSticks;
    this.renderedWallRemaining = table.wallRemaining;
    this.roundInfoReady = true;
    this.refreshRoundInfo();
  }

  setRoundInfoLanguage(english: boolean): void {
    if (this.englishRoundInfo === english) return;
    this.englishRoundInfo = english;
    this.refreshRoundInfo();
    const playerInfo = this.playerInfoDisplay;
    if (playerInfo) {
      // Reformat the last raw seat wind without repainting names, scores or turn markers.
      for (let index = 0; index < this.renderedWinds.length; index++) {
        if (!this.playerInfoReady[index]) continue;
        const wind = this.renderedWinds[index];
        if (wind === undefined) continue;
        playerInfo.updateSeatWind(
          UdonTypeConverters.toUdonInt(index),
          wind,
          english,
        );
      }
    }
    if (this.statusIndicator) {
      this.statusIndicator.setFuritenWarningLanguage(english);
    }
    if (this.showTileReadings) this.refreshTileReadings();
  }

  /** Reformat cached public counters without refreshing other table displays. */
  private refreshRoundInfo(): void {
    if (!this.roundInfoReady || !this.tableCenterDisplay) return;
    this.tableCenterDisplay.updateRoundInfo(
      this.renderedRoundWind,
      this.renderedRoundNumber,
      this.renderedHonba,
      this.renderedRiichiSticks,
      this.renderedWallRemaining,
      this.englishRoundInfo,
    );
  }

  renderMessage(message: string): void {
    if (this.messageTextUGUI) {
      this.messageTextUGUI.text = message;
    } else if (this.messageTextMesh) {
      this.messageTextMesh.text = message;
    }
  }

  renderError(error: string): void {
    if (this.errorTextUGUI) {
      this.errorTextUGUI.text = error;
    } else if (this.errorTextMesh) {
      this.errorTextMesh.text = error;
    }
  }

  renderRoundResult(resultData: RoundResultDisplayData): void {
    const display = this.resultDisplay;
    if (!display) return;

    display.beginResult(
      resultData.title,
      resultData.subtitle,
      resultData.resultId,
      resultData.heading ?? "",
      resultData.matchEnded ?? false,
      resultData.drawReason ?? "",
    );
    for (let i = 0; i < resultData.winners.length; i++) {
      const winner = resultData.winners[i];
      if (winner === undefined) continue;
      display.setScoredWinnerWithPoints(
        UdonTypeConverters.toUdonInt(i),
        winner.playerName,
        winner.yakuList,
        winner.hanFu,
        winner.points,
        winner.han ?? -1,
        winner.fu ?? -1,
        winner.pointValue ?? -1,
        winner.englishYakuList ?? winner.yakuList,
      );
    }
    for (let i = 0; i < resultData.tenpaiStatuses.length; i++) {
      const status = resultData.tenpaiStatuses[i];
      if (status === undefined) continue;
      display.setTenpaiStatus(
        UdonTypeConverters.toUdonInt(i),
        status.playerName,
        status.isTenpai,
      );
    }
    for (let i = 0; i < resultData.scoreChanges.length; i++) {
      const change = resultData.scoreChanges[i];
      if (change === undefined) continue;
      display.setScoreChange(
        UdonTypeConverters.toUdonInt(i),
        change.playerName,
        change.oldScore,
        change.newScore,
        change.delta,
        change.finalRank ?? 0,
      );
    }
    display.show();
  }

  /** With no result panel in the scene there is nothing anyone could confirm. */
  isRoundResultConfirmed(): boolean {
    return !this.resultDisplay || this.resultDisplay.isAllConfirmed();
  }

  clearScreen(): void {
    this.invalidateTilePresentation();
    this.renderMessage("");
    this.renderError("");
  }

  // ---------------------------------------------------------------------------
  // Tile rendering
  // ---------------------------------------------------------------------------

  // The tile renderer is another behaviour, and the TypeUdon compiler rejects
  // an array or tuple argument in a call between behaviours, so each tile
  // crosses as its own call of scalars instead of one list per group.

  private renderHand(
    playerIndex: PlayerIndex,
    hand: readonly UdonInt[],
    faceDown: boolean,
  ): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    tileRenderer.beginHandTiles(
      playerIndex,
      UdonTypeConverters.toUdonInt(hand.length),
    );
    const ordered = orderHandCodes(hand);
    // Only a seated local player gets a reading of their hand.
    // Keep it available for a toggle between two identical hand snapshots.
    if (
      this.hasTileReadingLayout() &&
      this.localContextReady &&
      !this.observerMode &&
      !this.handsPublic &&
      !faceDown &&
      this.turnActive &&
      this.displaysVisible &&
      this.guideSeatCount === this.displayedSeatCount &&
      playerIndex === this.localPlayerIndex &&
      playerIndex >= 0n &&
      playerIndex < this.guideSeatCount
    ) {
      this.readingHand = ordered;
      if (this.showTileReadings) this.refreshTileReadings();
    }
    for (let i = 0; i < ordered.length; i++) {
      const code = ordered[i];
      // The loop bound already excludes this for every index, so the branch
      // never runs. It is not dropped because typeudon does not treat
      // `i < hand.length` as proof that the element exists and otherwise
      // refuses to pass it where UdonInt is declared.
      if (code === undefined) {
        continue;
      }
      tileRenderer.setHandTile(
        playerIndex,
        UdonTypeConverters.toUdonInt(i),
        Tile.fromCode(code).toString(),
        faceDown,
        !this.handsPublic,
      );
    }
  }

  private renderDiscards(
    playerIndex: PlayerIndex,
    discards: DiscardDisplayData[],
  ): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    const snapshot: UdonInt[] | undefined =
      this.renderedDiscards[Number(playerIndex)];
    const presentation = tileRenderer.preparePublicTileRow(
      playerIndex,
      "discard",
    );
    if (presentation !== "current") this.forgetTiles(snapshot);
    if (presentation === "missing") return;
    const count = discards.length;
    const resized = snapshot === undefined || snapshot.length !== count * 2 + 1;
    if (resized) {
      tileRenderer.beginDiscardPool(
        playerIndex,
        UdonTypeConverters.toUdonInt(count),
      );
    }

    let changed = resized;
    for (let i = 0; i < count; i++) {
      const discard = discards[i];
      if (discard === undefined) continue;
      const marker = UdonTypeConverters.toUdonInt(discard.isRiichi ? 1 : 0);
      const offset = i * 2 + 1;
      if (
        snapshot !== undefined &&
        snapshot[offset] === discard.tileCode &&
        snapshot[offset + 1] === marker
      ) {
        continue;
      }
      changed = true;
      tileRenderer.setDiscardTile(
        playerIndex,
        UdonTypeConverters.toUdonInt(i),
        Tile.fromCode(discard.tileCode).toString(),
        UdonTypeConverters.toUdonFloat(discard.isRiichi ? 90 : 0),
      );
    }

    if (changed) tileRenderer.completePublicTileRow(playerIndex, "discard");
    if (changed && snapshot !== undefined) {
      while (snapshot.length > 0) snapshot.pop();
      snapshot.push(UdonTypeConverters.toUdonInt(count));
      for (const discard of discards) {
        snapshot.push(discard.tileCode);
        snapshot.push(UdonTypeConverters.toUdonInt(discard.isRiichi ? 1 : 0));
      }
    }
  }

  private renderMelds(
    ownerIndex: PlayerIndex,
    melds: MeldDisplayData[],
    seatCount: UdonInt,
  ): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    const snapshot: UdonInt[] | undefined =
      this.renderedMelds[Number(ownerIndex)];
    const presentation = tileRenderer.preparePublicTileRow(ownerIndex, "meld");
    if (presentation !== "current") this.forgetTiles(snapshot);
    if (presentation === "missing") return;
    if (
      snapshot !== undefined &&
      this.matchesMelds(snapshot, melds, seatCount)
    ) {
      return;
    }
    const playerCount = Number(seatCount);
    let tileCount = 0;
    for (const meld of melds) {
      tileCount += meld.tiles.length;
    }
    tileRenderer.beginMelds(
      ownerIndex,
      UdonTypeConverters.toUdonInt(tileCount),
    );
    for (const meld of melds) {
      this.renderMeld(ownerIndex, meld, playerCount);
    }
    tileRenderer.completePublicTileRow(ownerIndex, "meld");
    if (snapshot !== undefined) this.rememberMelds(snapshot, melds, seatCount);
  }

  // Only chi ordering and the two kan presentations change how the same tiles
  // are drawn. The other groups share the same renderer path.
  private visualMeldKind(meld: MeldDisplayData): UdonInt {
    let kind = 0;
    if (meld.type === "chi") kind = 1;
    else if (meld.type === "kan" && meld.kanType === "ankan") kind = 2;
    else if (meld.type === "kan" && meld.kanType === "kakan") kind = 3;
    return UdonTypeConverters.toUdonInt(kind);
  }

  private matchesMelds(
    snapshot: UdonInt[],
    melds: MeldDisplayData[],
    seatCount: UdonInt,
  ): boolean {
    if (snapshot[0] !== seatCount) return false;
    let offset = 1;
    for (const meld of melds) {
      const source = meld.sourcePlayerIndex;
      if (
        snapshot[offset] !== this.visualMeldKind(meld) ||
        snapshot[offset + 1] !==
          UdonTypeConverters.toUdonInt(source === null ? 0 : 1) ||
        snapshot[offset + 2] !== (source ?? UdonTypeConverters.toUdonInt(0)) ||
        snapshot[offset + 3] !== UdonTypeConverters.toUdonInt(meld.tiles.length)
      ) {
        return false;
      }
      offset += 4;
      for (const code of meld.tiles) {
        if (code === undefined || snapshot[offset] !== code) return false;
        offset++;
      }
    }
    return snapshot.length === offset;
  }

  private rememberMelds(
    snapshot: UdonInt[],
    melds: MeldDisplayData[],
    seatCount: UdonInt,
  ): void {
    while (snapshot.length > 0) snapshot.pop();
    snapshot.push(seatCount);
    for (const meld of melds) {
      const source = meld.sourcePlayerIndex;
      snapshot.push(this.visualMeldKind(meld));
      snapshot.push(UdonTypeConverters.toUdonInt(source === null ? 0 : 1));
      snapshot.push(source ?? UdonTypeConverters.toUdonInt(0));
      snapshot.push(UdonTypeConverters.toUdonInt(meld.tiles.length));
      for (const code of meld.tiles) {
        if (code !== undefined) snapshot.push(code);
      }
    }
  }

  private renderMeld(
    ownerIndex: PlayerIndex,
    meld: MeldDisplayData,
    playerCount: number,
  ): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    const tileStrs: string[] = [];
    for (let i = 0; i < meld.tiles.length; i++) {
      const code = meld.tiles[i];
      // Never undefined inside the loop bound; see renderHand.
      if (code === undefined) {
        continue;
      }
      tileStrs.push(Tile.fromCode(code).toString());
    }
    const calledIndex = this.getCalledTileIndex(
      meld.sourcePlayerIndex,
      ownerIndex,
      playerCount,
      tileStrs.length,
      meld.type === "kan" && meld.kanType === "kakan",
    );
    const called = tileStrs[0];
    let tiles = tileStrs;
    const isAnkan = meld.type === "kan" && meld.kanType === "ankan";
    if (calledIndex >= 0 && !isAnkan && called !== undefined) {
      // Only a sourced call has a sideways slot. The authority stores its
      // exact called face first; keep the other faces in their display order.
      const own = tileStrs.slice(1);
      const upright = meld.type === "chi" ? this.sortChiTiles(own) : own;
      tiles = [
        ...upright.slice(0, calledIndex),
        called,
        ...upright.slice(calledIndex),
      ];
    } else if (meld.type === "chi") {
      tiles = this.sortChiTiles(tileStrs);
    }
    const lastIndex = tiles.length - 1;
    // The tile added to a pon lies sideways on top of the called tile.
    const stacksLast =
      meld.type === "kan" &&
      meld.kanType === "kakan" &&
      tiles.length === 4 &&
      calledIndex >= 0 &&
      lastIndex !== calledIndex;

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (tile === undefined) continue;
      const stacked = stacksLast && i === lastIndex;
      const sideways = stacked || i === calledIndex;
      const offsetX = stacked
        ? tileRenderer.getMeldTileSpacing() * (lastIndex - calledIndex)
        : 0;
      const offsetY = stacked
        ? tileRenderer.getStackOffsetY()
        : UdonTypeConverters.toUdonFloat(0);
      tileRenderer.addMeldTile(
        ownerIndex,
        tile,
        isAnkan && (i === 0 || i === lastIndex),
        UdonTypeConverters.toUdonFloat(sideways ? 90 : 0),
        UdonTypeConverters.toUdonFloat(offsetX),
        offsetY,
        i === 0,
      );
    }
  }

  private renderKitas(
    playerIndex: PlayerIndex,
    kitas: readonly UdonInt[],
  ): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    const snapshot: UdonInt[] | undefined =
      this.renderedKitas[Number(playerIndex)];
    const presentation = tileRenderer.preparePublicTileRow(playerIndex, "kita");
    if (presentation !== "current") this.forgetTiles(snapshot);
    if (presentation === "missing") return;
    if (snapshot !== undefined && this.matchesSnapshot(snapshot, kitas)) return;
    if (snapshot === undefined || snapshot.length !== kitas.length + 1) {
      tileRenderer.beginKitas(
        playerIndex,
        UdonTypeConverters.toUdonInt(kitas.length),
      );
    }
    for (let i = 0; i < kitas.length; i++) {
      const code = kitas[i];
      // Never undefined inside the loop bound; see renderHand.
      if (
        code === undefined ||
        (snapshot !== undefined && snapshot[i + 1] === code)
      ) {
        continue;
      }
      tileRenderer.setKitaTile(
        playerIndex,
        UdonTypeConverters.toUdonInt(i),
        Tile.fromCode(code).toString(),
      );
    }
    tileRenderer.completePublicTileRow(playerIndex, "kita");
    if (snapshot !== undefined) this.rememberTiles(snapshot, kitas);
  }

  private renderDoraIndicators(indicators: readonly UdonInt[]): void {
    const tileRenderer = this.getTileRenderer();
    if (tileRenderer === null) return;
    // Like kita, retained slots keep their positions across a tail resize.
    // An invalidated snapshot lacks the count header and must rebuild even
    // an empty row, releasing any indicators from the previous round.
    if (this.renderedDora.length !== indicators.length + 1) {
      tileRenderer.beginDoraIndicators(
        UdonTypeConverters.toUdonInt(indicators.length),
      );
    }
    for (let i = 0; i < indicators.length; i++) {
      const code = indicators[i];
      if (code === undefined || this.renderedDora[i + 1] === code) {
        continue;
      }
      tileRenderer.setDoraIndicator(
        UdonTypeConverters.toUdonInt(i),
        Tile.fromCode(code).toString(),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private invalidateHands(): void {
    this.readingHand = [];
    this.refreshTileReadings();
    for (const hand of this.renderedHands) {
      while (hand.length > 0) hand.pop();
    }
  }

  private invalidateSeatTiles(playerIndex: PlayerIndex): void {
    const index = Number(playerIndex);
    this.forgetTiles(this.renderedHands[index]);
    this.forgetTiles(this.renderedDiscards[index]);
    this.forgetTiles(this.renderedMelds[index]);
    this.forgetTiles(this.renderedKitas[index]);
  }

  private forgetTiles(snapshot: UdonInt[] | undefined): void {
    if (snapshot === undefined) return;
    while (snapshot.length > 0) snapshot.pop();
  }

  private invalidateTilePresentation(): void {
    this.getTileRenderer()?.resetLocalHandPresentation();
    this.invalidateHands();
    this.roundInfoReady = false;
    for (let i = 0; i < this.playerInfoReady.length; i++) {
      this.playerInfoReady[i] = false;
    }
    while (this.renderedDora.length > 0) this.renderedDora.pop();
    for (const discards of this.renderedDiscards) {
      while (discards.length > 0) discards.pop();
    }
    for (const melds of this.renderedMelds) {
      while (melds.length > 0) melds.pop();
    }
    for (const kitas of this.renderedKitas) {
      while (kitas.length > 0) kitas.pop();
    }
  }

  private matchesSnapshot(
    snapshot: UdonInt[],
    codes: readonly UdonInt[],
  ): boolean {
    if (snapshot.length !== codes.length + 1) return false;
    for (let i = 0; i < codes.length; i++) {
      if (snapshot[i + 1] !== codes[i]) return false;
    }
    return true;
  }

  private rememberTiles(snapshot: UdonInt[], codes: readonly UdonInt[]): void {
    while (snapshot.length > 0) snapshot.pop();
    // A header distinguishes an already drawn empty group from an invalid cache.
    snapshot.push(UdonTypeConverters.toUdonInt(codes.length));
    for (const code of codes) {
      // A hole would shift later slots and could match a shorter row.
      // Force the next presentation to resize and repaint the whole group.
      if (code === undefined) {
        while (snapshot.length > 0) snapshot.pop();
        return;
      }
      snapshot.push(code);
    }
  }

  private isLocalSeat(seat: SeatDisplayData): boolean {
    if (!this.localContextReady) return false;
    return !this.observerMode && seat.index === this.localPlayerIndex;
  }

  private getCalledTileIndex(
    sourcePlayerIndex: UdonInt | null,
    ownerIndex: PlayerIndex,
    playerCount: number,
    tileCount: number,
    isAddedKan: boolean,
  ): number {
    if (sourcePlayerIndex === null || tileCount < 3) {
      return -1;
    }
    const owner = Number(ownerIndex);
    const source = Number(sourcePlayerIndex);
    const rel = (source - owner + playerCount) % playerCount;

    // The left-hand source takes the leftmost slot. An added kan keeps the
    // slot of the pon it grew from, with its fourth tile stacked on it.
    const leftmost = isAddedKan ? 2 : tileCount - 1;
    if (rel === 1) return 0;
    if (rel === playerCount - 1) return leftmost;
    if (playerCount === 4 && rel === 2) return 1;
    return -1;
  }

  private sortChiTiles(tiles: readonly string[]): string[] {
    const tileObjs: Tile[] = [];
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      // Never undefined inside the loop bound; see renderHand.
      if (tile === undefined) {
        continue;
      }
      tileObjs.push(Tile.parse(tile));
    }
    const sorted = Tile.sortTiles(tileObjs);
    const result: string[] = [];
    for (const tile of sorted) {
      result.push(tile.toString());
    }
    return result;
  }
}
