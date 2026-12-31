import {
  ChunYaku,
  DoubleWindYaku,
  HakuYaku,
  HatsuYaku,
  RoundWindYaku,
  SeatWindYaku,
} from "./honor";
import {
  IipeikouYaku,
  IttsuYaku,
  RyanpeikouYaku,
  SanshokuDoujunYaku,
} from "./sequence";
import {
  ChankanYaku,
  DoubleRiichiYaku,
  HaiteiRaoyueYaku,
  HouteiRaoyuiYaku,
  IppatsuYaku,
  MenzenTsumoYaku,
  RiichiYaku,
  RinshanKaihouYaku,
} from "./situational";
import { ChiitoitsuYaku } from "./special";
import { PinfuYaku, TanyaoYaku } from "./standard";
import { ChinitsuYaku, HonitsuYaku } from "./suit";
import { ChantaYaku, HonroutouYaku, JunchanYaku } from "./terminal";
import {
  SanankouYaku,
  SankantsuYaku,
  SanshokuDoukouYaku,
  ShousangenYaku,
  ToitoiYaku,
} from "./triplet";
import type { IYaku, YakuCategory } from "./types";
import {
  ChihouYaku,
  ChinroutouYaku,
  ChuurenPoutouYaku,
  DaisangenYaku,
  DaisuushiiYaku,
  KokushiMusouYaku,
  NagashiManganYaku,
  RyuuiisouYaku,
  ShousuushiiYaku,
  SuuankouTankiYaku,
  SuuankouYaku,
  SuukantsuYaku,
  TenhouYaku,
  TsuuiisouYaku,
} from "./yakuman";

/**
 * Registry for managing all yaku instances
 */
export class YakuRegistry {
  private yaku: Map<string, IYaku> = new Map<string, IYaku>();
  private yakuByCategory: Map<YakuCategory, IYaku[]> = new Map<
    YakuCategory,
    IYaku[]
  >();

  private constructor() {
    this.registerAllYaku();
  }

  static createDefault(): YakuRegistry {
    return new YakuRegistry();
  }

  /**
   * Register a yaku instance
   */
  /** Return false for a duplicate name without changing either index. */
  register(yaku: IYaku): boolean {
    const name = yaku.name;
    if (this.yaku.has(name)) return false;

    const category = yaku.category;
    const existing = this.yakuByCategory.get(category);
    this.yaku.set(name, yaku);
    if (existing === undefined) {
      this.yakuByCategory.set(category, [yaku]);
    } else {
      existing.push(yaku);
    }
    return true;
  }

  /**
   * Get yaku by name
   */
  get(name: string): IYaku | null {
    return this.yaku.get(name) ?? null;
  }

  /**
   * Get all registered yaku
   */
  getAll(): IYaku[] {
    return Array.from(this.yaku.values());
  }

  /**
   * Get yaku by category
   */
  getByCategory(category: YakuCategory): IYaku[] {
    return this.yakuByCategory.get(category) ?? [];
  }

  /**
   * Register all yaku
   */
  private registerAllYaku(): void {
    // Simple Yaku
    this.register(new TanyaoYaku());
    this.register(new MenzenTsumoYaku());
    this.register(new RiichiYaku());
    this.register(new DoubleRiichiYaku());
    this.register(new IppatsuYaku());
    this.register(new RinshanKaihouYaku());
    this.register(new ChankanYaku());
    this.register(new HaiteiRaoyueYaku());
    this.register(new HouteiRaoyuiYaku());
    this.register(new HakuYaku());
    this.register(new HatsuYaku());
    this.register(new ChunYaku());

    // Wind yaku
    this.register(new SeatWindYaku());
    this.register(new RoundWindYaku());
    this.register(new DoubleWindYaku());
    // Sequence-based
    this.register(new SanshokuDoujunYaku());
    this.register(new IttsuYaku());
    // Suit-based
    this.register(new HonitsuYaku());
    this.register(new ChinitsuYaku());
    // Terminal-based
    this.register(new ChantaYaku());
    this.register(new JunchanYaku());

    // Standard yaku
    this.register(new PinfuYaku());
    this.register(new IipeikouYaku());
    // Sequence-based
    this.register(new RyanpeikouYaku());
    // Triplet-based
    this.register(new ToitoiYaku());
    this.register(new SanankouYaku());
    this.register(new SanshokuDoukouYaku());
    this.register(new SankantsuYaku());
    this.register(new ShousangenYaku());
    // Terminal-based
    this.register(new HonroutouYaku());
    // Special
    this.register(new ChiitoitsuYaku());
    // Yakuman
    this.register(new KokushiMusouYaku());
    this.register(new SuuankouYaku());
    this.register(new SuuankouTankiYaku());
    this.register(new ChuurenPoutouYaku());
    this.register(new DaisangenYaku());
    this.register(new ShousuushiiYaku());
    this.register(new DaisuushiiYaku());
    this.register(new TsuuiisouYaku());
    this.register(new ChinroutouYaku());
    this.register(new RyuuiisouYaku());
    this.register(new SuukantsuYaku());
    this.register(new TenhouYaku());
    this.register(new ChihouYaku());
    this.register(new NagashiManganYaku());
  }
}
