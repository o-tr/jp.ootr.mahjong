import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { MahjongConstants } from "../../config/mahjong";
import { type RuleSet, RuleSets } from "../../config/RuleSet";
import type { Hand } from "../value-objects/Hand";
import { PlayerCount } from "../value-objects/PlayerCount";
import { clampScore, isScoreInRange } from "../value-objects/ScoreAmount";
import { Tile } from "../value-objects/Tile";
import { HandPropertyHelpers } from "../yaku/helpers/HandPropertyHelpers";
import { YakuRegistry } from "../yaku/YakuRegistry";
import type { WinDecomposition, WinResultWin } from "./HandAnalyzer";

import { type PaoKind, paoTrigger } from "./PaoTrigger";

export type FuBreakdownItem = {
  name: string; // Japanese name (e.g., "副底", "中張牌暗刻")
  fu: UdonInt; // Fu value for this item
};

/** Reserved scorer row for the sum of bonus han, not a yaku name. */
export const DORA_HAN_BREAKDOWN_NAME = "ドラ";

export type HanBreakdownItem = {
  name: string; // Japanese name (e.g., "断么九", "対々和")
  han: UdonInt; // Han value for this item
};

export type CalculationDetails = {
  basicPointsFormula: string; // e.g., "40 × 2(3 + 2) = 1280"
  basicPoints: number;
  basicPointsCap: BasicPointsCap;
  finalPointsFormula: string; // Sum of rounded payments, including honba
  finalPoints: number;
};

export type RoundedPayment =
  | { type: "ron"; ron: number }
  | { type: "tsumo"; tsumo: { dealer: number; nonDealer: number } };

export type ScoredPayment = {
  points: number;
  payment: RoundedPayment;
};

export type PaoComponent = {
  kind: PaoKind;
  meldIndex: number;
  component: ScoredPayment;
};

export type ScoreResult = {
  /** Stable yaku identity from the selected reading, never from display rows. */
  pao?: PaoComponent;
  han: UdonInt;
  fu: UdonInt;
  points: number; // Total points including honba
  payment: RoundedPayment;
  fuBreakdown: FuBreakdownItem[]; // Breakdown of fu calculation
  hanBreakdown: HanBreakdownItem[]; // Breakdown of han calculation
  calculationDetails: CalculationDetails; // Details of point calculation
  rawFu: UdonInt; // Fu before rounding up to nearest 10
};

export type BasicPointsCap =
  | "none"
  | "kiriage"
  | "mangan"
  | "haneman"
  | "baiman"
  | "sanbaiman"
  | "yakuman"
  | "multipleYakuman";

export class ScoringService {
  private readonly enableKiriageMangan: boolean;
  private readonly yakuRegistry: YakuRegistry = YakuRegistry.createDefault();
  // A Map: typeudon refuses an index-signature object because it would also
  // answer for names inherited from Object.prototype.
  private static readonly WAIT_TYPE_NAMES: Map<string, string> = new Map([
    ["ryanmen", "両面待ち"],
    ["kanchan", "嵌張待ち"],
    ["penchan", "辺張待ち"],
    ["tanki", "単騎待ち"],
    ["shanpon", "双碰待ち"],
    ["single", "単騎待ち"],
  ]);

  constructor(options?: { enableKiriageMangan?: boolean }) {
    // Nested statements: the VRChat port accepts neither a conditional
    // expression nor a logical condition inside a constructor.
    let enableKiriageMangan = false;
    if (options !== undefined) {
      if (options.enableKiriageMangan === true) {
        enableKiriageMangan = true;
      }
    }
    this.enableKiriageMangan = enableKiriageMangan;
  }

  // Yaku name to han mapping
  private static getYakuHan(
    yakuName: string,
    isOpen: boolean,
    registry: YakuRegistry,
  ): UdonInt {
    // Try to get from registry first (for implemented yaku)
    const yaku = registry.get(yakuName);
    if (yaku) {
      return yaku.getHan(isOpen);
    }

    // Handle new format: "Seat Wind (E)" or "Round Wind (E)"
    const seatWind = ScoringService.extractWindFromLabel(yakuName, "Seat Wind");
    const roundWind = ScoringService.extractWindFromLabel(
      yakuName,
      "Round Wind",
    );
    if (seatWind || roundWind) {
      return UdonTypeConverters.toUdonInt(1); // Both seat wind and round wind are 1 han (連風牌は後で処理)
    }
    const doubleWind = ScoringService.extractWindFromLabel(
      yakuName,
      "Double Wind",
    );
    if (doubleWind) {
      return UdonTypeConverters.toUdonInt(2); // Double wind is 2 han
    }

    // All yaku should be in YakuRegistry, but return 0 as fallback
    return UdonTypeConverters.toUdonInt(0);
  }

