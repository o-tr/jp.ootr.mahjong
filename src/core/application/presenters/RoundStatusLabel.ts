/** Local table status, distinct from the result panel and match completion. */
export function roundEndedStatusLabel(english: boolean): string {
  return english ? "Round over" : "局終了";
}

/** The plain phase label only; action and connection messages have their own lifetime. */
export function roundStatusLabel(
  phase: string,
  wind: string,
  round: number,
  seat: number,
  awaitingResponse: boolean,
  english: boolean,
): string {
  if (phase === "ended") return roundEndedStatusLabel(english);
  if (phase === "lobby")
    return english
      ? "Lobby: Waiting for players"
      : "ロビー: プレイヤーを待っています";
  if (phase === "waiting") return english ? "Getting ready" : "準備中";
  if (awaitingResponse)
    return english
      ? "Waiting for discard responses"
      : "打牌への応答を待っています";
  let name = wind;
  if (wind === "E") name = english ? "East" : "東";
  else if (wind === "S") name = english ? "South" : "南";
  else if (wind === "W") name = english ? "West" : "西";
  else if (wind === "N") name = english ? "North" : "北";
  return english
    ? `${name} ${round}: Seat ${seat}'s turn`
    : `${name}${round}局: 席${seat}の手番`;
}

/** A transient roster notification, resolved in the locale at delivery. */
export function rosterNoticeLabel(
  player: string,
  joined: boolean,
  english: boolean,
): string {
  const action = english
    ? joined
      ? "Player joined"
      : "Player left"
    : joined
      ? "プレイヤー参加"
      : "プレイヤー退出";
  return `${action}: ${player}`;
}
