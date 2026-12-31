/**
 * 状態シリアライザ
 *
 * ドメインオブジェクト（Round、Tile、Meld等）と同期状態（SyncGameState）の
 * 相互変換を行うユーティリティ。
 *
 * 牌のシリアライズ形式:
 * - 数牌: "<rank><suit>" (例: "1m"=一萬, "5p"=五筒, "9s"=九索)
 * - 赤ドラ: "0m" / "0p" / "0s"
 * - 字牌: "1z".."7z" (例: "1z"=東, "5z"=白)
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { RuleSets } from "../../config/RuleSet";
import { GameLength } from "../../domain/value-objects/GameLength";
import type {
  Meld as DomainMeld,
  MeldType,
} from "../../domain/value-objects/Meld";
import { Tile } from "../../domain/value-objects/Tile";
import type { PlayerCount } from "../types/PlayerCount";
import { PlayerIndex } from "../types/PlayerIndex";
import {
  type SyncAction,
  type SyncGameState,
  type SyncMeld,
  type SyncPending,
  type SyncPlayerSlot,
  SyncRules,
} from "../types/SyncState";

/**
 * SyncMeld をドメインの Meld 情報に変換するためのインターフェース
 */
export type DeserializedMeld = {
  type: MeldType;
  tiles: Tile[];
  isOpen: boolean;
  kanType?: "ankan" | "minkan" | "kakan";
  source?: UdonInt; // Changed to UdonInt
};

export class StateSerializer {
  static handsPublic(state: SyncGameState): boolean {
    return state.phase === "ended";
  }

  // ------ Tile Serialization ------

  /**
   * Tile を同期用文字列形式にシリアライズ
   *
   * @param tile Tile オブジェクト
   * @returns シリアライズされた文字列 (例: "1m", "0p", "1z")
   */
  static serializeTile(tile: Tile): string {
    return tile.toString();
  }

  /**
   * 同期用文字列形式を Tile にデシリアライズ
   *
   * @param str シリアライズされた文字列 (例: "1m", "0p", "1z")
   * @returns Tile オブジェクト
   * @throws Error パースに失敗した場合、または牌がない（配列の穴）場合
   */
  static deserializeTile(str: string | undefined): Tile {
    // 同期状態の配列は behaviour 間を穴ごと運ばれるので、string[] の要素でも
    // 穴（undefined）でありうる。型 string のままだと typeudon が要素の読み出しを断る。
    if (str === undefined) {
      throw new Error("Tile string is missing");
    }
    return Tile.parse(str);
  }

  /**
   * 牌の配列をシリアライズ
   */
  static serializeTiles(tiles: readonly Tile[]): string[] {
    const result: string[] = [];
    for (const tile of tiles) {
      result.push(StateSerializer.serializeTile(tile));
    }
    return result;
  }

  /**
   * シリアライズされた牌の配列をデシリアライズ
   */
  static deserializeTiles(strs: readonly string[]): Tile[] {
    const result: Tile[] = [];
    for (const str of strs) {
      result.push(StateSerializer.deserializeTile(str));
    }
    return result;
  }

  // ------ Meld Serialization ------

  /**
   * ドメインの Meld を SyncMeld にシリアライズ
   *
   * @param meld ドメインの Meld オブジェクト
   * @param source 鳴き元のプレイヤーインデックス（不明な場合は 0）
   * @returns SyncMeld
   */
  static serializeMeld(
    meld: DomainMeld,
    source: UdonInt = UdonTypeConverters.toUdonInt(0),
  ): SyncMeld {
    const tiles = StateSerializer.serializeTiles(meld.tiles);

    switch (meld.type) {
      case "pon":
        return {
          type: "PON",
          tiles,
          concealed: false,
          source,
        };
      case "chi":
        return {
          type: "CHI",
          tiles,
          concealed: false,
          source,
        };
      case "kan":
        if (!meld.kanType) {
          throw new Error("Kan meld must have kanType");
        }
        return {
          type: "KAN",
          tiles,
          concealed: !meld.isOpen,
          source: meld.isOpen ? source : undefined,
          kanType: meld.kanType,
        };
      case "pair":
        // ペアは通常副露としてシリアライズしない
        throw new Error("Pair melds should not be serialized as SyncMeld");
      default:
        throw new Error(`Unknown meld type: ${meld.type}`);
    }
  }

