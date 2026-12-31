import type { WinDecomposition } from "../../domain/services/HandAnalyzer";
import type {
  BasicPointsCap,
  HanBreakdownItem,
} from "../../domain/services/ScoringService";
import { standardWaitLabel } from "./WaitShapeLabels";

// Scoring emits Japanese names. Keep the translation at the display boundary;
// a new yaku needs its entry here.
export class WinDetailLabels {
  private static readonly englishNames: Map<string, string> = new Map([
    ["断么九", "Tanyao"],
    ["門前清自摸和", "Menzen Tsumo"],
    ["立直", "Riichi"],
    ["ダブル立直", "Double Riichi"],
    ["一発", "Ippatsu"],
    ["嶺上開花", "Rinshan Kaihou"],
    ["槍槓", "Chankan"],
    ["海底撈月", "Haitei Raoyue"],
    ["河底撈魚", "Houtei Raoyui"],
    ["白", "Haku"],
    ["發", "Hatsu"],
    ["中", "Chun"],
    ["自風牌", "Seat Wind"],
    ["場風牌", "Round Wind"],
    ["連風牌", "Double Wind"],
    ["三色同順", "Sanshoku Doujun"],
    ["一気通貫", "Ittsu"],
    ["混一色", "Honitsu"],
    ["清一色", "Chinitsu"],
    ["混全帯么九", "Chanta"],
    ["純全帯么九", "Junchan"],
    ["平和", "Pinfu"],
    ["一盃口", "Iipeikou"],
    ["二盃口", "Ryanpeikou"],
    ["対々和", "Toitoi"],
    ["三暗刻", "Sanankou"],
    ["三色同刻", "Sanshoku Doukou"],
    ["三槓子", "Sankantsu"],
    ["小三元", "Shousangen"],
    ["混老頭", "Honroutou"],
    ["七対子", "Chiitoitsu"],
    ["国士無双", "Kokushi Musou"],
    ["四暗刻", "Suuankou"],
    ["四暗刻単騎", "Suuankou Tanki"],
    ["九蓮宝燈", "Chuuren Poutou"],
    ["大三元", "Daisangen"],
    ["小四喜", "Shousuushii"],
    ["大四喜", "Daisuushii"],
    ["字一色", "Tsuuiisou"],
    ["清老頭", "Chinroutou"],
    ["緑一色", "Ryuuiisou"],
    ["四槓子", "Suukantsu"],
    ["天和", "Tenhou"],
    ["地和", "Chihou"],
    ["流し満貫", "Nagashi Mangan"],
    ["ドラ", "Dora"],
    ["副底", "Base"],
    ["門前清栄和", "Closed ron"],
    ["自摸", "Tsumo"],
    ["役牌雀頭", "Value pair"],
    ["雀頭", "Pair"],
    ["順子", "Sequence"],
    ["食い平和ロン", "Open-hand ron minimum"],
    ["両面待ち", "Two-sided"],
    ["嵌張待ち", "Closed middle"],
    ["辺張待ち", "Edge"],
    ["単騎待ち", "Single tile"],
    ["双碰待ち", "Double pair"],
    ["中張牌明刻", "Open simple triplet"],
    ["中張牌明槓", "Open simple kan"],
    ["中張牌暗刻", "Closed simple triplet"],
    ["中張牌暗槓", "Closed simple kan"],
    ["么九牌明刻", "Open terminal/honor triplet"],
    ["么九牌明槓", "Open terminal/honor kan"],
    ["么九牌暗刻", "Closed terminal/honor triplet"],
    ["么九牌暗槓", "Closed terminal/honor kan"],
  ]);

  static wait(type: string, english: boolean): string {
    return (
      standardWaitLabel(type === "single" ? "tanki" : type, english) ?? type
    );
  }

  /** Labels the scorer's group, not necessarily a physically declared meld. */
  static scoredGroupOpenLabel(
    type: WinDecomposition["melds"][number]["type"],
    isOpen: boolean,
  ): string {
    // A concealed triplet completed by ron is open for scoring without a call.
    if (isOpen) return type === "koutsu" ? "明刻（符計算上）" : "副露";
    if (type === "shuntsu") return "暗順";
    if (type === "kantsu") return "暗槓";
    return "暗刻";
  }

  /** Display the actual scorer cap without re-deriving its rules from han and fu. */
  static scoreLimit(
    cap: BasicPointsCap,
    english: boolean,
    naturalYakumanCount: number = 0,
  ): string | null {
    if (naturalYakumanCount > 0)
      return WinDetailLabels.yakumanUnit(naturalYakumanCount, english);
    switch (cap) {
      case "none":
        return null;
      case "kiriage":
      case "mangan":
        return english ? "Mangan" : "満貫";
      case "haneman":
        return english ? "Haneman" : "跳満";
      case "baiman":
        return english ? "Baiman" : "倍満";
      case "sanbaiman":
        return english ? "Sanbaiman" : "三倍満";
      case "yakuman":
      case "multipleYakuman":
        return english ? "Yakuman" : "役満";
    }
  }

  static yakumanUnit(count: number, english: boolean): string {
    if (count === 1) return english ? "Yakuman" : "役満";
    if (count === 2) return english ? "Double yakuman" : "ダブル役満";
    return english ? `${count}x yakuman` : `${count}倍役満`;
  }

  // The scorer stores natural-yakuman contributions in units of 13 han.
  // Only callers with the natural verdict use this formatter.
  static yakumanContribution(han: number, english: boolean): string {
    return WinDetailLabels.yakumanUnit(han / 13, english);
  }

  /** The scored result omits fu only for natural yakuman. */
  static scoredHanFu(
    han: number,
    fu: number | undefined,
    english: boolean,
  ): string {
    if (fu === undefined)
      return WinDetailLabels.yakumanContribution(han, english);
    return english ? `${han} han / ${fu} fu` : `${han}翻${fu}符`;
  }

  static label(name: string, english: boolean): string {
    if (!english) return name;
    return WinDetailLabels.englishNames.get(name) ?? name;
  }
}

/** Format compact winner rows from scored values, never from another locale's text. */
export function winnerYakuList(
  entries: readonly HanBreakdownItem[],
  english: boolean,
  naturalYakuman = false,
): string {
  const lines: string[] = [];
  for (const entry of entries) {
    const label = WinDetailLabels.label(entry.name, english);
    const value = naturalYakuman
      ? WinDetailLabels.yakumanContribution(Number(entry.han), english)
      : `${entry.han}` + (english ? " han" : "翻");
    lines.push(`${label} ${value}`);
  }
  return lines.join("\n");
}
