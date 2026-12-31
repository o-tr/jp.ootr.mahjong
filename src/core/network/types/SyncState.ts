import {
  type UdonInt,
  type UdonLong,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { type RuleSet, RuleSets } from "../../config/RuleSet";
import { GameLength } from "../../domain/value-objects/GameLength";
import { isSeatPermutation } from "../../domain/value-objects/SeatOrder";
import type { PlayerCount } from "./PlayerCount";
import type { PlayerIndex } from "./PlayerIndex";
import type { SyncActionType } from "./SyncActionTypes";

/**
 * 同期変数の型定義
 *
 * VRChatのUdonSharpでは同期変数はマスターのみが更新可能。
 * このモジュールはネットワーク経由で同期されるゲーム状態を定義する。
 *
 * 牌のシリアライズ形式:
 * - 数牌: "<rank><suit>" (例: "1m"=一萬, "5p"=五筒, "9s"=九索)
 * - 赤ドラ: "0m" / "0p" / "0s"
 * - 字牌: "1z".."7z" (例: "1z"=東, "5z"=白)
 */

/**
 * ゲームの進行フェーズ
 *
 * - lobby: プレイヤー参加/離脱可能な初期状態
 * - waiting: ゲーム/ラウンド開始準備中（山生成、プレイヤー確定）
 * - playing: 麻雀ゲーム進行中
 * - ended: ラウンド/ゲーム結果表示中
 */
export type GamePhase = "lobby" | "waiting" | "playing" | "ended";

/** Wall-clock milliseconds on the numeric snapshot domain shared by JSON and the wire. */
export function isSyncTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * 場風
 */
export type Wind = "E" | "S" | "W" | "N";

/**
 * 副露（単一のフラットな record）
 *
 * PON/CHI: concealed: false、source 必須
 * KAN: kanType 必須。暗槓の場合 concealed: true かつ source なし
 *
 * 判別可能ユニオンにすると 3 アーム以上の union が保存型として
 * typeudon に拒否されるため、1 つの record に平坦化している。
 */
export type SyncMeld = {
  readonly type: "PON" | "CHI" | "KAN";
  readonly tiles: readonly string[];
  readonly concealed: boolean;
  readonly source?: UdonInt;
  readonly kanType?: "ankan" | "minkan" | "kakan";
};

/**
 * プレイヤースロットの同期状態
 *
 * pid が null の場合は CPU プレイヤー
 */
export type SyncPlayerSlot = {
  /** プレイヤーID（null = CPU） */
  pid: string | null;
  /** プレイヤー名 */
  name: string;
  /** マスターかどうか */
  master: boolean;
  /** 接続中かどうか */
  conn: boolean;
  /** スコア（点数） */
  score: UdonInt;
  /** 手牌（シリアライズ形式の文字列配列） */
  hand: readonly string[];
  /** 捨て牌（シリアライズ形式の文字列配列） */
  disc: readonly string[];
  /** 捨て牌フラグ配列（discと同じ長さ、bit0=tsumo, bit1=立直の横向き表示。宣言の成立判定には使わない） */
  discFlags: readonly UdonInt[];
  /** 副露（鳴き） */
  melds: readonly SyncMeld[];
  /** 北抜きした牌（3人麻雀用） */
  kitas: readonly string[];
  /** リーチ状態 */
  riichi: boolean;
  /** リーチ宣言ターン（一発判定用） */
  riichiTurn: UdonInt;
  /**
   * 同巡振聴（和了牌を見逃してから次の自分のツモまで）
   *
   * 見逃した打牌は他家の河にしか残らず、鳴かれると河からも消えるため、
   * 受信側で再導出できない。マスターが打牌の適用時に確定させて同期する。
   */
  furiten: boolean;
  /** 立直後振聴（立直後に和了牌を見逃した。局の終わりまで解除されない） */
  riichiFuriten: boolean;
  /**
   * 一発の資格が残っているか
   *
   * 立直宣言で立て、その席の次の打牌、または誰かの鳴き（ポン・チー・槓・北抜き）で
   * 下ろす。鳴きの履歴は同期状態に残らないため、マスターが適用時に確定させる。
   */
  ippatsu: boolean;
  /**
   * ダブル立直か（最初の巡目の打牌で立直を宣言した）
   *
   * 宣言時の巡目は後から再導出できないので、宣言の適用時に確定させて同期する。
   */
  doubleRiichi: boolean;
  /** ツモ牌（nullの場合ツモなし） */
  drawnTile: string | null;
};

/**
 * 直前のアクション情報
 */
export type SyncAction = {
  /** アクションを実行したプレイヤーのインデックス */
  playerIndex: PlayerIndex;
  /** アクションの種類 */
  type: SyncActionType;
  /** 対象牌（nullable） */
  tile?: string;
  /** 副露牌（nullable） */
  meldTiles?: readonly string[];
  /** 放銃元。ロンの結果を受信側でも再計算するために保持する。 */
  fromPlayer?: UdonInt;
  /** アクションシーケンス番号 */
  seq: UdonInt;
};

/**
 * 保留中のアクション（鳴き判定待ちなど）
 */
export type SyncPending = {
  /** 保留の種類 */
  type: "call" | "ron" | "chi" | "chankan";
  /** 対象牌 */
  tile: string;
  /** 打牌したプレイヤーのインデックス */
  fromPlayer: UdonInt;
  /** 現在の優先段階で応答を求める席（実行時は最大1席） */
  waitingFor: UdonInt[];
  /** 現在の優先段階で応答済み、または対象外の席 */
  responses: UdonInt[];
  /** Accepted rons on a discard or concealed-kan offer while a four-seat abort is still possible. */
  acceptedRonSeats?: UdonInt[];
};

/**
 * standard: the built-in CPU. tsumogiri: discards the drawn tile and never
 * calls or declares. defensive: standard, except that against a riichi it makes
 * no open call, and unless it can stay tenpai it discards a proven safe tile.
 */
export type SyncCpuStyle = "standard" | "tsumogiri" | "defensive";

/**
 * ゲーム全体の同期状態
 *
 * UdonSyncedとして同期される。マスターのみが更新可能。
 * Private transition drafts own their scalar records and pending lists;
 * readonly tile branches may be shared with the committed state and must
 * be replaced, never mutated. Public reads and transport boundaries use
 * detached deep copies.
 */
export type SyncGameState = {
  // --- Ordering/Recovery フィールド ---

  /**
   * 単調増加する状態バージョン
   * マスターが状態を更新するたびに1ずつ増加。
   * スレーブは受信した状態のversionが自身の保持するversionより大きい場合のみ適用。
   */
  version: UdonInt;

  /**
   * マスター更新時刻（epoch ms）
   * デバッグおよびログ用途。古い状態の検出にも使用可能。
   */
  lastSyncTime: number;

  /**
   * 最後に適用されたアクションシーケンス番号
   * マスターはこの番号以下のアクションを無視することで重複適用を防止。
   */
  lastActionSeq: UdonInt;

  // --- ゲーム状態 ---

  /** ゲームフェーズ */
  phase: GamePhase;
  /** 場風 */
  wind: Wind;
  /** ラウンド番号（1-4） */
  round: UdonInt;
  /** 本場 */
  honba: UdonInt;
  /** 供託リーチ棒数 */
  riichiSticks: UdonInt;
  /** プレイヤースロット（3-4人対応） */
  slots: SyncPlayerSlot[];
  /** プレイヤー人数 */
  readonly playerCount: PlayerCount;
  /** Stable match rule identity, independent of state and wire revisions. */
  readonly ruleId: UdonInt;
  readonly ruleVersion: UdonInt;
  /** Actual match starting score, including any explicit lobby override. */
  readonly startingPoints: UdonInt;
  readonly matchLength: GameLength;
  /**
   * Default lobby choice for CPU seats. It is synced so that a new
   * authority plays CPU seats the same way. Every style still takes a win.
   */
  cpuStyle: SyncCpuStyle;
  /** Null follows cpuStyle, including on legacy tables. */
  takeoverStyle: SyncCpuStyle | null;
  /** Bit i marks a human replaced during this match when a separate style is active. */
  takeoverMask: UdonInt;
  /** 親のインデックス */
  dealer: PlayerIndex;
  /** 現在のプレイヤーインデックス */
  current: PlayerIndex;
  /** 山の生成シード */
  seed: UdonInt;
  /**
   * Seed of the rematch/initial-assignment draw that produced this match's
   * seating. 0 for a match that was not seated by a rematch assignment.
   * Wall seed changes never touch it.
   */
  assignmentSeed: UdonInt;
  /**
   * Immutable initial seat order: entry i is the seat of the preceding lobby
   * that now sits at seat i. A permutation of 0..playerCount-1 (identity when
   * no assignment was made). Independent of the rotating dealer.
   */
  initialSeats: readonly UdonInt[];
  /**
   * Id of the multi-human rematch proposal the owner opened with this lobby
   * revision, 0 when none. Seated humans confirm it by id. Only the proposing
   * publication sets it; every other publication resets it, so it never
   * outlives the revision the proposal is bound to. Ownership changes leave a
   * stale non-zero value until the next publication; the new authority holds
   * no such proposal and rejects confirmations for it.
   */
  rematchProposalId: UdonInt;
  /**
   * Seats (bit i = slot i, 4 bits) whose seated human has confirmed the open
   * rematch proposal, the owner's own proposal included. Published with the
   * proposal id so clients can show who is still pending; 0 when no proposal
   * is open. Reset together with `rematchProposalId` on every other
   * publication. After an ownership change a stale value remains until the
   * next publication, exactly like the id.
   */
  rematchConfirmed: UdonInt;
  /** ツモ位置（次にツモる牌のインデックス） */
  drawIdx: UdonInt;
  /** 表ドラの数 */
  doraCount: UdonInt;
  /** ドラ表示牌（キャッシュ: 毎回Wallを再構築しないため） */
  doraIndicators: readonly string[];
  /** 山の残り牌数（海底/河底判定用） */
  wallCount: UdonInt;
  /**
   * 現在のツモ牌が嶺上牌（槓・北抜きの補充）か
   *
   * 直前のアクションは次のアクションで上書きされるため、嶺上開花と、
   * 嶺上牌で牌山が尽きた場合の海底を区別できない。マスターが補充の
   * 適用時に立て、次のアクションで下ろす。
   */
  replacementDraw: boolean;
  /**
   * 第一巡が途切れていないか（天和・地和・ダブル立直の判定用）
   *
   * 鳴きの履歴は同期状態に残らないので、マスターが鳴きと一巡の終わりの
   * 適用時に下ろす。
   */
  firstTurn: boolean;
  /** 直前のアクション */
  lastAction: SyncAction | null;
  /** 保留中のアクション（鳴き判定待ちなど） */
  pending: SyncPending | null;
  /** タイムアウト秒数（0=無制限） */
  timeout: UdonInt;
  /** Null keeps the legacy wall timestamp and single timeout. */
  clock: ActionClock | null;
  /** Epoch ms on legacy tables, unsigned server milliseconds on shared tables. */
  turnStartTime: UdonLong;
  /** ライブ壁のタイル配列（ツモ順序維持、末尾からpop） */
  liveWallTiles: readonly string[];
  /** 死に壁のタイル配列（嶺上牌・ドラ表示牌含む） */
  deadWallTiles: readonly string[];
};

/**
 * Serialized version of SyncGameState for UdonSharp transmission.
 * UdonSharp has limitations on nested objects and JSON serialization.
 */
export type SerializedSyncGameState = {
  /** JSON serialized string of SyncGameState */
  json: string;
  /** Version number for quick checking */
  version: UdonInt;
};

export type ActionClock = {
  callSeconds: number;
  bankSeconds: number;
  reserveMs: readonly number[];
};

/** Resolve the immutable profile carried by an authoritative snapshot. */
export class SyncRules {
  static cpuStyleAt(state: SyncGameState, seat: UdonInt): SyncCpuStyle {
    if (
      state.takeoverStyle !== null &&
      (Number(state.takeoverMask) & (1 << Number(seat))) !== 0
    )
      return state.takeoverStyle;
    return state.cpuStyle;
  }

  static validTakeovers(state: SyncGameState): boolean {
    if (state.takeoverStyle === null || state.phase === "lobby")
      return state.takeoverMask === 0n;
    if (
      state.takeoverMask < 0n ||
      state.takeoverMask >= (state.playerCount === 3n ? 8n : 16n)
    )
      return false;
    for (let i = 0; i < state.slots.length; i++) {
      if (
        (Number(state.takeoverMask) & (1 << i)) !== 0 &&
        state.slots[i]?.pid !== null
      )
        return false;
    }
    return true;
  }

  static freshClock(
    count: PlayerCount,
    callSeconds: number,
    bankSeconds: number,
  ): ActionClock {
    const reserveMs: number[] = [];
    for (let i = 0; i < Number(count); i++) reserveMs.push(bankSeconds * 1000);
    return { callSeconds, bankSeconds, reserveMs };
  }

  static validClock(state: SyncGameState): boolean {
    const clock = state.clock;
    if (clock === null) return true;
    if (
      state.timeout < 0n ||
      state.timeout > 65535n ||
      !Number.isInteger(clock.callSeconds) ||
      clock.callSeconds < 0 ||
      clock.callSeconds > 65535 ||
      !Number.isInteger(clock.bankSeconds) ||
      clock.bankSeconds < 0 ||
      clock.bankSeconds > 255 ||
      clock.reserveMs.length !== Number(state.playerCount) ||
      state.turnStartTime < 0n ||
      state.turnStartTime > 4294967295n
    )
      return false;
    for (const ms of clock.reserveMs)
      if (!Number.isInteger(ms) || ms < 0 || ms > clock.bankSeconds * 1000)
        return false;
    return true;
  }

  /** Validate the match configuration even for local transports without a codec. */
  static isValid(state: SyncGameState): boolean {
    return (
      SyncRules.validClock(state) &&
      SyncRules.validTakeovers(state) &&
      RuleSets.isSupported(
        state.playerCount,
        state.ruleId,
        state.ruleVersion,
      ) &&
      RuleSets.isValidStartingPoints(state.startingPoints) &&
      (state.matchLength === GameLength.Tonpuusen ||
        state.matchLength === GameLength.Hanchan)
    );
  }

  private static sameProfile(a: SyncGameState, b: SyncGameState): boolean {
    return (
      a.playerCount === b.playerCount &&
      a.ruleId === b.ruleId &&
      a.ruleVersion === b.ruleVersion &&
      a.startingPoints === b.startingPoints
    );
  }

  static sameMatch(a: SyncGameState, b: SyncGameState): boolean {
    return (
      SyncRules.sameProfile(a, b) &&
      a.matchLength === b.matchLength &&
      SyncRules.sameClockPolicy(a, b)
    );
  }

  private static sameClockPolicy(a: SyncGameState, b: SyncGameState): boolean {
    return (
      a.clock?.callSeconds === b.clock?.callSeconds &&
      a.clock?.bankSeconds === b.clock?.bankSeconds &&
      (a.clock === null || a.timeout === b.timeout)
    );
  }

  /**
   * A follower still in the lobby may miss the final lobby write before Start.
   * Accept the authority's chosen length, retaining the same profile, or a
   * canonical other-size profile if both settings changed between snapshots.
   */
  static isLobbyMatchLengthChange(
    next: SyncGameState,
    previous: SyncGameState,
  ): boolean {
    if (
      previous.phase !== "lobby" ||
      next.matchLength === previous.matchLength ||
      !SyncRules.isValid(next) ||
      !SyncRules.sameClockPolicy(next, previous)
    )
      return false;
    return next.playerCount === previous.playerCount
      ? SyncRules.sameProfile(next, previous)
      : SyncRules.isTableModePreset(next);
  }

  /** A seat-count change by itself retains the published match length. */
  static isTableModeChange(
    next: SyncGameState,
    previous: SyncGameState,
  ): boolean {
    if (
      next.playerCount === previous.playerCount ||
      next.matchLength !== previous.matchLength ||
      !SyncRules.isValid(next) ||
      !SyncRules.sameClockPolicy(next, previous)
    )
      return false;
    return SyncRules.isTableModePreset(next);
  }

  /** Fresh switchable lobbies and subsequent mode changes use the same profile. */
  static isTableModePreset(next: SyncGameState): boolean {
    const profile = RuleSets.forPlayerCount(next.playerCount);
    return (
      next.ruleId === profile.id &&
      next.ruleVersion === profile.version &&
      next.startingPoints === profile.startingPoints
    );
  }

  /** Default initial seat order: no seat was reassigned. */
  static identitySeats(playerCount: PlayerCount): UdonInt[] {
    const seats: UdonInt[] = [];
    for (let i = 0; i < Number(playerCount); i++) {
      seats.push(UdonTypeConverters.toUdonInt(i));
    }
    return seats;
  }

  /** The seed is a non-negative 31-bit value and the seats a permutation. */
  static isValidAssignment(
    assignmentSeed: UdonInt,
    initialSeats: readonly UdonInt[],
    playerCount: PlayerCount,
  ): boolean {
    if (assignmentSeed < 0n || assignmentSeed > 2147483647n) return false;
    return isSeatPermutation(initialSeats, Number(playerCount));
  }

  /** A proposal id is 0 (none) or a positive 31-bit value. */
  static isValidRematchProposalId(id: UdonInt): boolean {
    return id >= 0n && id <= 2147483647n;
  }

  /** A confirmation set is a 4-bit seat mask. */
  static isValidRematchConfirmed(mask: UdonInt): boolean {
    return mask >= 0n && mask <= 15n;
  }

  static resolve(state: SyncGameState): RuleSet {
    return RuleSets.resolve(state.playerCount, state.ruleId, state.ruleVersion);
  }
}
