/**
 * VRChatStatusIndicator
 *
 * ローカルプレイヤー専用の状態表示。
 * 振聴警告などのステータスインジケータを管理する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import type {
  GameObject,
  TextMeshProUGUI,
} from "@ootr/typeudon/stubs/UnityTypes";

import { furitenWarningLabel } from "../localization/TableLabels";

@UdonBehaviour()
export class VRChatStatusIndicator extends TypeUdonBehaviour {
  @SerializeField
  private furitenWarningRoot: GameObject | null = null;

  @SerializeField
  private furitenWarningText: TextMeshProUGUI | null = null;

  private english = false;
  private furitenWarningShown = false;
  private riichiFuriten = false;

  setFuritenWarningLanguage(english: boolean): void {
    if (this.english === english) return;
    this.english = english;
    if (this.furitenWarningShown) this.refreshFuritenLabel();
  }

  /** 立直後の振聴は局の終わりまで解けないため、同巡振聴より優先して表示する */
  showFuritenWarning(isRiichiFuriten: boolean): void {
    this.furitenWarningShown = true;
    this.riichiFuriten = isRiichiFuriten;
    const root = this.furitenWarningRoot;
    if (root && !root.activeSelf) root.SetActive(true);
    this.refreshFuritenLabel();
  }

  hideFuritenWarning(): void {
    this.furitenWarningShown = false;
    const root = this.furitenWarningRoot;
    if (root && root.activeSelf) root.SetActive(false);
  }

  private refreshFuritenLabel(): void {
    if (this.furitenWarningText) {
      this.furitenWarningText.text = furitenWarningLabel(
        this.riichiFuriten,
        this.english,
      );
    }
  }
}
