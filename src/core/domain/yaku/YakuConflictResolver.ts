import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import { RuleSets } from "../../config/RuleSet";
import { DoraCalculator } from "../services/DoraCalculator";
import type { WinResult } from "../services/HandAnalyzer";
import type { ScoringService } from "../services/ScoringService";
import type { Hand } from "../value-objects/Hand";
import { PlayerCount } from "../value-objects/PlayerCount";
import type { Tile } from "../value-objects/Tile";
import type { IYaku, YakuCheckContext } from "./types";

interface WindContext {
  wind: Wind;
  roundWind: Wind;
}

export class YakuConflictResolver {
  private scoringService: ScoringService;

  constructor(scoringService: ScoringService) {
    this.scoringService = scoringService;
  }

  /**
   * Resolve yaku conflicts according to mahjong rules
   */
  resolve(
    yakuList: Array<{ yaku: IYaku; name: string; han: UdonInt }>,
    context: YakuCheckContext,
    hand?: Hand,
    checkWinContext?: {
      doraIndicators?: Tile[];
      kitaDoraCount: UdonInt;
      isDealer: boolean;
      isTsumo: boolean;
      playerCount: PlayerCount;
      ruleId?: UdonInt;
      ruleVersion?: UdonInt;
      honba: UdonInt;
      wind?: Wind;
      roundWind?: Wind;
    },
  ): { yakuNames: string[]; totalHan: UdonInt } {
    const yakuNames: string[] = [];
    let totalHan = UdonTypeConverters.toUdonInt(0);

    // Track which yaku are present
    const yakuMap = new Map<
      string,
      { yaku: IYaku; name: string; han: UdonInt }
    >();
    for (const item of yakuList) {
      yakuMap.set(item.yaku.name, item);
    }

    // 1. Ryanpeikou excludes Iipeikou (包含関係)
    if (yakuMap.has("Ryanpeikou") && yakuMap.has("Iipeikou")) {
      yakuMap.delete("Iipeikou");
    }

    // 2. Double Riichi excludes Riichi (置き換え)
    if (yakuMap.has("Double Riichi") && yakuMap.has("Riichi")) {
      yakuMap.delete("Riichi");
    }

    // 3. Junchan excludes Chanta (優先順位)
    if (yakuMap.has("Junchan") && yakuMap.has("Chanta")) {
      yakuMap.delete("Chanta");
    }

    // 4. Chinitsu excludes Honitsu (優先順位)
    if (yakuMap.has("Chinitsu") && yakuMap.has("Honitsu")) {
      yakuMap.delete("Honitsu");
    }

    // 5. Iipeikou and Sanankou conflict (高め取りルール)
    if (
      yakuMap.has("Iipeikou") &&
      yakuMap.has("Sanankou") &&
      hand &&
      checkWinContext
    ) {
      this.resolveIipeikouSanankouConflict(
        yakuMap,
        context,
        hand,
        checkWinContext,
      );
    }

    // Build final list preserving original order
    for (const item of yakuList) {
      if (yakuMap.has(item.yaku.name)) {
        yakuNames.push(item.name);
        totalHan = UdonTypeConverters.toUdonInt(totalHan + item.han);
      }
    }

    return { yakuNames, totalHan };
  }

