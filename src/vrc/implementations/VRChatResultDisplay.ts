/**
 * VRChatResultDisplay
 *
 * 局終了後の結果パネル。和了者・聴牌状況・点数移動を表示し、
 * 各プレイヤーがローカルの「次へ」ボタンで確認する。
 *
 * 確認状態は席ごとの ResultConfirmationFlag が持ち、書けるのはその席に座った
 * プレイヤーだけ。パネルは各フラグを読むだけで、他の席の確認は送れない。
 *
 * 内容は 1 行ずつスカラーで受け取る。別 behaviour へ配列や record を引数で
 * 渡す形は TypeUdon が受け付けないため。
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
  GameObject,
  TextMeshPro,
  TextMeshProUGUI,
} from "@ootr/typeudon/stubs/UnityTypes";
import type {
  RoundDrawReason,
  RoundResultHeading,
} from "../../core/application/ports/IUIRenderer";
import {
  confirmationLabel,
  continueButtonLabel,
  DrawRow,
  drawReasonLabel,
  drawRowLabel,
  englishHanFuLabel,
  resultHeadingLabel,
  resultSubtitleLabel,
  scoreHeaderLabels,
  scoreSeatLabel,
  winnerPointsLabel,
} from "../localization/ResultLabels";
import type { ResultConfirmationFlag } from "./ResultConfirmationFlag";

@UdonBehaviour()
export class VRChatResultDisplay extends TypeUdonBehaviour {
  @SerializeField
  private resultRoot: GameObject | null = null;

  @SerializeField
  private resultTitleText: TextMeshProUGUI | null = null;

  @SerializeField
  private resultSubtitleText: TextMeshProUGUI | null = null;

  @SerializeField
  private winDetailPanel: GameObject | null = null;

  @SerializeField
  private winDetailText: TextMeshProUGUI | null = null;

  // 和了者表示(ダブロン・トリロン用に複数)
  @SerializeField
  private winnerPanels: (GameObject | null)[] = [];

  @SerializeField
  private winnerNameTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private yakuListTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private hanFuTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private pointsTexts: (TextMeshProUGUI | null)[] = [];

  // Older scenes may leave the optional headings unassigned.
  @SerializeField
  private scoreHeaderTexts: (TextMeshProUGUI | null)[] = [];

  // 点数移動(席ごと)
  @SerializeField
  private scoreChangeNameTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private scoreChangeOldTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private scoreChangeNewTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private scoreChangeDeltaTexts: (TextMeshProUGUI | null)[] = [];

  // 聴牌状況(荒牌平局)
  @SerializeField
  private tenpaiPanel: GameObject | null = null;

  @SerializeField
  private tenpaiPlayerTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private tenpaiStatusTexts: (TextMeshProUGUI | null)[] = [];

  @SerializeField
  private continueButton: GameObject | null = null;

  @SerializeField
  private continueButtonText: TextMeshPro | null = null;

  @SerializeField
  private continueStatusText: TextMeshProUGUI | null = null;

  // 席ごとに別のフィールドにしているのは、配列の要素への代入を TypeUdon が
  // 受け付けないため。
  @SerializeField
  private seat0Flag: ResultConfirmationFlag | null = null;

  @SerializeField
  private seat1Flag: ResultConfirmationFlag | null = null;

  @SerializeField
  private seat2Flag: ResultConfirmationFlag | null = null;

  @SerializeField
  private seat3Flag: ResultConfirmationFlag | null = null;

  private shownResultId: UdonInt = UdonTypeConverters.toUdonInt(0);
  private readonly requiredSeats: boolean[] = [false, false, false, false];
  private localSeat = -1;
  private visible = false;
  private english = false;
  private resultHeading: RoundResultHeading | "" = "";
  private resultTitle: string | null = null;
  private resultSubtitle = "";
  private drawReason: RoundDrawReason | "" = "";
  private matchEnded = false;
  private readonly japaneseYakuLists: string[] = ["", "", "", ""];
  private readonly englishYakuLists: string[] = ["", "", "", ""];
  private readonly japaneseHanFuLabels: string[] = ["", "", "", ""];
  private readonly englishHanFuLabels: string[] = ["", "", "", ""];
  private readonly originalWinnerPoints: string[] = ["", "", "", ""];
  private readonly winnerPointValues: number[] = [-1, -1, -1, -1];
  private readonly scoreNames: string[] = ["", "", "", ""];
  private readonly scoreRanks: number[] = [0, 0, 0, 0];
  private readonly drawRows: DrawRow[] = [
    DrawRow.Empty,
    DrawRow.Empty,
    DrawRow.Empty,
    DrawRow.Empty,
  ];

  setResultLanguage(english: boolean): void {
    if (this.english === english) return;
    this.english = english;
    this.refreshHeadings();
    for (let i = 0; i < this.yakuListTexts.length; i++) {
      const text = this.yakuListTexts[i];
      const label = this.english
        ? this.englishYakuLists[i]
        : this.japaneseYakuLists[i];
      if (text && label !== undefined) text.text = label;
    }
    for (
      let i = 0;
      i < this.japaneseHanFuLabels.length && i < this.hanFuTexts.length;
      i++
    ) {
      const text = this.hanFuTexts[i];
      const label = english
        ? this.englishHanFuLabels[i]
        : this.japaneseHanFuLabels[i];
      if (text && label !== undefined) text.text = label;
    }
    for (let i = 0; i < this.pointsTexts.length; i++) {
      const text = this.pointsTexts[i];
      const original = this.originalWinnerPoints[i];
      const value = this.winnerPointValues[i];
      if (text && original !== undefined && value !== undefined)
        text.text = winnerPointsLabel(original, value, english);
    }
    for (let i = 0; i < this.scoreRanks.length; i++) {
      const rank = this.scoreRanks[i];
      const name = this.scoreNames[i];
      const text = this.scoreChangeNameTexts[i];
      if (rank !== undefined && rank > 0 && name !== undefined && text)
        text.text = scoreSeatLabel(name, rank, english);
    }
    for (
      let i = 0;
      i < this.drawRows.length && i < this.tenpaiStatusTexts.length;
      i++
    ) {
      const row = this.drawRows[i];
      const text = this.tenpaiStatusTexts[i];
      if (text && row !== undefined && row !== DrawRow.Empty)
        text.text = drawRowLabel(row, english);
    }
    this.refreshContinue();
  }

  // ---------------------------------------------------------------------------
  // 確認が必要な席
  // ---------------------------------------------------------------------------

  /** 人間が座っている席だけが確認を求められる。CPU の席は確認しない。 */
  setSeatRequired(seat: UdonInt, required: boolean): void {
    const index = Number(seat);
    if (index < 0 || index >= this.requiredSeats.length) return;
    this.requiredSeats[index] = required;
    this.refreshContinue();
  }

  /** 席に座っているプレイヤーの id。空文字は空席。フラグの所有権の照合に使う。 */
  setSeatPlayerId(seat: UdonInt, playerId: string): void {
    const flag = this.flagOf(Number(seat));
    if (flag) flag.setSeatPlayerId(playerId);
  }

  setLocalSeat(seat: UdonInt): void {
    this.localSeat = Number(seat);
    // 座った席のフラグだけを自分のものにする
    const flag = this.flagOf(this.localSeat);
    if (flag) flag.claim();
    this.refreshContinue();
  }

  /** 観戦者は確認を求められない */
  clearLocalSeat(): void {
    this.localSeat = -1;
    this.refreshContinue();
  }

  // ---------------------------------------------------------------------------
  // 結果の内容
  // ---------------------------------------------------------------------------

  // 配列ごとに同じ形の読み書きを繰り返しているのは、Inspector が埋める配列を
  // ヘルパーの引数に渡す形を TypeUdon が受け付けないため。

  hasWinDetail(): boolean {
    return this.winDetailPanel !== null && this.winDetailText !== null;
  }

  setWinDetail(label: string): void {
    const panel = this.winDetailPanel;
    const text = this.winDetailText;
    if (panel === null || text === null) return;
    text.text = label;
    panel.SetActive(label !== "");
  }

  /** 新しい結果を書き始める。前の結果の行と確認状態を消す。 */
  beginResult(
    title: string,
    subtitle: string,
    resultId: UdonInt,
    heading: RoundResultHeading | "" = "",
    matchEnded: boolean = false,
    drawReason: RoundDrawReason | "" = "",
  ): void {
    if (this.shownResultId !== resultId) this.setWinDetail("");
    this.shownResultId = resultId;
    console.log(
      `[MJ365] RESULT id=${resultId} title=${title} subtitle=${subtitle}`,
    );

    this.resultTitle = title;
    this.resultHeading = heading;
    this.resultSubtitle = subtitle;
    this.drawReason = drawReason;
    this.matchEnded = matchEnded;
    this.refreshHeadings();

    for (let i = 0; i < this.winnerPanels.length; i++) {
      const panel = this.winnerPanels[i];
      if (panel) panel.SetActive(false);
    }
    if (this.tenpaiPanel) this.tenpaiPanel.SetActive(false);
    for (let i = 0; i < this.japaneseHanFuLabels.length; i++) {
      this.japaneseYakuLists[i] = "";
      this.englishYakuLists[i] = "";
      this.japaneseHanFuLabels[i] = "";
      this.englishHanFuLabels[i] = "";
    }
    for (let i = 0; i < this.yakuListTexts.length; i++) {
      const text = this.yakuListTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.hanFuTexts.length; i++) {
      const text = this.hanFuTexts[i];
      if (text) text.text = "";
    }

    for (let i = 0; i < this.originalWinnerPoints.length; i++) {
      this.originalWinnerPoints[i] = "";
      this.winnerPointValues[i] = -1;
    }
    for (let i = 0; i < this.pointsTexts.length; i++) {
      const text = this.pointsTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.tenpaiPlayerTexts.length; i++) {
      const text = this.tenpaiPlayerTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.drawRows.length; i++)
      this.drawRows[i] = DrawRow.Empty;
    for (let i = 0; i < this.tenpaiStatusTexts.length; i++) {
      const text = this.tenpaiStatusTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.scoreRanks.length; i++) this.scoreRanks[i] = 0;
    for (let i = 0; i < this.scoreChangeNameTexts.length; i++) {
      const text = this.scoreChangeNameTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.scoreChangeOldTexts.length; i++) {
      const text = this.scoreChangeOldTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.scoreChangeNewTexts.length; i++) {
      const text = this.scoreChangeNewTexts[i];
      if (text) text.text = "";
    }
    for (let i = 0; i < this.scoreChangeDeltaTexts.length; i++) {
      const text = this.scoreChangeDeltaTexts[i];
      if (text) text.text = "";
    }
  }

  setWinner(
    row: UdonInt,
    playerName: string,
    yakuList: string,
    hanFu: string,
    points: string,
  ): void {
    this.setScoredWinner(row, playerName, yakuList, hanFu, points, -1, -1);
  }

  setScoredWinner(
    row: UdonInt,
    playerName: string,
    yakuList: string,
    hanFu: string,
    points: string,
    han: number,
    fu: number,
  ): void {
    this.setScoredWinnerWithPoints(
      row,
      playerName,
      yakuList,
      hanFu,
      points,
      han,
      fu,
      -1,
      yakuList,
    );
  }

  setScoredWinnerWithPoints(
    row: UdonInt,
    playerName: string,
    yakuList: string,
    hanFu: string,
    points: string,
    han: number,
    fu: number,
    pointValue: number,
    englishYakuList: string,
  ): void {
    const index = Number(row);
    if (index < 0) return;
    if (index < this.winnerPanels.length) {
      const panel = this.winnerPanels[index];
      if (panel) panel.SetActive(true);
    }
    if (index < this.winnerNameTexts.length) {
      const winnerNameText = this.winnerNameTexts[index];
      if (winnerNameText) winnerNameText.text = playerName;
    }
    if (index < this.japaneseYakuLists.length) {
      this.japaneseYakuLists[index] = yakuList;
      this.englishYakuLists[index] = englishYakuList;
    }
    if (index < this.yakuListTexts.length) {
      const yakuListText = this.yakuListTexts[index];
      if (yakuListText)
        yakuListText.text = this.english ? englishYakuList : yakuList;
    }
    if (index < this.hanFuTexts.length) {
      const hanFuText = this.hanFuTexts[index];
      const translated = englishHanFuLabel(hanFu, han, fu);
      if (index < this.japaneseHanFuLabels.length) {
        this.japaneseHanFuLabels[index] = hanFu;
        this.englishHanFuLabels[index] = translated;
      }
      if (hanFuText) hanFuText.text = this.english ? translated : hanFu;
    }
    if (index < this.pointsTexts.length) {
      const pointsText = this.pointsTexts[index];
      if (index < this.originalWinnerPoints.length) {
        this.originalWinnerPoints[index] = points;
        this.winnerPointValues[index] = pointValue;
      }
      if (pointsText)
        pointsText.text = winnerPointsLabel(points, pointValue, this.english);
    }
  }

  setTenpaiStatus(row: UdonInt, playerName: string, isTenpai: boolean): void {
    const index = Number(row);
    if (index < 0) return;
    if (this.tenpaiPanel) this.tenpaiPanel.SetActive(true);
    if (index < this.tenpaiPlayerTexts.length) {
      const tenpaiPlayerText = this.tenpaiPlayerTexts[index];
      if (tenpaiPlayerText) tenpaiPlayerText.text = playerName;
    }
    if (index < this.tenpaiStatusTexts.length) {
      const tenpaiStatusText = this.tenpaiStatusTexts[index];
      const status = isTenpai ? DrawRow.Tenpai : DrawRow.Noten;
      if (index < this.drawRows.length) this.drawRows[index] = status;
      if (tenpaiStatusText)
        tenpaiStatusText.text = drawRowLabel(status, this.english);
    }
  }

  setScoreChange(
    row: UdonInt,
    playerName: string,
    oldScore: UdonInt,
    newScore: UdonInt,
    delta: UdonInt,
    finalRank: number = 0,
  ): void {
    const index = Number(row);
    if (index < 0) return;
    if (index < this.scoreRanks.length) {
      this.scoreRanks[index] = finalRank;
      this.scoreNames[index] = playerName;
    }
    if (index < this.scoreChangeNameTexts.length) {
      const scoreChangeNameText = this.scoreChangeNameTexts[index];
      if (scoreChangeNameText)
        scoreChangeNameText.text = scoreSeatLabel(
          playerName,
          finalRank,
          this.english,
        );
    }
    if (index < this.scoreChangeOldTexts.length) {
      const scoreChangeOldText = this.scoreChangeOldTexts[index];
      if (scoreChangeOldText) scoreChangeOldText.text = `${oldScore}`;
    }
    if (index < this.scoreChangeNewTexts.length) {
      const scoreChangeNewText = this.scoreChangeNewTexts[index];
      if (scoreChangeNewText) scoreChangeNewText.text = `${newScore}`;
    }
    if (index < this.scoreChangeDeltaTexts.length) {
      const scoreChangeDeltaText = this.scoreChangeDeltaTexts[index];
      if (scoreChangeDeltaText)
        scoreChangeDeltaText.text =
          Number(delta) > 0 ? `+${delta}` : `${delta}`;
    }
  }

  show(): void {
    this.visible = true;
    if (this.resultRoot) this.resultRoot.SetActive(true);
    this.refreshContinue();
  }

  hide(): void {
    this.visible = false;
    this.resultTitle = null;
    for (let i = 0; i < this.scoreRanks.length; i++) this.scoreRanks[i] = 0;
    this.setWinDetail("");
    if (this.resultRoot) this.resultRoot.SetActive(false);
    if (this.continueButton) this.continueButton.SetActive(false);
  }

  // ---------------------------------------------------------------------------
  // 「次へ」の確認
  // ---------------------------------------------------------------------------

  /** ローカルの「次へ」ボタン。自席のフラグに表示中の結果を書く。 */
  handleLocalContinue(): void {
    if (!this.visible || !this.isLocalConfirmationPending()) return;
    const flag = this.flagOf(this.localSeat);
    if (flag) flag.confirm(this.shownResultId);
    console.log(
      `[MJ365] CONFIRM id=${this.shownResultId} seat=${this.localSeat}`,
    );
    this.refreshContinue();
  }

  /** いずれかの席のフラグが更新された */
  refreshConfirmation(): void {
    this.refreshContinue();
  }

  /**
   * 確認が必要な席がすべて確認済みか。局を進める側がこれを見て次の局へ進む。
   * 関数値は TypeUdon で表現できないため、コールバックではなく問い合わせにしている。
   */
  isAllConfirmed(): boolean {
    if (!this.visible) return false;
    for (let i = 0; i < this.requiredSeats.length; i++) {
      if (this.requiredSeats[i] && !this.isSeatConfirmed(i)) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private refreshHeadings(): void {
    const original = this.resultTitle;
    if (original === null) return;
    if (this.resultTitleText) {
      this.resultTitleText.text = resultHeadingLabel(
        this.resultHeading,
        original,
        this.english,
      );
    }
    if (this.resultSubtitleText) {
      this.resultSubtitleText.text = resultSubtitleLabel(
        drawReasonLabel(this.drawReason, this.resultSubtitle, this.english),
        this.matchEnded,
        this.english,
      );
    }
    if (this.scoreHeaderTexts.length === 0) return;
    const headers = scoreHeaderLabels(this.english);
    for (
      let i = 0;
      i < headers.length && i < this.scoreHeaderTexts.length;
      i++
    ) {
      const text = this.scoreHeaderTexts[i];
      const label = headers[i];
      if (text && label !== undefined && text.text !== label) text.text = label;
    }
  }

  private flagOf(seat: number): ResultConfirmationFlag | null {
    if (seat === 0) return this.seat0Flag;
    if (seat === 1) return this.seat1Flag;
    if (seat === 2) return this.seat2Flag;
    if (seat === 3) return this.seat3Flag;
    return null;
  }

  /** その席のフラグが、表示中の結果を確認済みとしているか */
  private isSeatConfirmed(seat: number): boolean {
    const flag = this.flagOf(seat);
    return flag?.isConfirmed(this.shownResultId) === true;
  }

  private isLocalSeatRequired(): boolean {
    const seat = this.localSeat;
    if (seat < 0 || seat >= this.requiredSeats.length) return false;
    return this.requiredSeats[seat] === true;
  }

  /** 自席がいま「次へ」を押せるか */
  private isLocalConfirmationPending(): boolean {
    return (
      this.isLocalSeatRequired() &&
      this.flagOf(this.localSeat) !== null &&
      this.visible &&
      !this.isSeatConfirmed(this.localSeat)
    );
  }

  private refreshContinue(): void {
    if (!this.visible) return;

    if (this.continueButton) {
      this.continueButton.SetActive(this.isLocalConfirmationPending());
    }
    const buttonText = this.continueButtonText;
    if (buttonText) {
      const label = continueButtonLabel(this.english, this.matchEnded);
      if (buttonText.text !== label) buttonText.text = label;
    }
    const statusText = this.continueStatusText;
    if (!statusText) return;

    let required = 0;
    let confirmed = 0;
    for (let i = 0; i < this.requiredSeats.length; i++) {
      if (!this.requiredSeats[i]) continue;
      required++;
      if (this.isSeatConfirmed(i)) confirmed++;
    }
    const localConfirmed =
      !this.isLocalSeatRequired() || this.isSeatConfirmed(this.localSeat);
    const label = confirmationLabel(localConfirmed, this.english);
    statusText.text = `${label} (${confirmed}/${required})`;
  }
}