  // Yaku name to Japanese mapping
  private static getYakuJapaneseName(
    yakuName: string,
    registry: YakuRegistry,
  ): string {
    // Try to get from registry first (for implemented yaku)
    const yaku = registry.get(yakuName);
    if (yaku) {
      return yaku.japaneseName;
    }

    // Handle new format: "Seat Wind (E)" or "Round Wind (E)"
    const seatWind = ScoringService.extractWindFromLabel(yakuName, "Seat Wind");
    const roundWind = ScoringService.extractWindFromLabel(
      yakuName,
      "Round Wind",
    );
    if (seatWind) {
      return "自風牌";
    }
    if (roundWind) {
      return "場風牌";
    }

    const doubleWind = ScoringService.extractWindFromLabel(
      yakuName,
      "Double Wind",
    );
    if (doubleWind) {
      return "連風牌";
    }

    // All yaku should be in YakuRegistry, but return original name as fallback
    return yakuName;
  }

  private static extractWindFromLabel(
    yakuName: string,
    prefix: string,
  ): string | null {
    const marker = `${prefix} (`;
    if (!yakuName.startsWith(marker) || !yakuName.endsWith(")")) {
      return null;
    }
    const wind = yakuName.slice(marker.length, yakuName.length - 1);
    if (wind === "E" || wind === "S" || wind === "W" || wind === "N") {
      return wind;
    }
    return null;
  }

  // Fu breakdown item name helpers
  private static getMeldFuName(
    meldType: "koutsu" | "kantsu",
    isTerminalOrHonor: boolean,
    isOpen: boolean,
  ): string {
    const typeName = meldType === "koutsu" ? "刻" : "槓";
    const terminalOrHonorName = isTerminalOrHonor ? "么九牌" : "中張牌";
    const openName = isOpen ? "明" : "暗";
    return terminalOrHonorName + openName + typeName;
  }

  // Branches instead of `han ?? yaku.length ?? 0`: that expression mixes a
  // UdonInt with a number, which the VRChat port does not represent.
  private static baseHanOf(winResult: WinResultWin): UdonInt {
    if (winResult.han !== undefined) {
      return winResult.han;
    }
    return UdonTypeConverters.toUdonInt(winResult.yaku?.length ?? 0);
  }

  private static getWaitTypeName(waitType: string): string {
    return ScoringService.WAIT_TYPE_NAMES.get(waitType) ?? waitType;
  }

  private static getPairFuName(
    pairTile: Tile,
    isSeatWind: boolean,
    isRoundWind: boolean,
  ): string {
    if (pairTile.isDragon()) {
      return "役牌雀頭";
    } else if (pairTile.isWind() && (isSeatWind || isRoundWind)) {
      return "役牌雀頭";
    }
    return "雀頭";
  }

  /**
   * Yakuman multiplier of a win: the yaku's own han / 13, ignoring dora.
   */
  static yakumanCountOf(winResult: WinResultWin): number {
    if (!winResult.isYakuman) {
      return 0;
    }
    return Math.floor(Number(ScoringService.baseHanOf(winResult)) / 13);
  }

