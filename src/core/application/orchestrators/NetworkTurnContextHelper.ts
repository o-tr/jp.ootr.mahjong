import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { Meld } from "../../domain/value-objects/Meld";
import type { Tile } from "../../domain/value-objects/Tile";
import type {
  SyncGameState,
  SyncMeld,
  SyncPlayerSlot,
} from "../../network/types/SyncState";
import { StateSerializer } from "../../network/utils/StateSerializer";
import { NetworkRoundResult } from "./NetworkRoundResult";
import { NetworkTurnRules } from "./NetworkTurnRules";

export class NetworkTurnContextHelper {
  private handAnalyzer: HandAnalyzerDecompositionService;
  private readonly roundResult: NetworkRoundResult;
  private readonly turnRules: NetworkTurnRules;

  constructor(shapeService?: HandAnalyzerDecompositionService) {
    let shapes: HandAnalyzerDecompositionService;
    if (shapeService === undefined) {
      shapes = new HandAnalyzerDecompositionService();
    } else {
      shapes = shapeService;
    }
    this.handAnalyzer = shapes;
    this.roundResult = new NetworkRoundResult(shapes);
    this.turnRules = new NetworkTurnRules(shapes);
  }

  /**
   * 席を取り出す。添字読み出しは要素の存在を typeudon に証明できないので、ここで確かめる。
   */
  private slotAt(state: SyncGameState, slotIndex: UdonInt): SyncPlayerSlot {
    const slot: SyncPlayerSlot | undefined = state.slots[Number(slotIndex)];
    if (slot === undefined) {
      throw new Error(`Seat ${slotIndex} is missing`);
    }
    return slot;
  }

  /** ツモ和了を選べるか（master の受理条件と同じ） */
  checkTsumo(state: SyncGameState, slotIndex: UdonInt): boolean {
    return this.roundResult.canTsumo(state, slotIndex);
  }

  /**
   * 立直を宣言できる打牌があるか（master の受理条件と同じ）
   */
  canRiichi(state: SyncGameState, slotIndex: UdonInt): boolean {
    const slot = this.slotAt(state, slotIndex);
    if (!this.turnRules.riichiEligible(state, slot)) return false;

    const tiles = StateSerializer.deserializeTiles(slot.hand);
    if (slot.drawnTile)
      tiles.push(StateSerializer.deserializeTile(slot.drawnTile));
    return (
      this.handAnalyzer.firstTenpaiDiscard(
        tiles,
        this.convertSyncMelds(slot.melds),
        state.playerCount,
      ) !== null
    );
  }

  /** Physical targets to offer in this turn, not shaping hints for other tiles. */
  riichiDiscards(
    state: SyncGameState,
    slotIndex: UdonInt,
    forbidden: readonly UdonInt[],
  ): UdonInt[] {
    const slot = this.slotAt(state, slotIndex);
    if (!this.turnRules.riichiEligible(state, slot)) return [];
    const tiles = StateSerializer.deserializeTiles(slot.hand);
    if (slot.drawnTile !== null)
      tiles.push(StateSerializer.deserializeTile(slot.drawnTile));
    const legal: UdonInt[] = [];
    for (const code of this.handAnalyzer.tenpaiDiscardCodes(
      tiles,
      this.convertSyncMelds(slot.melds),
      state.playerCount,
    )) {
      if (!forbidden.includes(code)) legal.push(code);
    }
    return legal;
  }

  checkKan(state: SyncGameState, slotIndex: UdonInt): boolean {
    return this.turnRules.options(state, slotIndex).length > 0;
  }

  getForbiddenDiscards(state: SyncGameState, slotIndex: UdonInt): UdonInt[] {
    return this.turnRules.forbiddenDiscards(state, slotIndex);
  }

  checkKita(state: SyncGameState, slotIndex: UdonInt): boolean {
    return this.turnRules.canKita(state, slotIndex);
  }

  checkKyuushu(state: SyncGameState, slotIndex: UdonInt): boolean {
    return this.turnRules.canDeclareKyuushu(state, slotIndex);
  }

  convertSyncMelds(syncMelds: readonly SyncMeld[]): Meld[] {
    const melds: Meld[] = [];
    for (const syncMeld of syncMelds) {
      const tiles: Tile[] = [];
      for (const tileStr of syncMeld.tiles) {
        tiles.push(StateSerializer.deserializeTile(tileStr));
      }
      // Map SyncMeld type to Meld type
      // SyncMeld type is uppercase PON/CHI/KAN. toLowerCase は ASCII の証明を
      // 要求されるので、場合分けで写す。
      let typeStr: "pon" | "chi" | "kan";
      if (syncMeld.type === "PON") {
        typeStr = "pon";
      } else if (syncMeld.type === "CHI") {
        typeStr = "chi";
      } else if (syncMeld.type === "KAN") {
        typeStr = "kan";
      } else {
        throw new Error(`Invalid meld type: ${syncMeld.type}`);
      }
      const kanType = syncMeld.type === "KAN" ? syncMeld.kanType : undefined;
      melds.push(new Meld(typeStr, tiles, !syncMeld.concealed, kanType));
    }
    return melds;
  }
}
