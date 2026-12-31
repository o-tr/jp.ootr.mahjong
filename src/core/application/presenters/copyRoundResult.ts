import type {
  RoundResultDisplayData,
  ScoreChangeData,
  TenpaiStatusData,
  WinDisplayData,
} from "../ports/IUIRenderer";

/**
 * A copy of a round result for a renderer that is another behaviour.
 *
 * The renderer only reads the result, so the copy changes nothing on the screen. It is made
 * because the compiler hands a nested record to another behaviour only when it can see that
 * nobody else holds any part of it. A result is shown once per round, so the cost is small.
 */
export function copyRoundResult(
  result: RoundResultDisplayData,
): RoundResultDisplayData {
  const winners: WinDisplayData[] = [];
  for (const winner of result.winners) {
    winners.push({
      playerName: winner.playerName,
      yakuList: winner.yakuList,
      englishYakuList: winner.englishYakuList,
      hanFu: winner.hanFu,
      han: winner.han,
      fu: winner.fu,
      points: winner.points,
      pointValue: winner.pointValue,
    });
  }
  const tenpaiStatuses: TenpaiStatusData[] = [];
  for (const status of result.tenpaiStatuses) {
    tenpaiStatuses.push({
      playerName: status.playerName,
      isTenpai: status.isTenpai,
    });
  }
  const scoreChanges: ScoreChangeData[] = [];
  for (const change of result.scoreChanges) {
    scoreChanges.push({
      playerName: change.playerName,
      finalRank: change.finalRank,
      oldScore: change.oldScore,
      newScore: change.newScore,
      delta: change.delta,
    });
  }
  return {
    resultId: result.resultId,
    type: result.type,
    heading: result.heading,
    drawReason: result.drawReason,
    title: result.title,
    subtitle: result.subtitle,
    matchEnded: result.matchEnded,
    winners,
    tenpaiStatuses,
    scoreChanges,
    isTsumo: result.isTsumo,
  };
}