  /**
   * Basic points of a hand after the Mangan..Yakuman caps, and which cap
   * applied. Split from the formula text so that comparing readings does not
   * pay for building strings it never shows.
   * @param yakumanCount - Number of yakuman a yakuman hand is worth (han / 13 of its yaku, dora excluded); 0 for hands that are not yakuman
   */
  private static capBasicPoints(
    fu: number,
    han: number,
    yakumanCount: number,
    rules: RuleSet,
    enableKiriageMangan: boolean,
  ): { basicPoints: number; cap: BasicPointsCap } {
    // basic = fu * 2^(2+han)
    let basicPoints = fu * 2 ** (2 + han);
    let cap: BasicPointsCap = "none";

    // 切り上げ満貫: 4飜30符または3飜60符（有効な場合のみ）
    if (
      (enableKiriageMangan || rules.kiriageMangan) &&
      ((han === 4 && fu === 30) || (han === 3 && fu === 60))
    ) {
      basicPoints = 2000;
      cap = "kiriage";
    }

    // Cap at Mangan (2000 basic points -> 8000 total for non-dealer)
    // Mangan: 5 Han or 4 Han 40+ Fu or 3 Han 70+ Fu
    // Basic points limit: 2000
    if (basicPoints > 2000) {
      basicPoints = 2000;
      cap = "mangan";
    }
    // Haneman: 6-7 Han -> 3000
    if (han >= 6) {
      basicPoints = Number(rules.hanemanBasePoints);
      cap = "haneman";
    }
    // Baiman: 8-10 Han -> 4000
    if (han >= 8) {
      basicPoints = 4000;
      cap = "baiman";
    }
    // Sanbaiman: 11-12 Han -> 6000
    if (han >= 11) {
      basicPoints = 6000;
      cap = "sanbaiman";
    }
    // Yakuman: 13+ Han -> 8000
    // Multiple yakuman are additive: 8000 per yakuman
    if (yakumanCount >= 2) {
      basicPoints = 8000 * yakumanCount;
      cap = "multipleYakuman";
    } else if (han >= 13) {
      basicPoints = 8000;
      cap = "yakuman";
    }

    return { basicPoints: clampScore(basicPoints), cap };
  }

  /**
   * Calculates basic points with caps (Mangan, Haneman, Baiman, etc.)
   * @param fu - Fu value
   * @param han - Han value
   * @param yakumanCount - Number of yakuman a yakuman hand is worth (han / 13 of its yaku, dora excluded); 0 for hands that are not yakuman
   * @returns The scored basic points, cap and formula
   */
  private calculateBasicPointsWithCaps(
    fu: UdonInt,
    han: UdonInt,
    yakumanCount: number,
    rules: RuleSet,
  ): { basicPoints: number; basicPointsFormula: string; cap: BasicPointsCap } {
    const { basicPoints, cap } = ScoringService.capBasicPoints(
      Number(fu),
      Number(han),
      yakumanCount,
      rules,
      this.enableKiriageMangan,
    );
    const rawBasicPoints = Number(fu) * 2 ** (2 + Number(han));
    const rawFormula = `${fu} × 2(${han} + 2) = ${rawBasicPoints}`;
    let basicPointsFormula = rawFormula;
    switch (cap) {
      case "none":
        break;
      case "kiriage":
        basicPointsFormula = `${rawFormula} → 2000 (切り上げ満貫)`;
        break;
      case "mangan":
        basicPointsFormula = `${rawFormula} → 2000 (満貫)`;
        break;
      case "haneman":
        basicPointsFormula = `跳満 (${han}飜)`;
        break;
      case "baiman":
        basicPointsFormula = `倍満 (${han}飜)`;
        break;
      case "sanbaiman":
        basicPointsFormula = `三倍満 (${han}飜)`;
        break;
      case "multipleYakuman":
        basicPointsFormula = `${yakumanCount}倍役満`;
        break;
      case "yakuman":
        basicPointsFormula = yakumanCount > 0 ? "役満" : `役満 (${han}飜)`;
        break;
    }

    return { basicPoints, basicPointsFormula, cap };
  }

