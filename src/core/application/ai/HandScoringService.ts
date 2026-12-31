import type { RuleSet } from "../../config/RuleSet";
import type { Hand } from "../../domain/value-objects/Hand";
import type { Tile, TileCode } from "../../domain/value-objects/Tile";
import type { TurnActionDTO } from "../dtos/TurnActionDTO";
import type { CpuTurnObservation } from "./CpuTurnObservation";
import { HandScoringAI } from "./HandScoringAI";

export class HandScoringService {
  decideTurn(
    observation: CpuTurnObservation,
    forbiddenDiscards: readonly TileCode[] = [],
  ): TurnActionDTO {
    return HandScoringAI.decideTurn(observation, forbiddenDiscards);
  }

  decideCall(
    tile: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
  ): TurnActionDTO | null {
    return HandScoringAI.decideCall(tile, seatWind, roundWind, options);
  }

  decideNormalPon(
    rules: RuleSet,
    hand: Hand,
    tile: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
  ): TurnActionDTO | null {
    return HandScoringAI.decideNormalPon(
      rules,
      hand,
      tile,
      seatWind,
      roundWind,
      options,
    );
  }

  decideNormalChi(
    rules: RuleSet,
    hand: Hand,
    tile: Tile,
    seatWind: number,
    roundWind: number,
    options: readonly TurnActionDTO[],
    visible: readonly Tile[],
  ): TurnActionDTO | null {
    return HandScoringAI.decideNormalChi(
      rules,
      hand,
      tile,
      seatWind,
      roundWind,
      options,
      visible,
    );
  }
}
