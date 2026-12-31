import type { TurnActionDTO } from "../../core/application/dtos/TurnActionDTO";
import { kyuushuLabel } from "./ResultLabels";

export function japaneseRonConfirmLabel(tile: string): string {
  return `${tile}で${actionLabel("ron", false)}しますか？`;
}

/** Presentation only: action identifiers and option payloads never change with locale. */
export function actionLabel(
  action: TurnActionDTO["type"] | "pass",
  english: boolean,
): string {
  switch (action) {
    case "riichi":
      return english ? "Riichi" : "リーチ";
    case "tsumo":
      return english ? "Tsumo" : "ツモ";
    case "ron":
      return english ? "Ron" : "ロン";
    case "pon":
      return english ? "Pon" : "ポン";
    case "chi":
      return english ? "Chi" : "チー";
    case "kan":
      return english ? "Kan" : "カン";
    case "kita":
      return english ? "Kita" : "北";
    case "abort":
      return kyuushuLabel(english, true);
    case "pass":
      return english ? "Pass" : "パス";
    case "discard":
      return english ? "Discard" : "捨てる";
    default:
      return action;
  }
}