  /**
   * Calculates Fu with breakdown.
   * @returns Object containing fu (rounded), rawFu (before rounding), and fuBreakdown
   */
  private calculateFu(
    winResult: WinResultWin,
    hand: Hand,
    isTsumo: boolean,
    context?: { wind?: string; roundWind?: string },
    collectBreakdown: boolean = true,
  ): { fu: UdonInt; rawFu: UdonInt; fuBreakdown: FuBreakdownItem[] } {
    if (!winResult.isWin) {
      throw new Error("Cannot calculate fu for non-winning hand");
    }

    const fuBreakdown: FuBreakdownItem[] = [];
    let fu = 20; // Base Fu
    if (collectBreakdown) {
      fuBreakdown.push({
        name: "副底",
        fu: UdonTypeConverters.toUdonInt(20),
      });
    }

    // Menzen (closed hand) means no open melds. Ankan (concealed kan) doesn't break menzen.
    const isMenzenHand = HandPropertyHelpers.isMenzen(hand);

    let rawFu = 0;
    if (winResult.yaku?.includes("Chiitoitsu")) {
      // Chiitoitsu: fixed 25 fu
      fuBreakdown.length = 0; // Clear previous breakdown
      if (collectBreakdown) {
        fuBreakdown.push({
          name: "七対子",
          fu: UdonTypeConverters.toUdonInt(25),
        });
      }
      fu = 25;
      rawFu = 25;
    } else if (winResult.yaku?.includes("Pinfu")) {
      // Pinfu Tsumo: 20 Fu
      // Pinfu Ron: 30 Fu (Base 20 + Menzen-Ron 10)
      if (!isTsumo) {
        if (collectBreakdown) {
          fuBreakdown.push({
            name: "門前清栄和",
            fu: UdonTypeConverters.toUdonInt(10),
          });
        }
        fu = 30;
        rawFu = 30;
      } else {
        fu = 20;
        rawFu = 20;
      }
    } else {
      // Standard calculation
      if (isMenzenHand && !isTsumo) {
        if (collectBreakdown) {
          fuBreakdown.push({
            name: "門前清栄和",
            fu: UdonTypeConverters.toUdonInt(10),
          });
        }
        fu += 10; // Menzen-Ron
      } else if (isTsumo) {
        if (collectBreakdown) {
          fuBreakdown.push({
            name: "自摸",
            fu: UdonTypeConverters.toUdonInt(2),
          });
        }
        fu += 2; // Tsumo
      }

      if (winResult.decomposition) {
        const decomp = winResult.decomposition;

        // Wait Fu - Always add wait type (including ryanmen with 0 fu)
        const waitFu = ["kanchan", "penchan", "tanki"].includes(decomp.waitType)
          ? 2
          : 0; // ryanmen, shanpon, single have 0 fu
        if (collectBreakdown) {
          fuBreakdown.push({
            name: ScoringService.getWaitTypeName(decomp.waitType),
            fu: UdonTypeConverters.toUdonInt(waitFu),
          });
        }
        if (waitFu > 0) {
          fu += waitFu;
        }

        // Pair Fu - Always add pair (even if 0 fu)
        if (decomp.pair.length > 0) {
          const pairTile = Tile.firstTile(decomp.pair);
          let pairFu = 0;

          if (pairTile.isDragon()) {
            pairFu = 2;
          } else if (pairTile.isWind()) {
            // Wind pair Fu:
            // - Seat wind pair: +2 Fu
            // - Round wind pair: +2 Fu
            // - Double wind (seat == round == tile): still +2 Fu (連風牌雀頭 2符)
            const isSeatWind = !!(
              context?.wind && pairTile.suit === context.wind
            );
            const isRoundWind = !!(
              context?.roundWind && pairTile.suit === context.roundWind
            );
            if (isSeatWind || isRoundWind) {
              pairFu = 2;
            }
          }

          if (collectBreakdown) {
            const pairName = ScoringService.getPairFuName(
              pairTile,
              !!(
                context?.wind &&
                pairTile.isWind() &&
                pairTile.suit === context.wind
              ),
              !!(
                context?.roundWind &&
                pairTile.isWind() &&
                pairTile.suit === context.roundWind
              ),
            );

            fuBreakdown.push({
              name: pairName,
              fu: UdonTypeConverters.toUdonInt(pairFu),
            });
          }
          fu += pairFu;
        }

        // Meld Fu - Add all melds including shuntsu (0 fu)
        for (const meld of decomp.melds) {
          if (meld.type === "shuntsu") {
            // Shuntsu always has 0 fu, but we add it to breakdown
            if (collectBreakdown) {
              fuBreakdown.push({
                name: "順子",
                fu: UdonTypeConverters.toUdonInt(0),
              });
            }
            continue;
          }

          let meldFu = 0;
          if (meld.type === "koutsu") {
            meldFu = 2;
          } else if (meld.type === "kantsu") {
            meldFu = 8;
          }

          if (meldFu > 0) {
            const firstTile = Tile.firstTile(meld.tiles);
            const isTerminalOrHonor =
              firstTile.isTerminal() || firstTile.isHonor();

            // Check terminals/honors
            if (isTerminalOrHonor) {
              meldFu *= 2;
            }

            // 待ちタイプが辺張待ち、嵌張待ち、または両面待ちの場合、
            // 和了牌は順子の一部として使われるため、刻子は暗刻として扱う
            const waitType = decomp.waitType;
            const isWinTileInSequence = [
              "penchan",
              "kanchan",
              "ryanmen",
            ].includes(waitType);

            const isActuallyOpen =
              meld.isOpen ||
              (!isTsumo &&
                this.meldContainsTile(meld.tiles, decomp.winTile) &&
                !isWinTileInSequence); // 待ちタイプが順子待ちの場合は暗刻として扱う

            if (!isActuallyOpen) {
              // Closed -> Double
              meldFu *= 2;
            }

            // Type guard: meld.type is now "koutsu" | "kantsu"
            if (meld.type === "koutsu" || meld.type === "kantsu") {
              if (collectBreakdown) {
                const meldName = ScoringService.getMeldFuName(
                  meld.type,
                  isTerminalOrHonor,
                  isActuallyOpen,
                );
                fuBreakdown.push({
                  name: meldName,
                  fu: UdonTypeConverters.toUdonInt(meldFu),
                });
              }
              fu += meldFu;
            }
          }
        }
      }

      // Save raw fu before rounding
      rawFu = fu;

      // Open-hand pinfu shape on ron: add 10 fu explicitly
      if (fu === 20 && !isTsumo && !isMenzenHand) {
        if (collectBreakdown) {
          fuBreakdown.push({
            name: "食い平和ロン",
            fu: UdonTypeConverters.toUdonInt(10),
          });
        }
        fu += 10;
        rawFu = fu;
      }

      // Round up to nearest 10
      fu = Math.ceil(fu / 10) * 10;
    }

    return {
      fu: UdonTypeConverters.toUdonInt(fu),
      rawFu: UdonTypeConverters.toUdonInt(rawFu),
      fuBreakdown,
    };
  }