  /**
   * SyncMeld をデシリアライズ
   */
  static deserializeMeld(syncMeld: SyncMeld): DeserializedMeld {
    const tiles = StateSerializer.deserializeTiles(syncMeld.tiles);

    switch (syncMeld.type) {
      case "PON":
        return {
          type: "pon",
          tiles,
          isOpen: true,
          source: syncMeld.source,
        };
      case "CHI":
        return {
          type: "chi",
          tiles,
          isOpen: true,
          source: syncMeld.source,
        };
      case "KAN":
        return {
          type: "kan",
          tiles,
          isOpen: !syncMeld.concealed,
          kanType: syncMeld.kanType,
          source: syncMeld.source,
        };
      default:
        throw new Error(
          `Unknown sync meld type: ${(syncMeld as SyncMeld).type}`,
        );
    }
  }

  // ------ Utility Functions ------

  /**
   * 初期 SyncGameState を作成
   */
  static createInitialSyncGameState(
    playerCount: PlayerCount,
    playerNames: string[],
    seed: UdonInt,
    timeout: UdonInt = UdonTypeConverters.toUdonInt(0),
    initialScore?: UdonInt,
    matchLength: GameLength = GameLength.Hanchan,
    ruleId?: UdonInt,
    ruleVersion?: UdonInt,
  ): SyncGameState {
    if (
      matchLength !== GameLength.Tonpuusen &&
      matchLength !== GameLength.Hanchan
    )
      throw new Error("Unsupported match length");
    const now = Date.now();
    const rules = RuleSets.forContext(playerCount, ruleId, ruleVersion);
    const startingPoints = initialScore ?? rules.startingPoints;
    if (!RuleSets.isValidStartingPoints(startingPoints)) {
      throw new Error("Invalid match starting points");
    }

    const slots: SyncPlayerSlot[] = [];
    for (let i = 0; i < Number(playerCount); i++) {
      slots.push({
        pid: null, // 初期状態ではすべてCPU
        name: playerNames[i] || `CPU-${i + 1}`,
        master: i === 0,
        conn: true,
        score: startingPoints,
        hand: [],
        disc: [],
        discFlags: [],
        melds: [],
        kitas: [],
        riichi: false,
        riichiTurn: UdonTypeConverters.toUdonInt(0),
        furiten: false,
        riichiFuriten: false,
        ippatsu: false,
        doubleRiichi: false,
        drawnTile: null,
      });
    }

    return {
      version: UdonTypeConverters.toUdonInt(0),
      lastSyncTime: now,
      lastActionSeq: UdonTypeConverters.toUdonInt(0),
      phase: "lobby",
      wind: "E",
      round: UdonTypeConverters.toUdonInt(1),
      honba: UdonTypeConverters.toUdonInt(0),
      riichiSticks: UdonTypeConverters.toUdonInt(0),
      slots,
      playerCount,
      ruleId: rules.id,
      ruleVersion: rules.version,
      startingPoints,
      matchLength,
      cpuStyle: "standard",
      takeoverStyle: null,
      takeoverMask: UdonTypeConverters.toUdonInt(0),
      dealer: PlayerIndex.East,
      current: PlayerIndex.East,
      seed: UdonTypeConverters.toUdonInt(seed),
      assignmentSeed: UdonTypeConverters.toUdonInt(0),
      initialSeats: SyncRules.identitySeats(playerCount),
      rematchProposalId: UdonTypeConverters.toUdonInt(0),
      rematchConfirmed: UdonTypeConverters.toUdonInt(0),
      drawIdx: UdonTypeConverters.toUdonInt(0),
      doraCount: UdonTypeConverters.toUdonInt(1),
      doraIndicators: [], // Populated when game starts and wall is generated
      wallCount: UdonTypeConverters.toUdonInt(0), // Populated when game starts and wall is generated
      replacementDraw: false,
      firstTurn: true,
      liveWallTiles: [], // Populated when game starts and wall is generated
      deadWallTiles: [], // Populated when game starts and wall is generated
      lastAction: null,
      pending: null,
      clock: null,
      timeout: UdonTypeConverters.toUdonInt(timeout),
      turnStartTime: UdonTypeConverters.numberToUdonLong(now),
    };
  }

