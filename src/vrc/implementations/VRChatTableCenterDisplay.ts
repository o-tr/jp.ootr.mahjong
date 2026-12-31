/**
 * VRChatTableCenterDisplay
 *
 * テーブル中央の World Space Canvas に場情報を表示する。
 * 場風・局数・本場・供託・残り牌数と、手番の席を示すインジケータを管理する。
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
import {
  honbaLabel,
  riichiSticksLabel,
  roundNumberLabel,
  roundWindLabel,
  wallRemainingLabel,
} from "../localization/TableLabels";

@UdonBehaviour()
export class VRChatTableCenterDisplay extends TypeUdonBehaviour {
  @SerializeField
  private roundWindText: TextMeshProUGUI | null = null;

  @SerializeField
  private roundNumberText: TextMeshProUGUI | null = null;

  @SerializeField
  private honbaText: TextMeshProUGUI | null = null;

  @SerializeField
  private riichiSticksText: TextMeshProUGUI | null = null;

  @SerializeField
  private wallRemainingText: TextMeshProUGUI | null = null;

  @SerializeField
  private roundDisplayRoot: GameObject | null = null;

  @SerializeField
  private turnIndicators: (GameObject | null)[] = [];

  // Every other public method takes arguments, which the TypeUdon compiler does
  // not accept as a program's entry, so a behaviour that other behaviours only
  // call cannot omit this method.
  Start(): void {}

  updateRoundInfo(
    roundWind: string,
    roundNumber: UdonInt,
    honba: UdonInt,
    riichiSticks: UdonInt,
    wallRemaining: UdonInt,
    english: boolean = false,
  ): void {
    if (this.roundWindText) {
      this.roundWindText.text = roundWindLabel(roundWind, english);
    }
    if (this.roundNumberText) {
      this.roundNumberText.text = roundNumberLabel(roundNumber, english);
    }
    if (this.honbaText) {
      this.honbaText.text = honbaLabel(honba, english);
    }
    if (this.riichiSticksText) {
      this.riichiSticksText.text = riichiSticksLabel(riichiSticks, english);
    }
    if (this.wallRemainingText) {
      this.wallRemainingText.text = wallRemainingLabel(wallRemaining, english);
    }
  }

  updateCurrentTurn(currentPlayerIndex: PlayerIndex): void {
    const current = Number(currentPlayerIndex);
    for (let i = 0; i < this.turnIndicators.length; i++) {
      const indicator = this.turnIndicators[i];
      if (indicator && indicator.activeSelf !== (i === current))
        indicator.SetActive(i === current);
    }
  }

  /** 手番が存在しないフェーズ(ロビー・終局)用 */
  clearCurrentTurn(): void {
    for (let i = 0; i < this.turnIndicators.length; i++) {
      const indicator = this.turnIndicators[i];
      if (indicator && indicator.activeSelf) indicator.SetActive(false);
    }
  }

  setVisible(visible: boolean): void {
    const root = this.roundDisplayRoot;
    if (root && root.activeSelf !== visible) root.SetActive(visible);
  }
}