  /** The table keeps its existing saturation policy; an exact host score may refuse it. */
  private static paymentAmount(amount: number, requireExact: boolean): number {
    if (requireExact && !isScoreInRange(amount))
      throw new Error("Scored payment exceeds score range");
    return clampScore(amount);
  }

  /**
   * What the winner collects for a basic-points value, and how it is split.
   */
  private static calculatePayment(
    basicPoints: number,
    isDealer: boolean,
    isTsumo: boolean,
    honba: number,
    rules: RuleSet,
    requireExact = false,
  ): ScoredPayment {
    if (!isTsumo) {
      const multiplier = isDealer ? 6 : 4;
      const rounded = Math.ceil((multiplier * basicPoints) / 100) * 100;
      const points = ScoringService.paymentAmount(
        rounded + Number(rules.honbaPointsPerStick) * honba,
        requireExact,
      );
      return { points, payment: { type: "ron", ron: points } };
    }

    // Split the absent child's base payment before rounding each real payer.
    // The missing seat never contributes honba.
    const extra = rules.splitMissingTsumoShare
      ? isDealer
        ? basicPoints
        : basicPoints / 2
      : 0;
    const honbaPerPayer = Number(rules.honbaPerTsumoPayer) * honba;
    const dealerShare =
      Math.ceil((2 * basicPoints + extra) / 100) * 100 + honbaPerPayer;
    const otherShare =
      Math.ceil((basicPoints + extra) / 100) * 100 + honbaPerPayer;
    const payers = Number(rules.playerCount) - 1;
    if (isDealer) {
      return {
        points: ScoringService.paymentAmount(
          dealerShare * payers,
          requireExact,
        ),
        payment: {
          type: "tsumo",
          tsumo: {
            dealer: 0,
            nonDealer: ScoringService.paymentAmount(dealerShare, requireExact),
          },
        },
      };
    }
    return {
      points: ScoringService.paymentAmount(
        dealerShare + otherShare * (payers - 1),
        requireExact,
      ),
      payment: {
        type: "tsumo",
        tsumo: {
          dealer: ScoringService.paymentAmount(dealerShare, requireExact),
          nonDealer: ScoringService.paymentAmount(otherShare, requireExact),
        },
      },
    };
  }

