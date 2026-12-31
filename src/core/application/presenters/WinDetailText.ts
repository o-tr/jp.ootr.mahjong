import { DORA_HAN_BREAKDOWN_NAME } from "../../domain/services/ScoringService";
import type { NetworkWinDetail } from "../orchestrators/NetworkRoundResult";

import { physicalWinMeldLabel } from "./PhysicalWinMelds";
import { WinDetailLabels } from "./WinDetailLabels";

export function winDetailText(
  detail: NetworkWinDetail,
  english: boolean,
): string {
  let text = `${english ? "Winning hand" : "和了手牌"}: ${tiles(detail.concealedTiles)}`;
  text += `\n${english ? "Winning tile" : "和了牌"}: ${detail.winningTile}`;
  for (const meld of detail.melds) {
    text += `\n${physicalWinMeldLabel(meld.type, meld.isOpen, meld.kanType, english)}: ${tiles(meld.tiles)}`;
  }
  const scoringTile = detail.scoringTile;
  if (scoringTile !== null) {
    text += `\n${english ? "Scoring tile" : "採点上の和了牌"}: ${scoringTile}`;
  }
  const wait = detail.waitType;
  if (wait !== null) {
    const label =
      scoringTile === null
        ? english
          ? "Wait"
          : "待ち"
        : english
          ? "Scored wait"
          : "採点上の待ち";
    text += `\n${label}: ${WinDetailLabels.wait(wait, english)}`;
  }
  if (detail.scoredPair.length > 0 && detail.scoredGroups.length > 0) {
    text += english ? "\nScored shape: " : "\n採点上の形: ";
    text += tiles(detail.scoredPair);
    for (const group of detail.scoredGroups) {
      text += ` | ${tiles(group)}`;
    }
  }
  if (detail.isYakuman) {
    text += english
      ? `\nDora (not scored): ${detail.dora.normal} / Red ${detail.dora.red} / Ura ${detail.dora.ura} / Kita ${detail.dora.kita}`
      : `\nドラ（加算なし）: 表${detail.dora.normal} / 赤${detail.dora.red} / 裏${detail.dora.ura} / 北${detail.dora.kita}`;
  } else {
    text += english
      ? `\nDora ${detail.dora.normal} / Red ${detail.dora.red} / Ura ${detail.dora.ura} / Kita ${detail.dora.kita}`
      : `\n表ドラ ${detail.dora.normal} / 赤ドラ ${detail.dora.red} / 裏ドラ ${detail.dora.ura} / 北ドラ ${detail.dora.kita}`;
  }
  text += `\n${english ? "Score" : "和了点"}: ${detail.points}`;
  const limit = WinDetailLabels.scoreLimit(
    detail.basicPointsCap,
    english,
    detail.yakumanCount,
  );
  if (limit !== null) text += ` · ${limit}`;
  let hasYaku = false;
  for (const row of detail.hanBreakdown) {
    // The dedicated dora line above already reports every part of this bonus.
    if (row.name === DORA_HAN_BREAKDOWN_NAME) continue;
    if (!hasYaku) {
      text += `\n${english ? "Yaku" : "役"}:`;
      hasYaku = true;
    }
    const value = detail.isYakuman
      ? WinDetailLabels.yakumanContribution(Number(row.han), english)
      : `${row.han}`;
    text += ` ${WinDetailLabels.label(row.name, english)}(${value})`;
  }
  if (!detail.isYakuman && detail.fuReasons.length > 0) {
    text += `\n${english ? "Fu" : "符"}: ${detail.rawFu} → ${detail.fu}`;
    for (const row of detail.fuReasons)
      text += ` ${WinDetailLabels.label(row.name, english)}(${row.fu})`;
  }
  return text;
}

function tiles(codes: readonly string[]): string {
  return codes.join(" ");
}
