import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { GameStateDTO } from "../dtos/GameStateDTO";
import type {
  DiscardDisplayData,
  IUIRenderer,
  MeldDisplayData,
  PaoDisplayData,
  SeatDisplayData,
  TableDisplayData,
} from "../ports/IUIRenderer";

/**
 * GameStateDTO を renderer に渡せる表示データへ分けて描かせる。
 *
 * renderer は別 behaviour になりうるため、class の DTO をそのまま渡さず、席ごとと
 * 卓全体の plain record にしてから渡す。
 */
export function presentGameState(
  renderer: IUIRenderer,
  gameState: GameStateDTO,
): void {
  const seatCount = UdonTypeConverters.toUdonInt(gameState.players.length);
  for (const player of gameState.players) {
    const discards: DiscardDisplayData[] = [];
    for (const discard of player.discards) {
      discards.push({
        tileCode: discard.tileCode,
        isRiichi: discard.isRiichi,
        isTsumogiri: discard.isTsumogiri,
      });
    }
    const melds: MeldDisplayData[] = [];
    for (const meld of player.melds) {
      melds.push({
        type: meld.type,
        tiles: [...meld.tiles],
        isOpen: meld.isOpen,
        kanType: meld.kanType ?? "none",
        sourcePlayerIndex: meld.sourcePlayerIndex,
      });
    }
    const seat: SeatDisplayData = {
      index: player.index,
      name: player.name,
      score: player.score,
      wind: player.wind,
      isDealer: player.index === gameState.dealerIndex,
      seatCount,
      handsPublic: gameState.handsPublic === true,
      hand: [...player.hand],
      discards,
      melds,
      kitas: [...player.kitas],
      isRiichi: player.isRiichi,
      isTemporaryFuriten: player.isTemporaryFuriten,
      isRiichiFuriten: player.isRiichiFuriten,
      isIppatsuEligible: player.isIppatsuEligible,
      isNagashiCandidate:
        gameState.nagashiCandidates[Number(player.index)] === true,
      firstDiscard: gameState.firstDiscardWinds[Number(player.index)] ?? null,
    };
    renderer.renderSeat(seat);
  }

  const paoResponsibilities: PaoDisplayData[] = [];
  for (const pao of gameState.paoResponsibilities) {
    paoResponsibilities.push({
      offenderId: pao.offenderId,
      targetId: pao.targetId,
      type: pao.type,
    });
  }
  const table: TableDisplayData = {
    round: gameState.round,
    roundWind: gameState.roundWind,
    roundNumber: gameState.roundNumber,
    honba: gameState.honba,
    riichiSticks: gameState.riichiSticks,
    wallRemaining: gameState.wallRemaining,
    currentPlayerIndex: gameState.currentPlayerIndex,
    doraIndicators: [...gameState.doraIndicators],
    paoResponsibilities,
  };
  renderer.renderTable(table);
}