  private resolveIipeikouSanankouConflict(
    yakuMap: Map<string, { yaku: IYaku; name: string; han: UdonInt }>,
    context: YakuCheckContext,
    hand: Hand,
    checkWinContext: {
      doraIndicators?: Tile[];
      kitaDoraCount: UdonInt;
      isDealer: boolean;
      isTsumo: boolean;
      playerCount: PlayerCount;
      ruleId?: UdonInt;
      ruleVersion?: UdonInt;
      honba: UdonInt;
      wind?: Wind;
      roundWind?: Wind;
    },
  ): void {
    // Create two versions: one with Iipeikou, one with Sanankou
    const iipeikouList: Array<{ yaku: IYaku; name: string; han: UdonInt }> = [];
    const sanankouList: Array<{ yaku: IYaku; name: string; han: UdonInt }> = [];
    for (const item of yakuMap.values()) {
      if (item.yaku.name !== "Sanankou") {
        iipeikouList.push(item);
      }
      if (item.yaku.name !== "Iipeikou") {
        sanankouList.push(item);
      }
    }

    // Calculate total han for each version
    let iipeikouHan = 0n;
    for (const item of iipeikouList) {
      iipeikouHan += BigInt(item.han);
    }
    let sanankouHan = 0n;
    for (const item of sanankouList) {
      sanankouHan += BigInt(item.han);
    }

    if (iipeikouHan > sanankouHan) {
      yakuMap.delete("Sanankou");
      return;
    }
    if (sanankouHan > iipeikouHan) {
      yakuMap.delete("Iipeikou");
      return;
    }

    // Calculate actual fu from decomposition
    let windContext: WindContext | undefined;
    if (checkWinContext.wind && checkWinContext.roundWind) {
      windContext = {
        wind: checkWinContext.wind,
        roundWind: checkWinContext.roundWind,
      };
    }
    // Built with the parameter's own property set (optional fields), since the
    // VRChat port does not pass a record with a different layout.
    const fuContext: { wind?: string; roundWind?: string } | undefined =
      windContext === undefined
        ? undefined
        : { wind: windContext.wind, roundWind: windContext.roundWind };
    const actualFu = context.decomposition
      ? this.scoringService.calculateFuForDecomposition(
          context.decomposition,
          hand,
          checkWinContext.isTsumo,
          [],
          fuContext,
        ).fu
      : UdonTypeConverters.toUdonInt(30);

    // Create WinResult for each version
    const iipeikouNames: string[] = [];
    for (const item of iipeikouList) {
      iipeikouNames.push(item.name);
    }
    const iipeikouWinResult: WinResult = {
      isWin: true,
      yaku: iipeikouNames,
      han: UdonTypeConverters.toUdonInt(iipeikouHan),
      fu: actualFu,
      isYakuman: false,
      isDoubleYakuman: false,
      decomposition: context.decomposition,
    };

    const sanankouNames: string[] = [];
    for (const item of sanankouList) {
      sanankouNames.push(item.name);
    }
    const sanankouWinResult: WinResult = {
      isWin: true,
      yaku: sanankouNames,
      han: UdonTypeConverters.toUdonInt(sanankouHan),
      fu: actualFu,
      isYakuman: false,
      isDoubleYakuman: false,
      decomposition: context.decomposition,
    };

    // Calculate dora count
    const doraCount = checkWinContext.doraIndicators
      ? DoraCalculator.countDora(
          hand,
          checkWinContext.doraIndicators,
          checkWinContext.playerCount === PlayerCount.Three,
          checkWinContext.kitaDoraCount,
        )
      : 0n;
    const redDoraCount = DoraCalculator.countRedDora(hand);
    const kitaDoraCount = checkWinContext.kitaDoraCount;
    const totalDoraCount = UdonTypeConverters.toUdonInt(
      doraCount + redDoraCount + kitaDoraCount,
    );

    const rules = RuleSets.forContext(
      checkWinContext.playerCount,
      checkWinContext.ruleId,
      checkWinContext.ruleVersion,
    );
    // Calculate actual payment points for each version
    const iipeikouScore = this.scoringService.calculateScore(
      hand,
      iipeikouWinResult,
      totalDoraCount,
      checkWinContext.isDealer,
      checkWinContext.isTsumo,
      checkWinContext.playerCount,
      checkWinContext.honba,
      windContext,
      rules,
    );

    const sanankouScore = this.scoringService.calculateScore(
      hand,
      sanankouWinResult,
      totalDoraCount,
      checkWinContext.isDealer,
      checkWinContext.isTsumo,
      checkWinContext.playerCount,
      checkWinContext.honba,
      windContext,
      rules,
    );

    // Choose the version with higher payment points
    if (iipeikouScore.points >= sanankouScore.points) {
      yakuMap.delete("Sanankou");
    } else {
      yakuMap.delete("Iipeikou");
    }
  }
}
