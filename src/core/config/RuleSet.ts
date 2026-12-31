import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  PlayerCount,
  PlayerCountHelpers,
} from "../domain/value-objects/PlayerCount";
import { Tile } from "../domain/value-objects/Tile";

/**
 * Version 1 describes the shared numeric settings, not full
 * conformance to a set of ranked rules. Rule IDs are stable and never reused.
 */
export type RuleSet = {
  readonly id: UdonInt;
  readonly version: UdonInt;
  readonly playerCount: PlayerCount;
  readonly startingPoints: UdonInt;
  readonly returnPoints: UdonInt;
  readonly terminationTargetPoints: UdonInt;
  readonly wallTiles: UdonInt;
  readonly riichiStickPoints: UdonInt;
  readonly tenpaiPayment: UdonInt;
  readonly hanemanBasePoints: UdonInt;
  readonly honbaPointsPerStick: UdonInt;
  readonly honbaPerTsumoPayer: UdonInt;
  readonly splitMissingTsumoShare: boolean;
  readonly reducedManzu: boolean;
  readonly redFives: boolean;
  readonly allowChi: boolean;
  readonly allowKita: boolean;
  readonly allowFourSeatAborts: boolean;
  readonly agariYame: boolean;
  readonly tenpaiYame: boolean;
  // Last playable wind after rotation.
  readonly tonpuusenLastWind: "E" | "S";
  readonly hanchanLastWind: "S" | "W";
  readonly kiriageMangan: boolean;
};

/** Presets contain only scalar values; each lookup returns an independent record. */
export class RuleSets {
  static forPlayerCount(playerCount: PlayerCount): RuleSet {
    return RuleSets.resolve(playerCount, playerCount, 1n as UdonInt);
  }

  /** V1 with the scheduled wind as a hard cap after dealer rotation. */
  static withoutExtension(playerCount: PlayerCount): RuleSet {
    const id =
      playerCount === PlayerCount.Three ? (13n as UdonInt) : (14n as UdonInt);
    return RuleSets.resolve(playerCount, id, 1n as UdonInt);
  }

  /** V1 with automatic stops for a leading dealer on the scheduled last hand. */
  static withDealerStop(playerCount: PlayerCount): RuleSet {
    const id =
      playerCount === PlayerCount.Three ? (23n as UdonInt) : (24n as UdonInt);
    return RuleSets.resolve(playerCount, id, 1n as UdonInt);
  }

  /** Sanma V1 with the absent child's unrounded share split equally. */
  static withSplitTsumo(): RuleSet {
    return RuleSets.resolve(PlayerCount.Three, 33n as UdonInt, 1n as UdonInt);
  }

  static forSeatCount(count: number): RuleSet {
    return RuleSets.forPlayerCount(PlayerCountHelpers.fromSeatCount(count));
  }

  static forContext(
    playerCount: PlayerCount,
    id?: UdonInt,
    version?: UdonInt,
  ): RuleSet {
    if (id === undefined && version === undefined)
      return RuleSets.forPlayerCount(playerCount);
    if (id === undefined || version === undefined)
      throw new Error("Incomplete rule identity");
    return RuleSets.resolve(playerCount, id, version);
  }

  static isSupported(
    playerCount: PlayerCount,
    id: UdonInt,
    version: UdonInt,
  ): boolean {
    if (version !== 1n) return false;
    return (
      (playerCount === PlayerCount.Three &&
        (id === 3n || id === 13n || id === 23n || id === 33n)) ||
      (playerCount === PlayerCount.Four &&
        (id === 4n || id === 14n || id === 24n))
    );
  }

  static isValidStartingPoints(points: UdonInt): boolean {
    return points >= 0n && points <= 2147483647n;
  }

  static resolve(
    playerCount: PlayerCount,
    id: UdonInt,
    version: UdonInt,
  ): RuleSet {
    if (!RuleSets.isSupported(playerCount, id, version)) {
      throw new Error("Unsupported rule identity");
    }
    const dealerStop = id === 23n || id === 24n;
    const noExtension = id === 13n || id === 14n;
    const four = playerCount === PlayerCount.Four;
    const startingPoints = four ? (25000n as UdonInt) : (35000n as UdonInt);
    const returnPoints = four ? (30000n as UdonInt) : (35000n as UdonInt);
    const three = !four;
    const wallTiles = UdonTypeConverters.toUdonInt(Tile.totalWallCopies(three));
    return {
      id,
      version,
      playerCount,
      startingPoints,
      returnPoints,
      terminationTargetPoints: returnPoints,
      wallTiles,
      riichiStickPoints: 1000n as UdonInt,
      tenpaiPayment: 3000n as UdonInt,
      hanemanBasePoints: 3000n as UdonInt,
      honbaPointsPerStick: 300n as UdonInt,
      honbaPerTsumoPayer: 100n as UdonInt,
      splitMissingTsumoShare: id === 33n,
      reducedManzu: three,
      redFives: true,
      allowChi: four,
      allowKita: three,
      allowFourSeatAborts: four,
      agariYame: dealerStop,
      tenpaiYame: dealerStop,
      tonpuusenLastWind: noExtension ? "E" : "S",
      hanchanLastWind: four && !noExtension ? "W" : "S",
      kiriageMangan: false,
    };
  }
}