  /** SyncGameState のディープコピーを作成 */
  static cloneSyncGameState(state: SyncGameState): SyncGameState {
    const slots: SyncPlayerSlot[] = [];
    for (const slot of state.slots) {
      const melds: SyncMeld[] = [];
      for (const meld of slot.melds) {
        melds.push({
          type: meld.type,
          tiles: [...meld.tiles],
          concealed: meld.concealed,
          source: meld.source,
          kanType: meld.kanType,
        });
      }
      slots.push({
        ...slot,
        hand: [...slot.hand],
        disc: [...slot.disc],
        discFlags: [...slot.discFlags],
        melds,
        kitas: [...slot.kitas],
      });
    }
    const action = state.lastAction;
    const clone = StateSerializer.fork(
      state,
      action === null
        ? null
        : {
            ...action,
            meldTiles:
              action.meldTiles === undefined
                ? undefined
                : [...action.meldTiles],
          },
      state.matchLength,
    );
    clone.slots = slots;
    clone.doraIndicators = [...state.doraIndicators];
    clone.liveWallTiles = [...state.liveWallTiles];
    clone.deadWallTiles = [...state.deadWallTiles];
    if (clone.clock !== null) {
      clone.clock.reserveMs = [...clone.clock.reserveMs];
    }
    return clone;
  }

  /**
   * A deep copy to pass to another behaviour, which then keeps it as its own.
   *
   * Use it only as the argument of such a call. The compiler accepts the call when it can see
   * that nobody else holds any part of the record. It cannot see that for `cloneSyncGameState`,
   * whose results also stay inside the managers, so this copy is written out in one literal.
   */
  static handOverSyncGameState(state: SyncGameState): SyncGameState {
    const slots: SyncPlayerSlot[] = [];
    for (const slot of state.slots) {
      const melds: SyncMeld[] = [];
      for (const meld of slot.melds) {
        melds.push({
          type: meld.type,
          tiles: [...meld.tiles],
          concealed: meld.concealed,
          source: meld.source,
          kanType: meld.kanType,
        });
      }
      slots.push({
        pid: slot.pid,
        name: slot.name,
        master: slot.master,
        conn: slot.conn,
        score: slot.score,
        hand: [...slot.hand],
        disc: [...slot.disc],
        discFlags: [...slot.discFlags],
        melds,
        kitas: [...slot.kitas],
        riichi: slot.riichi,
        riichiTurn: slot.riichiTurn,
        furiten: slot.furiten,
        riichiFuriten: slot.riichiFuriten,
        ippatsu: slot.ippatsu,
        doubleRiichi: slot.doubleRiichi,
        drawnTile: slot.drawnTile,
      });
    }
    const action = state.lastAction;
    const pending = state.pending;
    const clock = state.clock;
    return {
      version: state.version,
      lastSyncTime: state.lastSyncTime,
      lastActionSeq: state.lastActionSeq,
      phase: state.phase,
      wind: state.wind,
      round: state.round,
      honba: state.honba,
      riichiSticks: state.riichiSticks,
      slots,
      playerCount: state.playerCount,
      ruleId: state.ruleId,
      ruleVersion: state.ruleVersion,
      startingPoints: state.startingPoints,
      matchLength: state.matchLength,
      cpuStyle: state.cpuStyle,
      takeoverStyle: state.takeoverStyle,
      takeoverMask: state.takeoverMask,
      dealer: state.dealer,
      current: state.current,
      seed: state.seed,
      assignmentSeed: state.assignmentSeed,
      initialSeats: [...state.initialSeats],
      rematchProposalId: state.rematchProposalId,
      rematchConfirmed: state.rematchConfirmed,
      drawIdx: state.drawIdx,
      doraCount: state.doraCount,
      doraIndicators: [...state.doraIndicators],
      wallCount: state.wallCount,
      replacementDraw: state.replacementDraw,
      firstTurn: state.firstTurn,
      lastAction:
        action === null
          ? null
          : {
              playerIndex: action.playerIndex,
              type: action.type,
              tile: action.tile,
              meldTiles:
                action.meldTiles === undefined
                  ? undefined
                  : [...action.meldTiles],
              fromPlayer: action.fromPlayer,
              seq: action.seq,
            },
      pending:
        pending === null
          ? null
          : pending.acceptedRonSeats === undefined
            ? {
                type: pending.type,
                tile: pending.tile,
                fromPlayer: pending.fromPlayer,
                waitingFor: [...pending.waitingFor],
                responses: [...pending.responses],
              }
            : {
                type: pending.type,
                tile: pending.tile,
                fromPlayer: pending.fromPlayer,
                waitingFor: [...pending.waitingFor],
                responses: [...pending.responses],
                acceptedRonSeats: [...pending.acceptedRonSeats],
              },
      clock:
        clock === null
          ? null
          : {
              callSeconds: clock.callSeconds,
              bankSeconds: clock.bankSeconds,
              reserveMs: [...clock.reserveMs],
            },
      timeout: state.timeout,
      turnStartTime: state.turnStartTime,
      liveWallTiles: [...state.liveWallTiles],
      deadWallTiles: [...state.deadWallTiles],
    };
  }

