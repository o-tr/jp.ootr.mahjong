import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { ClosingPlacementExamples } from "../../core/application/presenters/PublicPlacement";
import { lobbyWindLabel } from "./LobbyLabels";

/** Match the round HUD's narrow wind and round-number fields. */
export function roundWindLabel(wind: string, english: boolean): string {
  if (english || wind.length !== 1) return wind;
  const index = "ESWN".indexOf(wind);
  return index < 0 ? wind : lobbyWindLabel(index, false);
}

export function roundNumberLabel(number: UdonInt, english: boolean): string {
  return english ? `Rd ${number}` : `${number}局`;
}

export function honbaLabel(count: UdonInt, english: boolean): string {
  return english ? `Honba: ${count}` : `${count}本場`;
}

export function riichiSticksLabel(count: UdonInt, english: boolean): string {
  return english ? `Sticks: ${count}` : `供託: ${count}`;
}

export function wallRemainingLabel(count: UdonInt, english: boolean): string {
  return english ? `Tiles left: ${count}` : `残り: ${count}`;
}

export function furitenWarningLabel(riichi: boolean, english: boolean): string {
  if (riichi) return english ? "Riichi-pass furiten" : "立直振聴";
  return english ? "Temporary furiten" : "振聴";
}

/** A single-win, 30-fu example, not a minimum or guaranteed final place. */
export function closingPlacementLabel(
  example: ClosingPlacementExamples,
  english: boolean,
): string {
  const { targetRank, payer, tsumoHan, ronHan, tsumoEndsMatch, ronEndsMatch } =
    example;
  const tsumo =
    tsumoHan === 0
      ? ""
      : english
        ? `tsumo ${tsumoHan} han (${tsumoEndsMatch ? "ends" : "continues"})`
        : `ツモ${tsumoHan}翻（${tsumoEndsMatch ? "終局" : "続行"}）`;
  const ron =
    ronHan === 0
      ? ""
      : english
        ? `ron P${payer} ${ronHan} han (${ronEndsMatch ? "ends" : "continues"})`
        : `P${payer}直撃${ronHan}翻（${ronEndsMatch ? "終局" : "続行"}）`;
  const methods =
    tsumo !== "" && ron !== "" ? `${tsumo} / ${ron}` : tsumo + ron;
  return english
    ? `Top ${targetRank} example (30 fu): ${methods}`
    : `${targetRank}位以上の例 (30符): ${methods}`;
}

export function standingsSelfLabel(english: boolean): string {
  return english ? "you" : "自分";
}