  /** Show the settled shares, not unrounded basic-point multipliers. */
  private static paymentFormula(
    payment: RoundedPayment,
    points: number,
    isDealer: boolean,
    honba: number,
    rules: RuleSet,
  ): string {
    if (payment.type === "ron") {
      return `ロン支払点 ${ScoringService.formatShare(
        payment.ron,
        honba * Number(rules.honbaPointsPerStick),
      )} = ${points}`;
    }

    const perPayer = honba * Number(rules.honbaPerTsumoPayer);
    const opponents = Number(rules.playerCount) - 1;
    const otherShare = ScoringService.formatShare(
      payment.tsumo.nonDealer,
      perPayer,
    );
    if (isDealer) {
      return `子の支払点 ${otherShare} × ${opponents} = ${points}`;
    }
    const dealerShare = ScoringService.formatShare(
      payment.tsumo.dealer,
      perPayer,
    );
    return `親の支払点 ${dealerShare} + 子の支払点 ${otherShare} × ${opponents - 1} = ${points}`;
  }

  private static formatShare(amount: number, honbaPoints: number): string {
    return honbaPoints === 0
      ? String(amount)
      : `(${amount - honbaPoints} + ${honbaPoints})`;
  }

  /**
   * Points the winner collects for a reading whose fu is already known
   * (dora not counted). Same number calculateScore reports, without the
   * breakdowns and formula text; readings are ranked by it.
   */
  calculateWinPoints(
    winResult: WinResultWin,
    fu: UdonInt,
    isDealer: boolean,
    isTsumo: boolean,
    playerCount: PlayerCount | UdonInt,
    honba: UdonInt,
    selectedRules?: RuleSet,
  ): number {
    const rules = selectedRules ?? RuleSets.forSeatCount(Number(playerCount));
    if (rules.playerCount !== playerCount)
      throw new Error("Scoring rule player count mismatch");
    const han = ScoringService.baseHanOf(winResult);
    if (han === 0n && !winResult.isYakuman) {
      throw new Error("Cannot calculate score without at least one yaku");
    }
    const { basicPoints } = ScoringService.capBasicPoints(
      Number(fu),
      Number(han),
      ScoringService.yakumanCountOf(winResult),
      rules,
      this.enableKiriageMangan,
    );
    return ScoringService.calculatePayment(
      basicPoints,
      isDealer,
      isTsumo,
      Number(honba),
      rules,
    ).points;
  }

  /**
   * Formula reference for already-rounded fu and total han. This does not
   * validate a hand or include honba, riichi deposits or responsibility.
   */
  referencePayment(
    fu: number,
    han: number,
    isDealer: boolean,
    isTsumo: boolean,
    rules: RuleSet,
  ): ScoredPayment {
    return ScoringService.referencePaymentWithHonba(
      fu,
      han,
      isDealer,
      isTsumo,
      rules,
      0,
      this.enableKiriageMangan,
    );
  }

  /** Formula-only queries need no hand evaluator or yaku registry. */
  static referencePaymentWithHonba(
    fu: number,
    han: number,
    isDealer: boolean,
    isTsumo: boolean,
    rules: RuleSet,
    honba: number,
    enableKiriageMangan: boolean = false,
  ): ScoredPayment {
    if (!isScoreInRange(honba) || honba < 0)
      throw new Error("Invalid reference honba");
    if (!isScoreInRange(fu) || !isScoreInRange(han) || fu <= 0 || han <= 0)
      throw new Error("Score reference requires positive fu and han");
    const { basicPoints } = ScoringService.capBasicPoints(
      fu,
      han,
      0,
      rules,
      enableKiriageMangan,
    );
    return ScoringService.calculatePayment(
      basicPoints,
      isDealer,
      isTsumo,
      honba,
      rules,
    );
  }

