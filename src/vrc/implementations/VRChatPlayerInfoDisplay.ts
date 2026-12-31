/**
 * VRChatPlayerInfoDisplay
 *
 * 各席にプレイヤー名・スコア・風・親マーカー・手番ハイライトを表示する。
 * 席ごとの配列で管理し、playerIndex をインデックスとして使用する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type {
  GameObject,
  TextMeshProUGUI,
} from "@ootr/typeudon/stubs/UnityTypes";
import type { PlayerIndex } from "../../core/network/types/PlayerIndex";
import { roundWindLabel } from "../localization/TableLabels";

@UdonBehaviour()
export class VRChatPlayerInfoDisplay extends TypeUdonBehaviour {
  @SerializeField
  private playerNameTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private playerScoreTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private playerWindTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private dealerIndicators: (GameObject | null)[] = [];

  @SerializeField
  private turnHighlights: (GameObject | null)[] = [];

  @SerializeField
  private playerInfoRoots: (GameObject | null)[] = [];

  // Every other public method takes arguments, which the TypeUdon compiler does
  // not accept as a program's entry, so a behaviour that other behaviours only
  // call cannot omit this method.
  Start(): void {}

  updatePlayerInfo(
    playerIndex: PlayerIndex,
    name: string,
    score: UdonInt,
    wind: string,
    isDealer: boolean,
  ): void {
    this.renderPlayerInfo(playerIndex, name, score, wind, isDealer, false);
  }

  updateCurrentTurn(currentPlayerIndex: PlayerIndex): void {
    const current = Number(currentPlayerIndex);
    for (let i = 0; i < this.turnHighlights.length; i++) {
      const highlight = this.turnHighlights[i];
      if (highlight && highlight.activeSelf !== (i === current))
        highlight.SetActive(i === current);
    }
  }

  /** 手番が存在しないフェーズ(ロビー・終局)用 */
  clearCurrentTurn(): void {
    for (let i = 0; i < this.turnHighlights.length; i++) {
      const highlight = this.turnHighlights[i];
      if (highlight && highlight.activeSelf) highlight.SetActive(false);
    }
  }

  /** 席数を超える席(三人麻雀での 4 席目)のパネルは常に隠す */
  setVisible(visible: boolean, seatCount: UdonInt): void {
    const seats = Number(seatCount);
    for (let i = 0; i < this.playerInfoRoots.length; i++) {
      const root = this.playerInfoRoots[i];
      const show = visible && i < seats;
      if (root && root.activeSelf !== show) root.SetActive(show);
    }
  }

  updateSeatWind(seat: UdonInt, wind: string, english: boolean): void {
    const idx = Number(seat);
    if (idx < 0 || idx >= this.playerWindTexts.length) return;
    const text = this.playerWindTexts[idx];
    if (text) text.text = roundWindLabel(wind, english);
  }

  updatePlayerInfoLocalized(
    playerIndex: PlayerIndex,
    name: string,
    score: UdonInt,
    wind: string,
    isDealer: boolean,
    english: boolean,
  ): void {
    this.renderPlayerInfo(playerIndex, name, score, wind, isDealer, english);
  }

  private renderPlayerInfo(
    playerIndex: PlayerIndex,
    name: string,
    score: UdonInt,
    wind: string,
    isDealer: boolean,
    english: boolean,
  ): void {
    const idx = Number(playerIndex);
    if (idx < 0) return;

    if (idx < this.playerNameTexts.length) {
      const nameText = this.playerNameTexts[idx];
      if (nameText) nameText.text = name;
    }
    if (idx < this.playerScoreTexts.length) {
      const scoreText = this.playerScoreTexts[idx];
      if (scoreText) scoreText.text = `${score}`;
    }
    this.updateSeatWind(playerIndex, wind, english);
    if (idx < this.dealerIndicators.length) {
      const dealerIndicator = this.dealerIndicators[idx];
      if (dealerIndicator) dealerIndicator.SetActive(isDealer);
    }
  }
}
