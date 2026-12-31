import type {
  RoundDrawReason,
  RoundResultHeading,
} from "../../core/application/ports/IUIRenderer";
import { WinDetailLabels } from "../../core/application/presenters/WinDetailLabels";

export function resultHeadingLabel(
  heading: RoundResultHeading | "",
  original: string,
  english: boolean,
): string {
  if (!english) return original;
  if (heading === "ron") return "Ron!";
  if (heading === "tsumo") return "Tsumo!";
  if (heading === "nagashi-mangan") return "Nagashi mangan";
  if (heading === "draw") return "Draw";
  return original;
}

/** Compact for the action button, full for the result; both include honor tiles. */
export function kyuushuLabel(english: boolean, compact: boolean): string {
  if (!english) return "九種九牌";
  return compact ? "9 Term. + Honors" : "Nine terminals and honors";
}

export function drawReasonLabel(
  reason: RoundDrawReason | "",
  original: string,
  english: boolean,
): string {
  if (!english) return original;
  if (reason === "kyuushu") return kyuushuLabel(english, false);
  if (reason === "four-winds") return "Four winds";
  if (reason === "four-riichi") return "Four riichi";
  if (reason === "four-kan") return "Four kans";
  if (reason === "triple-ron") return "Triple ron";
  if (reason === "exhaustive") return "Exhaustive draw";
  return original;
}

export function resultSubtitleLabel(
  subtitle: string,
  matchEnded: boolean,
  english: boolean,
): string {
  if (!matchEnded) return subtitle;
  const ending = english ? "Match over" : "対局終了";
  return subtitle === "" ? ending : `${subtitle} / ${ending}`;
}

export function englishHanFuLabel(
  original: string,
  han: number,
  fu: number,
): string {
  if (han < 0) return original;
  return WinDetailLabels.scoredHanFu(han, fu < 0 ? undefined : fu, true);
}

export function winnerPointsLabel(
  original: string,
  pointValue: number,
  english: boolean,
): string {
  if (!english || pointValue < 0) return original;
  return `${pointValue} points`;
}

/** Result score columns, in the same order as their serialized references. */
export function scoreHeaderLabels(english: boolean): readonly string[] {
  return english
    ? ["Player", "Before", "After", "Change"]
    : ["プレイヤー", "前", "後", "増減"];
}

export function scoreSeatLabel(
  name: string,
  finalRank: number,
  english: boolean,
): string {
  if (finalRank <= 0) return name;
  return english ? `Rank ${finalRank}: ${name}` : `${finalRank}位 ${name}`;
}

/** Only the presentation state of a draw row; no inferred status for absent seats. */
export enum DrawRow {
  Empty = 0,
  Tenpai = 1,
  Noten = 2,
}

export function drawRowLabel(row: DrawRow, english: boolean): string {
  if (row === DrawRow.Tenpai) return english ? "Tenpai" : "聴牌";
  if (row === DrawRow.Noten) return english ? "Noten" : "不聴";
  return "";
}

export function continueButtonLabel(
  english: boolean,
  matchEnded: boolean,
): string {
  if (matchEnded) return english ? "Confirm" : "確認";
  return english ? "Next round" : "次の局へ";
}

export function confirmationLabel(
  confirmed: boolean,
  english: boolean,
): string {
  if (confirmed) return english ? "Confirmed" : "確認済み";
  return english ? "Pending" : "確認待ち";
}
