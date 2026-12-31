import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { GameLength } from "../../core/domain/value-objects/GameLength";
import type { LobbyRules } from "../../core/network/types/LobbyView";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import type { SyncCpuStyle } from "../../core/network/types/SyncState";

export type LobbyStatus =
  | "northOccupied"
  | "choose"
  | "full"
  | "cpu"
  | "join"
  | "rematchOpen"
  | "rematchWaiting"
  | "rematchConfirmed";

export function lobbyStatusLabel(
  status: LobbyStatus,
  english: boolean,
): string {
  switch (status) {
    case "northOccupied":
      return english
        ? "Free North to switch to 3P."
        : "三麻に切り替えるには北席を空けてください";
    case "choose":
      return english
        ? "Pick a seat. CPUs fill empty seats."
        : "空席を選んで着席 / 空席は CPU が担当します";
    case "full":
      return english ? "All seats taken." : "全員揃いました";
    case "cpu":
      return english ? "CPUs fill empty seats." : "空席は CPU が担当します";
    case "join":
      return english
        ? "Pick an empty seat to join."
        : "空席を選ぶと途中参加できます";
    case "rematchOpen":
      return english
        ? "Rematch proposed. Press Confirm."
        : "再戦が提案されました / 確認を押してください";
    case "rematchWaiting":
      return english
        ? "Rematch proposed. Waiting for confirmations."
        : "再戦を提案中 / 全員の確認待ちです";
    case "rematchConfirmed":
      return english
        ? "Confirmed. Waiting for the others."
        : "確認済み / ほかの人の確認待ちです";
    default:
      return "";
  }
}

/** A local navigation refusal, resolved in the viewer's language at interaction. */
export function lobbyNavigationFeedbackLabel(
  status: "seated" | "pending",
  english: boolean,
): string {
  if (status === "seated")
    return english
      ? "Press Leave at your current table."
      : "着席中の卓で「退席」を押してください";
  return english
    ? "Waiting for the seat request response."
    : "着席の応答を待っています";
}

/** Appended to a rematch status: who has not confirmed yet. Empty when nobody is pending. */
export function lobbyRematchPendingLabel(
  count: number,
  names: string,
  english: boolean,
): string {
  if (count <= 0) return "";
  return english
    ? ` (${count} pending: ${names})`
    : ` / 未確認 ${count} 人: ${names}`;
}

export function lobbyWindLabel(index: number, english: boolean): string {
  switch (index) {
    case 0:
      return english ? "East" : "東";
    case 1:
      return english ? "South" : "南";
    case 2:
      return english ? "West" : "西";
    case 3:
      return english ? "North" : "北";
    default:
      return `${index}`;
  }
}

/** Compact labels shared by the lobby and the public spectator display. */
export function matchLengthLabel(length: GameLength, english: boolean): string {
  if (length === GameLength.Tonpuusen) return english ? "East only" : "東風戦";
  return english ? "Hanchan" : "半荘戦";
}

/** Appended to the preset only for the non-default CPU choice. */
export function lobbyCpuStyleLabel(
  style: SyncCpuStyle,
  english: boolean,
  takeover = false,
): string {
  const prefix = takeover
    ? english
      ? "\nReplacement CPU: "
      : "\n代打ち: "
    : "\nCPU: ";
  if (style === "standard") return prefix + (english ? "standard" : "標準");
  if (style === "defensive") return prefix + (english ? "defensive" : "守備型");
  return prefix + (english ? "discards the drawn tile" : "ツモ切り");
}

export function lobbyPresetLabel(
  profile: LobbyRules | null,
  length: GameLength,
  start: UdonInt,
  english: boolean,
): string {
  if (profile === null)
    return english ? "Unsupported rules" : "未対応の対局設定";
  const three = profile.playerCount === PlayerCount.Three;
  const match = matchLengthLabel(length, english);
  if (english) {
    const seats = three ? "3P" : "4P";
    return `${seats} ${match} (v${profile.version})\nStart ${start} / Return ${profile.returnPoints} / Target ${profile.terminationTargetPoints}`;
  }
  const seats = three ? "三麻" : "四麻";
  return `${seats} ${match} (互換 v${profile.version})\n持ち点 ${start} / 返し ${profile.returnPoints} / 終局目標 ${profile.terminationTargetPoints}`;
}