  /** Fork a private transition; the validated turn replaces lastAction. */
  static forkForTurnAction(state: SyncGameState): SyncGameState {
    return StateSerializer.fork(state, null, state.matchLength);
  }

  /** A draft owns its scalar records and pending lists. Tile arrays and meld
   * records are readonly and are replaced, never edited, during transitions.
   * Deep-copy instead when crossing an external ownership boundary. */
  static forkTransition(state: SyncGameState): SyncGameState {
    return StateSerializer.fork(state, state.lastAction, state.matchLength);
  }

  /**
   * Fork a validated lobby configuration change without exposing mutable rules.
   * The authority decides whether this draft can be published.
   */
  static forkLobbyMatchLength(
    state: SyncGameState,
    matchLength: GameLength,
  ): SyncGameState {
    return StateSerializer.fork(state, state.lastAction, matchLength);
  }

  /** Copy every mutable record and share the readonly branches. */
  private static fork(
    state: SyncGameState,
    lastAction: SyncAction | null,
    matchLength: GameLength,
  ): SyncGameState {
    const slots: SyncPlayerSlot[] = [];
    for (const slot of state.slots) slots.push({ ...slot });
    return {
      ...state,
      slots,
      matchLength,
      initialSeats: [...state.initialSeats],
      lastAction:
        lastAction === null
          ? null
          : {
              playerIndex: lastAction.playerIndex,
              type: lastAction.type,
              tile: lastAction.tile,
              meldTiles: lastAction.meldTiles,
              fromPlayer: lastAction.fromPlayer,
              seq: lastAction.seq,
            },
      pending: StateSerializer.forkPending(state.pending),
      clock: state.clock === null ? null : { ...state.clock },
    };
  }

  private static forkPending(pending: SyncPending | null): SyncPending | null {
    if (pending === null) return null;
    const fork: SyncPending = {
      ...pending,
      waitingFor: [...pending.waitingFor],
      responses: [...pending.responses],
    };
    if (pending.acceptedRonSeats !== undefined)
      fork.acceptedRonSeats = [...pending.acceptedRonSeats];
    return fork;
  }