  calculateScore(
    hand: Hand,
    winResult: WinResultWin,
    doraCount: UdonInt,
    isDealer: boolean,
    isTsumo: boolean,
    playerCount: PlayerCount | UdonInt = PlayerCount.Four,
    honba: UdonInt = UdonTypeConverters.toUdonInt(0),
    context?: { wind: string; roundWind: string },
    selectedRules?: RuleSet,
    requireExactScore = false,
  ): ScoreResult {
    const rules = selectedRules ?? RuleSets.forSeatCount(Number(playerCount));
    if (rules.playerCount !== playerCount)
      throw new Error("Scoring rule player count mismatch");
    if (!winResult.isWin) {
      throw new Error("Cannot calculate score for non-winning hand");
    }

    // Require at least one yaku (Yakuman implies baseHan > 0)
    const baseHan = ScoringService.baseHanOf(winResult);
    if (baseHan === 0n && !winResult.isYakuman) {
      throw new Error("Cannot calculate score without at least one yaku");
    }

    // Menzen (closed hand) means no open melds. Ankan (concealed kan) doesn't break menzen.
    const isMenzenHand = HandPropertyHelpers.isMenzen(hand);

    // 1. Calculate Han with breakdown
    const hanBreakdown: HanBreakdownItem[] = [];
    const trigger = winResult.isYakuman ? paoTrigger(hand.melds) : null;
    let paoHan: UdonInt | undefined;

    if (winResult.yaku) {
      const registry = this.yakuRegistry;
      for (let i = 0; i < winResult.yaku.length; i++) {
        const yakuName = winResult.yaku[i];
        // 行動の境界を越えた配列の要素は存在を証明できないので、ここで確かめる。
        if (yakuName === undefined) {
          throw new Error("Yaku name is missing");
        }
        let yakuHan: UdonInt;
        const contributions = winResult.yakumanHan;
        if (winResult.isYakuman && contributions !== undefined) {
          const contribution = contributions[i];
          if (contribution === undefined) {
            throw new Error("Yakuman contribution is missing");
          }
          yakuHan = contribution;
        } else {
          yakuHan = ScoringService.getYakuHan(
            yakuName,
            !isMenzenHand,
            registry,
          );
        }
        // Retain the selected contribution before localizing the breakdown.
        // A registry default need not match the analyzer's yakuman multiplier.
        if (
          (trigger?.kind === "daisangen" && yakuName === "Daisangen") ||
          (trigger?.kind === "daisuushi" && yakuName === "Daisuushii")
        ) {
          paoHan = yakuHan;
        }
        // 場風と自風を区別して表示
        let displayName = ScoringService.getYakuJapaneseName(
          yakuName,
          registry,
        );

        // Handle new format: "Seat Wind (E)" or "Round Wind (E)"
        const seatWind = ScoringService.extractWindFromLabel(
          yakuName,
          "Seat Wind",
        );
        const roundWind = ScoringService.extractWindFromLabel(
          yakuName,
          "Round Wind",
        );

        if (seatWind || roundWind) {
          const wind = seatWind || roundWind;
          if (wind && context) {
            const isSeatWind = wind === context.wind;
            const isRoundWind = wind === context.roundWind;
            if (isSeatWind && isRoundWind) {
              // 連風牌（場風と自風が同じ場合、親の場合）は2飜
              displayName = "連風牌";
              yakuHan = UdonTypeConverters.toUdonInt(2);
            } else if (seatWind) {
              displayName = "自風牌";
            } else if (roundWind) {
              displayName = "場風牌";
            }
          }
        } else if (
          MahjongConstants.getWinds().some((wind) => wind === yakuName) &&
          context
        ) {
          // Old format support (for backward compatibility)
          const isSeatWind = yakuName === context.wind;
          const isRoundWind = yakuName === context.roundWind;
          if (isSeatWind && isRoundWind) {
            // 連風牌（場風と自風が同じ場合、親の場合）は2飜
            displayName = "連風牌";
            yakuHan = UdonTypeConverters.toUdonInt(2);
          } else if (isSeatWind) {
            displayName = "自風牌";
          } else if (isRoundWind) {
            displayName = "場風牌";
          }
        }
        if (yakuHan > 0n) {
          hanBreakdown.push({
            name: displayName,
            han: yakuHan,
          });
        }
      }
    }

    // A real yakuman is priced by its yaku units. An ordinary hand can still
    // reach the counted-yakuman limit with dora, so distinguish by the verdict.
    const countedDora = winResult.isYakuman
      ? UdonTypeConverters.toUdonInt(0)
      : doraCount;
    if (countedDora > 0n) {
      hanBreakdown.push({
        name: DORA_HAN_BREAKDOWN_NAME,
        han: countedDora,
      });
    }

    const totalHan = baseHan + countedDora;
    const han = UdonTypeConverters.toUdonInt(totalHan);
    if (requireExactScore && han !== totalHan)
      throw new Error("Scored total han exceeds native integer range");

    // 2. Calculate Fu with breakdown
    // Rebuilt with calculateFu's own (optional) property set; the VRChat port
    // does not pass a record whose layout differs from the declared one.
    const fuContext: { wind?: string; roundWind?: string } | undefined =
      context === undefined
        ? undefined
        : { wind: context.wind, roundWind: context.roundWind };
    const { fu, rawFu, fuBreakdown } = this.calculateFu(
      winResult,
      hand,
      isTsumo,
      fuContext,
    );

    // 3. Calculate Basic Points
    const { basicPoints, basicPointsFormula, cap } =
      this.calculateBasicPointsWithCaps(
        fu,
        han,
        ScoringService.yakumanCountOf(winResult),
        rules,
      );

    // 4. Calculate Payment
    const { points, payment } = ScoringService.calculatePayment(
      basicPoints,
      isDealer,
      isTsumo,
      Number(honba),
      rules,
      requireExactScore,
    );
    const finalPointsFormula = ScoringService.paymentFormula(
      payment,
      points,
      isDealer,
      Number(honba),
      rules,
    );

    const calculationDetails: CalculationDetails = {
      basicPointsFormula,
      basicPoints,
      basicPointsCap: cap,
      finalPointsFormula,
      finalPoints: points,
    };

    let pao: PaoComponent | undefined;
    if (trigger !== null && paoHan !== undefined) {
      const units = Number(paoHan) / 13;
      if (
        !Number.isInteger(units) ||
        units <= 0 ||
        units > ScoringService.yakumanCountOf(winResult)
      )
        throw new Error("Invalid responsibility component");
      const base = ScoringService.capBasicPoints(
        Number(fu),
        Number(paoHan),
        units,
        rules,
        false,
      );
      const component = ScoringService.calculatePayment(
        base.basicPoints,
        isDealer,
        isTsumo,
        0,
        rules,
        requireExactScore,
      );
      pao = {
        kind: trigger.kind,
        meldIndex: trigger.meldIndex,
        component,
      };
    }
    return {
      pao,
      han,
      fu,
      points,
      payment: payment,
      fuBreakdown: fuBreakdown,
      hanBreakdown: hanBreakdown,
      calculationDetails,
      rawFu: rawFu,
    };
  }

