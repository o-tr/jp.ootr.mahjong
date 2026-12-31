import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { RuleSet } from "../../config/RuleSet";
import { SeededRandomGenerator } from "../../infrastructure/utils/SeededRandomGenerator";
import { Wall } from "../entities/Wall";
import type { PlayerCount } from "../value-objects/PlayerCount";

export class WallService {
  createForRules(rules: RuleSet, seed: UdonInt): Wall {
    return Wall.createForRules(rules, new SeededRandomGenerator(seed));
  }
  createShuffled(playerCount: PlayerCount, seed: UdonInt): Wall {
    const rng = new SeededRandomGenerator(seed);
    return Wall.createShuffled(playerCount, rng);
  }
}