  static findSeatIndex(state: SyncGameState, playerId: string): UdonInt | null {
    let i = 0;
    for (const slot of state.slots) {
      if (slot.pid === playerId) return UdonTypeConverters.toUdonInt(i);
      i += 1;
    }
    return null;
  }

  static isTurnFor(state: SyncGameState, playerId: string): boolean {
    if (state.phase !== "playing" || state.pending !== null) return false;
    return StateSerializer.findSeatIndex(state, playerId) === state.current;
  }

  /** Only slot-name metadata can change without a version increment. The
   * receiver owns its state; no tile or action data is taken from the source. */
  static withSeatNames(
    state: SyncGameState,
    source: SyncGameState,
  ): SyncGameState {
    if (
      state.version !== source.version ||
      state.slots.length !== source.slots.length
    )
      return state;
    let changed = false;
    for (let i = 0; i < state.slots.length; i++) {
      const oldSlot = state.slots[i];
      const newSlot = source.slots[i];
      if (
        oldSlot === undefined ||
        newSlot === undefined ||
        oldSlot.pid !== newSlot.pid
      )
        return state;
      if (oldSlot.name !== newSlot.name) changed = true;
    }
    if (!changed) return state;
    const next = StateSerializer.forkTransition(state);
    for (let i = 0; i < next.slots.length; i++) {
      const slot = next.slots[i];
      const sourceSlot = source.slots[i];
      if (slot === undefined || sourceSlot === undefined)
        throw new Error("Missing seat");
      slot.name = sourceSlot.name;
    }
    return next;
  }
}

export interface StateSerializerPort {
  cloneSyncGameState(state: SyncGameState): SyncGameState;
  forkForTurnAction(state: SyncGameState): SyncGameState;
  forkTransition(state: SyncGameState): SyncGameState;
  serializeTile(tile: Tile): string;
  serializeTileString(tileStr: string): string;
  serializeTiles(tiles: readonly Tile[]): string[];
  deserializeTile(str: string | undefined): Tile;
  deserializeTileToString(str: string): string;
  deserializeMeld(syncMeld: SyncMeld): DeserializedMeld;
  presentHand(slot: SyncPlayerSlot, visible: boolean): UdonInt[];
}

export class StateSerializerService implements StateSerializerPort {
  cloneSyncGameState(state: SyncGameState): SyncGameState {
    return StateSerializer.cloneSyncGameState(state);
  }

  forkForTurnAction(state: SyncGameState): SyncGameState {
    return StateSerializer.forkForTurnAction(state);
  }

  forkTransition(state: SyncGameState): SyncGameState {
    return StateSerializer.forkTransition(state);
  }

  serializeTile(tile: Tile): string {
    return StateSerializer.serializeTile(tile);
  }

  serializeTileString(tileStr: string): string {
    const tile = Tile.parse(tileStr);
    return StateSerializer.serializeTile(tile);
  }

  serializeTiles(tiles: readonly Tile[]): string[] {
    return StateSerializer.serializeTiles(tiles);
  }

  deserializeTile(str: string | undefined): Tile {
    return StateSerializer.deserializeTile(str);
  }

  deserializeTileToString(str: string): string {
    return StateSerializer.deserializeTile(str).toString();
  }

  deserializeMeld(syncMeld: SyncMeld): DeserializedMeld {
    return StateSerializer.deserializeMeld(syncMeld);
  }

  /**
   * Append the drawn tile last. Hidden hands retain only their count.
   */
  presentHand(slot: SyncPlayerSlot, visible: boolean): UdonInt[] {
    const tiles = slot.drawnTile ? [...slot.hand, slot.drawnTile] : slot.hand;
    const hand: UdonInt[] = [];
    for (const tile of tiles) {
      hand.push(
        visible
          ? this.deserializeTile(tile).code
          : UdonTypeConverters.toUdonInt(0),
      );
    }
    return hand;
  }
}