  /**
   * Calculates basic points only (without payment calculation).
   * Used for comparing different yaku patterns (e.g., Iipeikou vs Sanankou).
   */
  calculateBasicPoints(
    winResult: WinResultWin,
    hand: Hand,
    doraCount: UdonInt,
    isTsumo: boolean,
    context?: { wind?: string; roundWind?: string },
    rules: RuleSet = RuleSets.forPlayerCount(PlayerCount.Four),
  ): number {
    if (!winResult.isWin) {
      throw new Error("Cannot calculate score for non-winning hand");
    }

    // Require at least one yaku (Yakuman implies baseHan > 0)
    const baseHan = ScoringService.baseHanOf(winResult);
    if (baseHan === 0n && !winResult.isYakuman) {
      throw new Error("Cannot calculate score without at least one yaku");
    }

    // 1. Calculate Han
    const han = UdonTypeConverters.toUdonInt(baseHan + doraCount);

    // 2. Calculate Fu
    const { fu } = this.calculateFu(winResult, hand, isTsumo, context, false);

    // 3. Calculate Basic Points
    const { basicPoints } = this.calculateBasicPointsWithCaps(
      fu,
      han,
      ScoringService.yakumanCountOf(winResult),
      rules,
    );

    return basicPoints;
  }

  private meldContainsTile(tiles: readonly Tile[], target: Tile): boolean {
    for (const tile of tiles) {
      if (tile.equals(target)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Calculates fu for a decomposition without requiring a full WinResult.
   * Used for comparing different decomposition candidates.
   */
  calculateFuForDecomposition(
    decomposition: WinDecomposition,
    hand: Hand,
    isTsumo: boolean,
    yaku: string[] = [],
    context?: { wind?: string; roundWind?: string },
  ): { fu: UdonInt; rawFu: UdonInt } {
    // Create a temporary WinResult for the decomposition
    const tempWinResult: WinResultWin = {
      isWin: true,
      yaku,
      han: UdonTypeConverters.toUdonInt(0),
      fu: UdonTypeConverters.toUdonInt(0),
      isYakuman: false,
      isDoubleYakuman: false,
      decomposition: decomposition,
    };

    const result = this.calculateFu(
      tempWinResult,
      hand,
      isTsumo,
      context,
      false,
    );
    return { fu: result.fu, rawFu: result.rawFu };
  }
}
