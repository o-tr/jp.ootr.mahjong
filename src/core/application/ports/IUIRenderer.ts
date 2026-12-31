import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

/**
 * One seat as the name display shows it.
 *
 * Only scalars, so the data reaches a renderer that is a separate behaviour:
 * a whole GameStateDTO holds class instances and arrays inside its elements,
 * which cannot cross to another behaviour.
 */
export type SeatNameData = {
  index: UdonInt;
  name: string;
  score: UdonInt;
  wind: string;
  isDealer: boolean;
};

export type SeatNamesData = {
  /** One entry per player in seat order. */
  seats: SeatNameData[];
};

export type DiscardDisplayData = {
  tileCode: UdonInt;
  isRiichi: boolean;
  isTsumogiri: boolean;
};

export type MeldDisplayData = {
  type: "chi" | "pon" | "kan" | "pair";
  tiles: UdonInt[];
  isOpen: boolean;
  /** "none" unless `type` is "kan". */
  kanType: "ankan" | "minkan" | "kakan" | "none";
  sourcePlayerIndex: UdonInt | null;
};

/**
 * One seat of the table as the renderer draws it.
 *
 * A plain record rather than PlayerStateDTO: a renderer that is a separate
 * behaviour cannot take class instances, nor arrays of records that hold
 * arrays of records. A seat is therefore passed on its own (`renderSeat`) and
 * the table-wide state follows in `renderTable`.
 */
export type SeatDisplayData = {
  index: UdonInt;
  name: string;
  score: UdonInt;
  wind: string;
  isDealer: boolean;
  seatCount: UdonInt;
  /** All hands are face up and read-only during settlement. */
  handsPublic: boolean;
  hand: UdonInt[];
  discards: DiscardDisplayData[];
  melds: MeldDisplayData[];
  kitas: UdonInt[];
  isRiichi: boolean;
  isTemporaryFuriten: boolean;
  isRiichiFuriten: boolean;
  isIppatsuEligible: boolean;
  isNagashiCandidate: boolean;
  /** The first discard wind of the seat, or null while there is none. */
  firstDiscard: UdonInt | null;
};

export type PaoDisplayData = {
  offenderId: UdonInt;
  targetId: UdonInt;
  type: string;
};

/** The state shared by all seats. */
export type TableDisplayData = {
  round: string;
  roundWind: string;
  roundNumber: UdonInt;
  honba: UdonInt;
  riichiSticks: UdonInt;
  wallRemaining: UdonInt;
  currentPlayerIndex: UdonInt;
  doraIndicators: UdonInt[];
  paoResponsibilities: PaoDisplayData[];
};

export type WinDisplayData = {
  playerName: string;
  /** One yaku per line, e.g. "立直 1翻". */
  yakuList: string;
  /** Optional locale variant from exactly the same scored rows. */
  englishYakuList?: string;
  hanFu: string;
  /** Optional raw display values; old callers can still supply only hanFu. */
  han?: number;
  /** When han is present, absent fu means the score has no applicable fu. */
  fu?: number;
  points: string;
  /** Exact amount already used by points; not the net settlement change. */
  pointValue?: number;
};

export type ScoreChangeData = {
  playerName: string;
  /** Authoritative final placement, separate from the player name. */
  finalRank?: number;
  oldScore: UdonInt;
  newScore: UdonInt;
  delta: UdonInt;
};

export type TenpaiStatusData = {
  playerName: string;
  isTenpai: boolean;
};

/**
 * Structured result of one round, for renderers that show a result screen.
 *
 * Fields that do not apply to a result kind are empty rather than absent:
 * `winners` is empty for a draw, `tenpaiStatuses` is empty for a win and for an
 * abortive draw, and `subtitle` is "" when there is nothing to add to `title`.
 */
export type RoundResultHeading = "ron" | "tsumo" | "nagashi-mangan" | "draw";

export type RoundDrawReason =
  | "kyuushu"
  | "four-winds"
  | "four-riichi"
  | "four-kan"
  | "triple-ron"
  | "exhaustive";

export type RoundResultDisplayData = {
  /**
   * Tells the results of one game apart. A renderer that collects
   * confirmations over the network uses it to keep a confirmation of one
   * result from counting for another; a single-process game passes 0.
   */
  resultId: UdonInt;
  type: "win" | "draw";
  /** Optional local presentation key, not part of synchronized state. */
  heading?: RoundResultHeading;
  drawReason?: RoundDrawReason;
  title: string;
  /** Round subtitle without a match-end suffix. */
  subtitle: string;
  matchEnded?: boolean;
  winners: WinDisplayData[];
  tenpaiStatuses: TenpaiStatusData[];
  /** One entry per player in seat order, including players whose score did not change. */
  scoreChanges: ScoreChangeData[];
  isTsumo: boolean;
};

export type IUIRenderer = {
  /**
   * 一人分の席を描く。全席を描いたあとで renderTable を呼ぶ（presentGameState）。
   */
  renderSeat(seat: SeatDisplayData): void;
  /**
   * renderSeat で渡した全席に共通の状態を描き、一回の描画を締める。
   */
  renderTable(table: TableDisplayData): void;
  /**
   * 席名だけを描き直す。renderSeat / renderTable と違い、手牌や選択中の牌の表示には触れない。
   */
  renderSeatNames(seatNames: SeatNamesData): void;
  renderMessage(message: string): void;
  renderError(error: string): void;
  // Required rather than optional: a caller of an optional method has to test
  // the method as a value, and TypeUdon has no run-time representation for that.
  renderRoundResult(resultData: RoundResultDisplayData): void;
  clearScreen(): void;
};

/**
 * Whether everyone who has to confirm the shown round result has done so.
 *
 * Separate from IUIRenderer because only the network game waits on it: the
 * single-process game asks its input provider instead.
 */
export type IRoundResultConfirmation = {
  isRoundResultConfirmed(): boolean;
};
