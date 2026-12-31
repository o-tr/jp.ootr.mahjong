import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { Wind } from "../../config/mahjong";
import type { WinDecomposition } from "../services/HandAnalyzer";
import type { Hand } from "../value-objects/Hand";
import type { Tile, TileCounts, TileKind } from "../value-objects/Tile";

/**
 * Pre-computed analysis of melds to avoid repeated iterations
 */
export type MeldAnalysis = {
  meldCount: UdonInt;
  hasOpenMeld: boolean;
  hasChi: boolean;
  ankanCount: UdonInt;
  openTriplets: Array<{ tileKind: TileKind }>;
  meldTilesForRemoval: TileCounts;
};

export type WinningShapeFacts = {
  standard: boolean;
  chiitoitsu: boolean;
  kokushi: boolean;
};

/**
 * Context passed to yaku check methods
 */
export type YakuCheckContext = {
  hand: Hand;
  /** Facts computed from this exact hand and normalized counts. */
  winningShape?: WinningShapeFacts;
  winTile: Tile;
  decomposition: WinDecomposition | null;
  isTsumo: boolean;
  isRiichi: boolean;
  isDoubleRiichi: boolean;
  isIppatsu: boolean;
  isRinshan: boolean;
  isChankan: boolean;
  isHaitei: boolean;
  isHoutei: boolean;
  isFirstTurn: boolean;
  wind: Wind;
  roundWind: Wind;
  meldAnalysis: MeldAnalysis; // Optional pre-computed meld analysis
  tileCounts: TileCounts; // Pre-computed tile counts (red-normalized, indexed by TileKind)
};

/**
 * Wait-shape details a yaku check can report alongside its result.
 */
export type YakuCheckMetadata = {
  isTanki?: boolean;
  is9SidedWait?: boolean;
  is13SidedWait?: boolean;
};

/**
 * Result from a yaku check
 */
export type YakuCheckResult = {
  isValid: boolean;
  han?: UdonInt; // Override han value if special calculation needed
  isYakuman?: boolean;
  name?: string; // Optional name override
  hanConfig?: YakuHanConfig; // Optional config override
  metadata?: YakuCheckMetadata; // Wait-shape details reported by yakuman checks
};

/**
 * Configuration for a yaku's han values
 */
export type YakuHanConfig = {
  type: "fixed" | "variable" | "yakuman";
  menzen?: UdonInt; // Han when closed
  open?: UdonInt; // Han when open (kui-sagari)
  fixed?: UdonInt; // Han value if type is "fixed"
  yakumanMultiplier?: UdonInt; // 1 for normal yakuman, 2 for double
};

/**
 * Yaku category for organization
 */
export type YakuCategory =
  | "standard" // 1-3 han regular yaku
  | "situational" // Riichi, Ippatsu, etc.
  | "honor" // Dragons, Winds
  | "sequence" // Pattern-based (Sanshoku, Ittsu, etc.)
  | "triplet" // Toitoi, Sanankou, etc.
  | "suit" // Honitsu, Chinitsu
  | "terminal" // Chanta, Junchan, Honroutou
  | "special" // Chiitoitsu
  | "yakuman";

/**
 * Base interface for all yaku
 */
export type IYaku = {
  readonly name: string; // English name (e.g., "Tanyao")
  readonly japaneseName: string; // Japanese name (e.g., "断么九")
  readonly hanConfig: YakuHanConfig;
  readonly isYakuman: boolean;
  readonly requiresMenzen: boolean; // Cannot be achieved with open melds
  readonly category: YakuCategory;
  /**
   * False when the verdict is the same for every way of splitting the hand
   * (it reads the tiles and the situation, never `context.decomposition`), so
   * one verdict serves all readings of a hand.
   */
  readonly dependsOnDecomposition: boolean;

  /**
   * Check if this yaku is satisfied
   */
  check(context: YakuCheckContext): YakuCheckResult;

  /**
   * Get han value for current hand state
   */
  getHan(isOpen: boolean): UdonInt;

  /**
   * Get display name (may include context, e.g., "Seat Wind (E)")
   */
  getDisplayName(context: YakuCheckContext): string;
};
