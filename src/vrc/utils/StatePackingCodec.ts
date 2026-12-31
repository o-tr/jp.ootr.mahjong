/**
 * StatePackingCodec
 *
 * SyncGameState と PackedSyncGameState (number[]、符号なし32ビットの半語) の相互変換を行うコーデック。
 * ビットパッキングは LSB-first で行う。
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { RuleSets } from "@/config/RuleSet";
import { GameLength } from "@/domain/value-objects/GameLength";
import { Tile } from "@/domain/value-objects/Tile";
import { RonResponseCollection } from "@/network/logic/RonResponseCollection";
import { PlayerCount } from "@/network/types/PlayerCount";
import type {
  ActionClock,
  GamePhase,
  SyncAction,
  SyncGameState,
  SyncMeld,
  SyncPending,
  SyncPlayerSlot,
  Wind,
} from "@/network/types/SyncState";
import { isSyncTimestamp, SyncRules } from "@/network/types/SyncState";
import { UdonIntArrays } from "@/utils/UdonIntArrays";
import type { SyncCpuStyle } from "../../core/network/types/SyncState";
import type { PackedSyncGameState } from "./SyncableTypes";
import { BitStreamReader, BitStreamWriter } from "./SyncableTypes";

// =============================================================================
// エラークラス
// =============================================================================

/**
 * パッキング/アンパッキングエラー
 *
 * typeudon は Error サブクラスにコンストラクタ以外を宣言させないため、
 * full sync を要する失敗は兄弟クラス FullSyncPackingError で表す。
 */
export class PackingError extends Error {
  // biome-ignore lint/complexity/noUselessConstructor: typeudon requires the explicit constructor that calls super with the message
  constructor(message: string) {
    super(message);
  }
}

/**
 * 受信した状態が読めず full sync を要するパッキングエラー
 */
export class FullSyncPackingError extends Error {
  // biome-ignore lint/complexity/noUselessConstructor: typeudon requires the explicit constructor that calls super with the message
  constructor(message: string) {
    super(message);
  }
}

// =============================================================================
// StatePackingCodec クラス
// =============================================================================

/** Bits 6–7 of the existing version byte carry the starting style. */
const CPU_STYLE_SHIFT = 6;
// Bit 5 adds a two-bit replacement style and four seat bits after the version.
const TAKEOVER_FORMAT = 32;

/**
 * 状態パッキングコーデック
 *
 * SyncGameState ⇄ PackedSyncGameState
 */
export class StatePackingCodec {
  // ===========================================================================
  // Public API
  // ===========================================================================

  /**
   * SyncGameState を PackedSyncGameState にパック
   */
  static packGameState(state: SyncGameState): PackedSyncGameState {
    const writer = new BitStreamWriter();

    // Ordinary snapshots stay byte-compatible with V13. V14 was reserved
    // for an experiment and never written by a live adapter.
    const hasRonExtension = RonResponseCollection.hasExtension(state);
    if (hasRonExtension && !RonResponseCollection.validExtension(state))
      throw new PackingError("Invalid V15 discard ron state");
    if (!SyncRules.validTakeovers(state))
      throw new PackingError("Invalid CPU takeover seats");
    // The CPU choice travels in the version byte, so the default stays
    // byte-compatible and a client that does not know it rejects the state.
    if (!SyncRules.validClock(state))
      throw new PackingError("Invalid action clock");
    const baseVersion =
      state.clock === null
        ? hasRonExtension
          ? 15
          : 13
        : hasRonExtension
          ? 17
          : 16;
    writer.writeBits(
      UdonTypeConverters.toUdonInt(
        baseVersion +
          (StatePackingCodec.cpuCode(state.cpuStyle) << CPU_STYLE_SHIFT) +
          (state.takeoverStyle === null ? 0 : TAKEOVER_FORMAT),
      ),
      8n as UdonInt,
    );

    if (state.takeoverStyle !== null) {
      writer.writeBits(
        UdonTypeConverters.toUdonInt(
          StatePackingCodec.cpuCode(state.takeoverStyle),
        ),
        2n as UdonInt,
      );
      writer.writeBits(state.takeoverMask, 4n as UdonInt);
    }

    // 2. version: 32 bits (u)
    if (
      !StatePackingCodec.isInRange(
        state.version,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(0x7fffffff),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.version,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(0x7fffffff),
          "version",
        ),
      );
    }
    writer.writeBits(state.version, 32n as UdonInt);

    // 3. lastSyncTime: 64 bits (u)
    if (!isSyncTimestamp(state.lastSyncTime)) {
      throw new PackingError(
        "lastSyncTime must be a non-negative safe integer",
      );
    }
    writer.writeBits64(state.lastSyncTime);

    // 4. lastActionSeq: 32 bits (u)
    if (
      !StatePackingCodec.isInRange(
        state.lastActionSeq,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(0x7fffffff),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.lastActionSeq,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(0x7fffffff),
          "lastActionSeq",
        ),
      );
    }
    writer.writeBits(state.lastActionSeq, 32n as UdonInt);

    // 5. phase: 2 bits
    const phaseValue = StatePackingCodec.phaseToValue(state.phase);
    writer.writeBits(phaseValue, 2n as UdonInt);

    // 6. wind: 2 bits
    const windValue = StatePackingCodec.windToValue(state.wind);
    writer.writeBits(windValue, 2n as UdonInt);

    // 7. round: 2 bits (1-4 → 0-3)
    if (
      !StatePackingCodec.isInRange(
        state.round,
        UdonTypeConverters.toUdonInt(1),
        UdonTypeConverters.toUdonInt(4),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.round,
          UdonTypeConverters.toUdonInt(1),
          UdonTypeConverters.toUdonInt(4),
          "round",
        ),
      );
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(state.round - 1n),
      2n as UdonInt,
    );

    // 8. honba: 8 bits
    if (
      !StatePackingCodec.isInRange(
        state.honba,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(255),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.honba,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(255),
          "honba",
        ),
      );
    }
    writer.writeBits(state.honba, 8n as UdonInt);

    // 9. riichiSticks: 8 bits
    if (
      !StatePackingCodec.isInRange(
        state.riichiSticks,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(255),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.riichiSticks,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(255),
          "riichiSticks",
        ),
      );
    }
    writer.writeBits(state.riichiSticks, 8n as UdonInt);

    // 10. playerCount: 1 bit (0=3, 1=4)
    writer.writeBits(
      UdonTypeConverters.toUdonInt(
        state.playerCount === PlayerCount.Four ? 1 : 0,
      ),
      1n as UdonInt,
    );

    // 10b. Stable rule identity (8 bits each) and starting points (31 bits).
    if (
      !RuleSets.isSupported(state.playerCount, state.ruleId, state.ruleVersion)
    ) {
      throw new PackingError("Unsupported rule identity");
    }
    if (!RuleSets.isValidStartingPoints(state.startingPoints)) {
      throw new PackingError("Invalid match starting points");
    }
    writer.writeBits(state.ruleId, 8n as UdonInt);
    writer.writeBits(state.ruleVersion, 8n as UdonInt);
    writer.writeBits(state.startingPoints, 31n as UdonInt);

    if (
      state.matchLength !== GameLength.Tonpuusen &&
      state.matchLength !== GameLength.Hanchan
    ) {
      throw new PackingError("Unsupported match length");
    }
    writer.writeBits(
      state.matchLength === GameLength.Hanchan
        ? (1n as UdonInt)
        : (0n as UdonInt),
      1n as UdonInt,
    );

    // 11. dealer: 2 bits
    const dealerValue = UdonTypeConverters.toUdonInt(state.dealer);
    if (
      !StatePackingCodec.isInRange(
        dealerValue,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(3),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          dealerValue,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(3),
          "dealer",
        ),
      );
    }
    writer.writeBits(dealerValue, 2n as UdonInt);

    // 12. current: 2 bits
    const currentValue = UdonTypeConverters.toUdonInt(state.current);
    if (
      !StatePackingCodec.isInRange(
        currentValue,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(3),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          currentValue,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(3),
          "current",
        ),
      );
    }
    writer.writeBits(currentValue, 2n as UdonInt);

    // 13. seed: 32 bits (u)
    writer.writeBits(
      UdonTypeConverters.toUdonInt(Number(state.seed) >>> 0),
      32n as UdonInt,
    );

    // 13b. assignmentSeed: 31 bits, initialSeats: 2 bits per seat (a
    // permutation of 0..playerCount-1, so playerCount fixes its length).
    if (
      !SyncRules.isValidAssignment(
        state.assignmentSeed,
        state.initialSeats,
        state.playerCount,
      )
    ) {
      throw new PackingError("Invalid rematch assignment");
    }
    writer.writeBits(state.assignmentSeed, 31n as UdonInt);
    for (let i = 0; i < state.initialSeats.length; i++) {
      writer.writeBits(UdonIntArrays.at(state.initialSeats, i), 2n as UdonInt);
    }

    // 13c. rematchProposalId: 31 bits (0 = no open proposal)
    if (!SyncRules.isValidRematchProposalId(state.rematchProposalId)) {
      throw new PackingError("Invalid rematch proposal id");
    }
    writer.writeBits(state.rematchProposalId, 31n as UdonInt);

    // 13d. rematchConfirmed: 4 bits (seat mask of confirmations)
    if (!SyncRules.isValidRematchConfirmed(state.rematchConfirmed)) {
      throw new PackingError("Invalid rematch confirmation mask");
    }
    writer.writeBits(state.rematchConfirmed, 4n as UdonInt);

    // 14. drawIdx: 8 bits
    if (
      !StatePackingCodec.isInRange(
        state.drawIdx,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(255),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.drawIdx,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(255),
          "drawIdx",
        ),
      );
    }
    writer.writeBits(state.drawIdx, 8n as UdonInt);

    // 15. doraCount: 4 bits
    if (
      !StatePackingCodec.isInRange(
        state.doraCount,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(15),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.doraCount,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(15),
          "doraCount",
        ),
      );
    }
    writer.writeBits(state.doraCount, 4n as UdonInt);

    // 16. wallCount: 8 bits
    if (
      !StatePackingCodec.isInRange(
        state.wallCount,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(255),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.wallCount,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(255),
          "wallCount",
        ),
      );
    }
    writer.writeBits(state.wallCount, 8n as UdonInt);

    // 16b. replacementDraw: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(state.replacementDraw ? 1 : 0),
      1n as UdonInt,
    );

    // 16c. firstTurn: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(state.firstTurn ? 1 : 0),
      1n as UdonInt,
    );

    // 17. timeout: 16 bits
    if (
      !StatePackingCodec.isInRange(
        state.timeout,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(65535),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          state.timeout,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(65535),
          "timeout",
        ),
      );
    }
    writer.writeBits(state.timeout, 16n as UdonInt);

    // 18. turnStartTime: 64 bits (u)
    writer.writeBits64(Number(state.turnStartTime));
    if (state.clock !== null) {
      writer.writeBits(
        UdonTypeConverters.toUdonInt(state.clock.callSeconds),
        16n as UdonInt,
      );
      writer.writeBits(
        UdonTypeConverters.toUdonInt(state.clock.bankSeconds),
        8n as UdonInt,
      );
      for (const ms of state.clock.reserveMs)
        writer.writeBits(UdonTypeConverters.toUdonInt(ms), 18n as UdonInt);
    }

    // 19-20. doraIndicators
    const doraLen = state.doraIndicators.length;
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(doraLen),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(5),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(doraLen),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(5),
          "doraIndicators.length",
        ),
      );
    }
    writer.writeBits(UdonTypeConverters.toUdonInt(doraLen), 3n as UdonInt);
    for (let i = 0; i < state.doraIndicators.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, state.doraIndicators[i]);
    }

    // 21-22. liveWallTiles
    const liveLen = state.liveWallTiles.length;
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(liveLen),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(136),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(liveLen),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(136),
          "liveWallTiles.length",
        ),
      );
    }
    writer.writeBits(UdonTypeConverters.toUdonInt(liveLen), 8n as UdonInt);
    for (let i = 0; i < state.liveWallTiles.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, state.liveWallTiles[i]);
    }

    // 23-24. deadWallTiles
    const deadLen = state.deadWallTiles.length;
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(deadLen),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(14),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(deadLen),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(14),
          "deadWallTiles.length",
        ),
      );
    }
    writer.writeBits(UdonTypeConverters.toUdonInt(deadLen), 4n as UdonInt);
    for (let i = 0; i < state.deadWallTiles.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, state.deadWallTiles[i]);
    }

    // 25. slots (playerCount回)
    if (state.slots.length !== Number(state.playerCount)) {
      throw new PackingError(
        `slots.length (${state.slots.length}) must equal playerCount (${state.playerCount})`,
      );
    }
    for (let i = 0; i < state.slots.length; i += 1) {
      StatePackingCodec.packSlot(writer, state.slots[i]);
    }

    // 26. lastAction
    const lastAction = state.lastAction;
    const hasLastAction = lastAction !== null;
    writer.writeBits(
      UdonTypeConverters.toUdonInt(hasLastAction ? 1 : 0),
      1n as UdonInt,
    );
    if (hasLastAction) {
      StatePackingCodec.packAction(writer, lastAction);
    }

    // 27. pending
    const pendingState = state.pending;
    const hasPending = pendingState !== null;
    writer.writeBits(
      UdonTypeConverters.toUdonInt(hasPending ? 1 : 0),
      1n as UdonInt,
    );
    if (hasPending) {
      StatePackingCodec.packPending(writer, pendingState, hasRonExtension);
    }

    return writer.getHalves();
  }

  /**
   * PackedSyncGameState を SyncGameState にアンパック
   */
  static unpackGameState(packed: PackedSyncGameState): SyncGameState {
    const reader = new BitStreamReader(packed);
    // 1. packedFormatVersion: 8 bits
    const formatByte = Number(reader.readBits(8n as UdonInt));
    const cpuStyle = StatePackingCodec.decodeCpuStyle(
      formatByte >> CPU_STYLE_SHIFT,
    );
    const split = (formatByte & TAKEOVER_FORMAT) !== 0;
    const formatVersion = formatByte & (TAKEOVER_FORMAT - 1);
    const hasClock = formatVersion === 16 || formatVersion === 17;
    const hasRonExtension = formatVersion === 15 || formatVersion === 17;
    if (formatVersion !== 13 && !hasRonExtension && !hasClock) {
      throw new FullSyncPackingError(
        "Unsupported format version: " + formatByte,
      );
    }

    let takeoverStyle: SyncCpuStyle | null = null;
    let takeoverMask = UdonTypeConverters.toUdonInt(0);
    if (split) {
      takeoverStyle = StatePackingCodec.decodeCpuStyle(
        reader.readBits(2n as UdonInt),
      );
      takeoverMask = UdonTypeConverters.toUdonInt(
        reader.readBits(4n as UdonInt),
      );
    }

    // 2. version: 32 bits
    const version = reader.readBits(32n as UdonInt);

    // 3. lastSyncTime: 64 bits
    const lastSyncTime = reader.readBits(64n as UdonInt);
    if (!isSyncTimestamp(lastSyncTime)) {
      throw new FullSyncPackingError(
        "lastSyncTime must be a non-negative safe integer",
      );
    }

    // 4. lastActionSeq: 32 bits
    const lastActionSeq = reader.readBits(32n as UdonInt);

    // 5. phase: 2 bits
    const phaseValue = UdonTypeConverters.toUdonInt(
      reader.readBits(2n as UdonInt),
    );
    const phase = StatePackingCodec.phaseValueToString(phaseValue);

    // 6. wind: 2 bits
    const windValue = UdonTypeConverters.toUdonInt(
      reader.readBits(2n as UdonInt),
    );
    const wind = StatePackingCodec.windValueToString(windValue);

    // 7. round: 2 bits (0-3 → 1-4)
    const round = reader.readBits(2n as UdonInt) + 1;

    // 8. honba: 8 bits
    const honba = reader.readBits(8n as UdonInt);

    // 9. riichiSticks: 8 bits
    const riichiSticks = reader.readBits(8n as UdonInt);

    // 10. playerCount: 1 bit (0=3, 1=4)
    const playerCountBit = reader.readBits(1n as UdonInt);
    const playerCount: PlayerCount =
      playerCountBit === 1 ? PlayerCount.Four : PlayerCount.Three;

    // 10b. Stable rule identity and starting points (wire format 13).
    const ruleId = UdonTypeConverters.toUdonInt(reader.readBits(8n as UdonInt));
    const ruleVersion = UdonTypeConverters.toUdonInt(
      reader.readBits(8n as UdonInt),
    );
    const startingPoints = UdonTypeConverters.toUdonInt(
      reader.readBits(31n as UdonInt),
    );
    if (!RuleSets.isSupported(playerCount, ruleId, ruleVersion)) {
      throw new FullSyncPackingError("Unsupported rule identity");
    }
    if (!RuleSets.isValidStartingPoints(startingPoints)) {
      throw new FullSyncPackingError("Invalid match starting points");
    }

    const matchLength =
      reader.readBits(1n as UdonInt) === 1
        ? GameLength.Hanchan
        : GameLength.Tonpuusen;

    // 11. dealer: 2 bits
    const dealer = reader.readBits(2n as UdonInt);

    // 12. current: 2 bits
    const current = reader.readBits(2n as UdonInt);

    // 13. seed: 32 bits
    const seed = reader.readBits(32n as UdonInt);

    // 13b. assignmentSeed: 31 bits, initialSeats: 2 bits per seat
    const assignmentSeed = UdonTypeConverters.toUdonInt(
      reader.readBits(31n as UdonInt),
    );
    const initialSeats: UdonInt[] = [];
    for (let i = 0; i < Number(playerCount); i++) {
      initialSeats.push(
        UdonTypeConverters.toUdonInt(reader.readBits(2n as UdonInt)),
      );
    }
    if (
      !SyncRules.isValidAssignment(assignmentSeed, initialSeats, playerCount)
    ) {
      throw new FullSyncPackingError("Invalid rematch assignment");
    }

    // 13c. rematchProposalId: 31 bits
    const rematchProposalId = UdonTypeConverters.toUdonInt(
      reader.readBits(31n as UdonInt),
    );

    // 13d. rematchConfirmed: 4 bits
    const rematchConfirmed = UdonTypeConverters.toUdonInt(
      reader.readBits(4n as UdonInt),
    );

    // 14. drawIdx: 8 bits
    const drawIdx = reader.readBits(8n as UdonInt);

    // 15. doraCount: 4 bits
    const doraCount = reader.readBits(4n as UdonInt);

    // 16. wallCount: 8 bits
    const wallCount = reader.readBits(8n as UdonInt);

    // 16b. replacementDraw: 1 bit
    const replacementDraw = reader.readBits(1n as UdonInt) === 1;

    // 16c. firstTurn: 1 bit
    const firstTurn = reader.readBits(1n as UdonInt) === 1;

    // 17. timeout: 16 bits
    const timeout = reader.readBits(16n as UdonInt);

    // 18. turnStartTime: 64 bits
    const turnStartTime = reader.readBits(64n as UdonInt);
    let clock: ActionClock | null = null;
    if (hasClock) {
      const callSeconds = reader.readBits(16n as UdonInt);
      const bankSeconds = reader.readBits(8n as UdonInt);
      const reserveMs: number[] = [];
      for (let i = 0; i < Number(playerCount); i++)
        reserveMs.push(reader.readBits(18n as UdonInt));
      clock = { callSeconds, bankSeconds, reserveMs };
    }

    // 19-20. doraIndicators
    const doraIndicatorsLen = reader.readBits(3n as UdonInt);
    if (doraIndicatorsLen > 5) {
      throw new FullSyncPackingError(
        `Invalid doraIndicatorsLen: ${doraIndicatorsLen}`,
      );
    }
    const doraIndicators: string[] = [];
    for (let i = 0; i < doraIndicatorsLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError(
          "Unexpected NONE tile in doraIndicators",
        );
      }
      doraIndicators.push(tile as string);
    }

    // 21-22. liveWallTiles
    const liveWallLen = reader.readBits(8n as UdonInt);
    const liveWallTiles: string[] = [];
    for (let i = 0; i < liveWallLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError("Unexpected NONE tile in liveWallTiles");
      }
      liveWallTiles.push(tile as string);
    }

    // 23-24. deadWallTiles
    const deadWallLen = reader.readBits(4n as UdonInt);
    if (deadWallLen > 14) {
      throw new FullSyncPackingError(`Invalid deadWallLen: ${deadWallLen}`);
    }
    const deadWallTiles: string[] = [];
    for (let i = 0; i < deadWallLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError("Unexpected NONE tile in deadWallTiles");
      }
      deadWallTiles.push(tile as string);
    }

    // 25. slots
    const slots: SyncPlayerSlot[] = [];
    for (let i = 0; i < Number(playerCount); i++) {
      slots.push(StatePackingCodec.unpackSlot(reader));
    }

    // 26. lastAction
    const hasLastAction = reader.readBits(1n as UdonInt) === 1;
    const lastAction = hasLastAction
      ? StatePackingCodec.unpackAction(reader)
      : null;

    // 27. pending
    const hasPending = reader.readBits(1n as UdonInt) === 1;
    const pending = hasPending
      ? StatePackingCodec.unpackPending(reader, hasRonExtension)
      : null;

    // Accept only zero padding, not extra words or an unversioned trailer.
    const padding = reader.getRemainingBits();
    if (padding >= 32n || (padding > 0n && reader.readBits(padding) !== 0)) {
      throw new FullSyncPackingError(
        "Unexpected trailing data in V" + formatVersion + " state",
      );
    }

    const state: SyncGameState = {
      version: UdonTypeConverters.toUdonInt(version),
      lastSyncTime,
      lastActionSeq: UdonTypeConverters.toUdonInt(lastActionSeq),
      phase,
      wind,
      round: UdonTypeConverters.toUdonInt(round),
      honba: UdonTypeConverters.toUdonInt(honba),
      riichiSticks: UdonTypeConverters.toUdonInt(riichiSticks),
      slots,
      playerCount,
      ruleId,
      ruleVersion,
      startingPoints,
      matchLength,
      cpuStyle,
      takeoverStyle,
      takeoverMask,
      dealer: UdonTypeConverters.toUdonInt(dealer),
      current: UdonTypeConverters.toUdonInt(current),
      seed: UdonTypeConverters.toUdonInt(seed),
      assignmentSeed,
      initialSeats,
      rematchProposalId,
      rematchConfirmed,
      drawIdx: UdonTypeConverters.toUdonInt(drawIdx),
      doraCount: UdonTypeConverters.toUdonInt(doraCount),
      doraIndicators,
      wallCount: UdonTypeConverters.toUdonInt(wallCount),
      replacementDraw,
      firstTurn,
      lastAction,
      pending,
      clock,
      timeout: UdonTypeConverters.toUdonInt(timeout),
      turnStartTime: UdonTypeConverters.numberToUdonLong(turnStartTime),
      liveWallTiles,
      deadWallTiles,
    };
    if (
      hasRonExtension !== RonResponseCollection.hasExtension(state) ||
      (hasRonExtension && !RonResponseCollection.validExtension(state))
    )
      throw new FullSyncPackingError(
        "Invalid discard ron state for packed format",
      );
    if (!SyncRules.validClock(state))
      throw new FullSyncPackingError("Invalid action clock");
    if (!SyncRules.validTakeovers(state))
      throw new FullSyncPackingError("Invalid CPU takeover seats");
    return state;
  }

  private static cpuCode(style: SyncCpuStyle): number {
    if (style === "tsumogiri") return 2;
    return style === "defensive" ? 1 : 0;
  }

  private static decodeCpuStyle(code: number): SyncCpuStyle {
    if (code === 0) return "standard";
    if (code === 1) return "defensive";
    if (code === 2) return "tsumogiri";
    throw new FullSyncPackingError("Unsupported CPU style");
  }

  // ===========================================================================
  // Private Helpers - Tile Conversion
  // ===========================================================================

  /**
   * SyncState形式のタイルをパック形式に変換してライターに書き込む
   */
  private static writeSyncTile(
    writer: BitStreamWriter,
    syncTile: string | null | undefined,
  ): void {
    if (syncTile === null) {
      writer.writeBits(63n as UdonInt, 6n as UdonInt);
      return;
    }
    // An array element read is `undefined` when the array has a hole; typeudon cannot prove an
    // element of an object's array field present, so the caller passes it on and it is refused here.
    if (syncTile === undefined) {
      throw new PackingError("Unknown sync tile format: undefined");
    }

    const tileId = Tile.codeForString(syncTile);
    if (tileId === null) {
      throw new PackingError(`Unknown sync tile format: ${syncTile}`);
    }
    writer.writeBits(UdonTypeConverters.toUdonInt(tileId), 6n as UdonInt);
  }

  /**
   * リーダーからタイルを読み取りSyncState形式に変換
   */
  private static readSyncTile(reader: BitStreamReader): string | null {
    const tileId = reader.readBits(6n as UdonInt);
    const noneId = Number(63n as UdonInt);
    if (tileId === noneId) {
      return null;
    }
    if (tileId >= 37 && tileId <= 62) {
      throw new FullSyncPackingError(
        `Reserved tile ID ${tileId} encountered - full sync required`,
      );
    }
    const syncTile = Tile.stringForCode(tileId);
    if (!syncTile) {
      throw new FullSyncPackingError(`Unknown tile ID: ${tileId}`);
    }
    return syncTile;
  }

  // ===========================================================================
  // Private Helpers - Slot
  // ===========================================================================

  /**
   * 非負の 10 進整数の文字列 pid を 24 bit の値として返す。
   * pid は Networking の整数 ID を文字列化した値だけが来る。空文字列、符号、
   * 空白、数字以外を含む値は PackingError にする。parseInt の寛容な解釈
   * （先頭空白・符号・途中打ち切り）は再現しない。
   * 0xFFFFFF は空席(null)の印なので、それ以上の値は丸めずに PackingError にする。
   * VRChat のプレイヤー ID はインスタンスへの参加ごとに増えるので、下位ビットだけを
   * 残すと別のプレイヤーと衝突する。
   * parseInt は長さ不明の文字列を typeudon が拒否するため、桁ごとに畳み込む。
   */
  private static pidToBits(pid: string): UdonInt {
    if (pid.length === 0) {
      throw new PackingError("pid must not be empty");
    }
    let value = 0;
    for (let i = 0; i < pid.length; i += 1) {
      const digit = pid.charCodeAt(i) - 48;
      if (digit < 0 || digit > 9) {
        throw new PackingError(
          `pid must be a non-negative decimal integer: ${pid}`,
        );
      }
      value = value * 10 + digit;
      if (value >= 0xffffff) {
        throw new PackingError(`pid does not fit in 24 bits: ${pid}`);
      }
    }
    return UdonTypeConverters.toUdonInt(value);
  }

  /**
   * スロットをパック
   */
  private static packSlot(
    writer: BitStreamWriter,
    slot: SyncPlayerSlot | undefined,
  ): void {
    if (slot === undefined) {
      throw new PackingError("Missing player slot");
    }
    const nullPid = 0xffffffn as UdonInt;

    // pid: 24 bits (0xFFFFFF = null/CPU)
    const pidValue =
      slot.pid === null ? nullPid : StatePackingCodec.pidToBits(slot.pid);
    writer.writeBits(pidValue, 24n as UdonInt);

    // master: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.master ? 1 : 0),
      1n as UdonInt,
    );

    // conn: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.conn ? 1 : 0),
      1n as UdonInt,
    );

    // score: 32 bits (signed)
    if (
      !StatePackingCodec.isInRange(
        slot.score,
        UdonTypeConverters.toUdonInt(-2147483648),
        UdonTypeConverters.toUdonInt(2147483647),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          slot.score,
          UdonTypeConverters.toUdonInt(-2147483648),
          UdonTypeConverters.toUdonInt(2147483647),
          "score",
        ),
      );
    }
    writer.writeSignedBits(slot.score, 32n as UdonInt);

    // riichi: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.riichi ? 1 : 0),
      1n as UdonInt,
    );

    // riichiTurn: 7 bits
    if (
      !StatePackingCodec.isInRange(
        slot.riichiTurn,
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(127),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          slot.riichiTurn,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(127),
          "riichiTurn",
        ),
      );
    }
    writer.writeBits(slot.riichiTurn, 7n as UdonInt);

    // furiten: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.furiten ? 1 : 0),
      1n as UdonInt,
    );

    // riichiFuriten: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.riichiFuriten ? 1 : 0),
      1n as UdonInt,
    );

    // ippatsu: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.ippatsu ? 1 : 0),
      1n as UdonInt,
    );

    // doubleRiichi: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.doubleRiichi ? 1 : 0),
      1n as UdonInt,
    );

    // Hand is sorted before packing
    const sortedHand = StatePackingCodec.sortSyncHandTiles(slot.hand);

    // handLen: 4 bits (0-13)
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(sortedHand.length),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(13),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(sortedHand.length),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(13),
          "hand.length",
        ),
      );
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(sortedHand.length),
      4n as UdonInt,
    );

    // hand: tileId * handLen
    for (let i = 0; i < sortedHand.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, sortedHand[i]);
    }

    // drawnTile: 6 bits (63 = null)
    StatePackingCodec.writeSyncTile(writer, slot.drawnTile);

    // discLen: 5 bits (0-31)
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(slot.disc.length),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(31),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(slot.disc.length),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(31),
          "disc.length",
        ),
      );
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.disc.length),
      5n as UdonInt,
    );

    // disc: tileId * discLen
    for (let i = 0; i < slot.disc.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, slot.disc[i]);
    }

    // discFlags: 2 bits * discLen (bit0=tsumo, bit1=riichi)
    if (!slot.discFlags || slot.discFlags.length !== slot.disc.length) {
      throw new PackingError(
        `discFlags length (${slot.discFlags?.length ?? 0}) must match disc length (${slot.disc.length})`,
      );
    }
    for (let i = 0; i < slot.discFlags.length; i++) {
      const flag = slot.discFlags[i];
      if (flag === undefined) {
        throw new PackingError("Missing disc flag");
      }
      if (
        !StatePackingCodec.isInRange(
          flag,
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(3),
        )
      ) {
        throw new PackingError(
          StatePackingCodec.rangeMessage(
            flag,
            UdonTypeConverters.toUdonInt(0),
            UdonTypeConverters.toUdonInt(3),
            `discFlags[${i}]`,
          ),
        );
      }
      writer.writeBits(flag, 2n as UdonInt);
    }

    // meldLen: 3 bits (0-4)
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(slot.melds.length),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(4),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(slot.melds.length),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(4),
          "melds.length",
        ),
      );
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.melds.length),
      3n as UdonInt,
    );

    // melds
    for (let i = 0; i < slot.melds.length; i += 1) {
      StatePackingCodec.packMeld(writer, slot.melds[i]);
    }

    // kitasLen: 3 bits (0-4)
    if (
      !StatePackingCodec.isInRange(
        UdonTypeConverters.toUdonInt(slot.kitas.length),
        UdonTypeConverters.toUdonInt(0),
        UdonTypeConverters.toUdonInt(4),
      )
    ) {
      throw new PackingError(
        StatePackingCodec.rangeMessage(
          UdonTypeConverters.toUdonInt(slot.kitas.length),
          UdonTypeConverters.toUdonInt(0),
          UdonTypeConverters.toUdonInt(4),
          "kitas.length",
        ),
      );
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(slot.kitas.length),
      3n as UdonInt,
    );

    // kitas: tileId * kitasLen
    for (let i = 0; i < slot.kitas.length; i += 1) {
      StatePackingCodec.writeSyncTile(writer, slot.kitas[i]);
    }
  }

  /**
   * スロットをアンパック
   */
  private static unpackSlot(reader: BitStreamReader): SyncPlayerSlot {
    const nullPid = 0xffffffn as UdonInt;

    // pid: 24 bits
    const pidValue = UdonTypeConverters.toUdonInt(
      reader.readBits(24n as UdonInt),
    );
    const pid = pidValue === nullPid ? null : pidValue.toString();

    // master: 1 bit
    const master = reader.readBits(1n as UdonInt) === 1;

    // conn: 1 bit
    const conn = reader.readBits(1n as UdonInt) === 1;

    // score: 32 bits (signed)
    const score = UdonTypeConverters.toUdonInt(
      reader.readSignedBits(32n as UdonInt),
    );

    // riichi: 1 bit
    const riichi = reader.readBits(1n as UdonInt) === 1;

    // riichiTurn: 7 bits
    const riichiTurn = UdonTypeConverters.toUdonInt(
      reader.readBits(7n as UdonInt),
    );

    // furiten: 1 bit
    const furiten = reader.readBits(1n as UdonInt) === 1;

    // riichiFuriten: 1 bit
    const riichiFuriten = reader.readBits(1n as UdonInt) === 1;

    // ippatsu: 1 bit
    const ippatsu = reader.readBits(1n as UdonInt) === 1;

    // doubleRiichi: 1 bit
    const doubleRiichi = reader.readBits(1n as UdonInt) === 1;

    // handLen: 4 bits
    const handLen = reader.readBits(4n as UdonInt);

    // hand: tileId * handLen
    const hand: string[] = [];
    for (let i = 0; i < handLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError("Unexpected NONE tile in hand");
      }
      hand.push(tile as string);
    }

    // drawnTile: 6 bits
    const drawnTile = StatePackingCodec.readSyncTile(reader);

    // discLen: 5 bits
    const discLen = reader.readBits(5n as UdonInt);

    // disc: tileId * discLen
    const disc: string[] = [];
    for (let i = 0; i < discLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError("Unexpected NONE tile in disc");
      }
      disc.push(tile as string);
    }

    // discFlags: 2 bits * discLen
    const discFlags: UdonInt[] = [];
    for (let i = 0; i < discLen; i++) {
      const flag = UdonTypeConverters.toUdonInt(reader.readBits(2n as UdonInt));
      discFlags.push(flag);
    }

    // meldLen: 3 bits
    const meldLen = reader.readBits(3n as UdonInt);

    // melds
    const melds: SyncMeld[] = [];
    for (let i = 0; i < meldLen; i++) {
      melds.push(StatePackingCodec.unpackMeld(reader));
    }

    // kitasLen: 3 bits
    const kitasLen = reader.readBits(3n as UdonInt);

    // kitas
    const kitas: string[] = [];
    for (let i = 0; i < kitasLen; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile === null) {
        throw new FullSyncPackingError("Unexpected NONE tile in kitas");
      }
      kitas.push(tile as string);
    }

    return {
      pid,
      name: "", // Name is not packed, will be filled by VRChat API
      master,
      conn,
      score: UdonTypeConverters.toUdonInt(score),
      hand,
      disc,
      discFlags,
      melds,
      kitas,
      riichi,
      riichiTurn: UdonTypeConverters.toUdonInt(riichiTurn),
      furiten,
      riichiFuriten,
      ippatsu,
      doubleRiichi,
      drawnTile,
    };
  }

  /**
   * SyncState形式の手牌をソートする
   */
  private static sortSyncHandTiles(
    tiles: readonly string[],
  ): readonly string[] {
    // Udon build: avoid heavy sorting to reduce heap usage.
    // Assume hand tiles are already in a stable order.
    return tiles;
  }

  // ===========================================================================
  // Private Helpers - Meld
  // ===========================================================================

  /**
   * メルドをパック
   */
  private static packMeld(
    writer: BitStreamWriter,
    meld: SyncMeld | undefined,
  ): void {
    if (meld === undefined) {
      throw new PackingError("Missing meld");
    }
    // meldType: 2 bits
    let meldTypeValue: UdonInt;
    switch (meld.type) {
      case "PON":
        meldTypeValue = 0n as UdonInt;
        break;
      case "CHI":
        meldTypeValue = 1n as UdonInt;
        break;
      case "KAN":
        meldTypeValue = 2n as UdonInt;
        break;
      default:
        throw new PackingError(`Unknown meld type: ${(meld as SyncMeld).type}`);
    }
    writer.writeBits(meldTypeValue, 2n as UdonInt);

    // concealed: 1 bit
    writer.writeBits(
      UdonTypeConverters.toUdonInt(meld.concealed ? 1 : 0),
      1n as UdonInt,
    );

    // source: 2 bits
    const source =
      meld.type === "KAN" && meld.concealed
        ? UdonTypeConverters.toUdonInt(0)
        : meld.source;
    // Seat zero is a real payer, not a sentinel for a missing open call.
    if (source === undefined || source < 0n || source >= 4n)
      throw new PackingError("Invalid open meld source");
    writer.writeBits(source, 2n as UdonInt);

    // kanType: 2 bits
    let kanTypeValue: UdonInt = 3n as UdonInt;
    if (meld.type === "KAN") {
      switch (meld.kanType) {
        case "ankan":
          kanTypeValue = 0n as UdonInt;
          break;
        case "minkan":
          kanTypeValue = 1n as UdonInt;
          break;
        case "kakan":
          kanTypeValue = 2n as UdonInt;
          break;
      }
    }
    writer.writeBits(kanTypeValue, 2n as UdonInt);

    // tiles: 4 * tileId (pon/chi は 4枚目を NONE)
    for (let i = 0; i < 4; i++) {
      if (i < meld.tiles.length) {
        StatePackingCodec.writeSyncTile(writer, meld.tiles[i]);
      } else {
        writer.writeBits(63n as UdonInt, 6n as UdonInt);
      }
    }
  }

  /**
   * メルドをアンパック
   */
  private static unpackMeld(reader: BitStreamReader): SyncMeld {
    // meldType: 2 bits
    const meldTypeValue = UdonTypeConverters.toUdonInt(
      reader.readBits(2n as UdonInt),
    );

    // concealed: 1 bit
    const concealed = reader.readBits(1n as UdonInt) === 1;

    // source: 2 bits
    const source = UdonTypeConverters.toUdonInt(reader.readBits(2n as UdonInt));

    // kanType: 2 bits
    const kanTypeValue = UdonTypeConverters.toUdonInt(
      reader.readBits(2n as UdonInt),
    );

    // tiles: 4 * tileId
    const tiles: string[] = [];
    for (let i = 0; i < 4; i++) {
      const tile = StatePackingCodec.readSyncTile(reader);
      if (tile !== null) {
        tiles.push(tile);
      }
    }

    // Reconstruct discriminated union based on meldType
    switch (meldTypeValue) {
      case 0n as UdonInt:
        return {
          type: "PON",
          tiles,
          concealed: false as const,
          source,
        };
      case 1n as UdonInt:
        return {
          type: "CHI",
          tiles,
          concealed: false as const,
          source,
        };
      case 2n as UdonInt: {
        const kanType = StatePackingCodec.kanTypeValueToString(kanTypeValue);
        if (concealed) {
          return {
            type: "KAN",
            tiles,
            concealed: true,
            kanType,
          };
        } else {
          return {
            type: "KAN",
            tiles,
            concealed: false,
            source,
            kanType,
          };
        }
      }
      default:
        throw new FullSyncPackingError(
          `Invalid meld type value: ${meldTypeValue}`,
        );
    }
  }

  // ===========================================================================
  // Private Helpers - Action
  // ===========================================================================

  /**
   * アクションをパック
   */
  private static packAction(writer: BitStreamWriter, action: SyncAction): void {
    const tileIdNone = 63n as UdonInt;

    // playerIndex: 2 bits
    const playerIndexValue = UdonTypeConverters.toUdonInt(action.playerIndex);
    writer.writeBits(playerIndexValue, 2n as UdonInt);

    // actionType: 4 bits
    const actionTypeValue = StatePackingCodec.actionTypeToValue(action.type);
    writer.writeBits(actionTypeValue, 4n as UdonInt);

    // seq: 32 bits
    writer.writeBits(action.seq, 32n as UdonInt);

    // tile: 6 bits (63 = null)
    StatePackingCodec.writeSyncTile(writer, action.tile ?? null);

    // fromPlayer: 3 bits (7 = absent)
    const from = action.fromPlayer;
    if (from !== undefined && (from < 0n || from > 3n))
      throw new PackingError("Invalid action source");
    writer.writeBits(from ?? (7n as UdonInt), 3n as UdonInt);

    // meldTiles: 4 * tileId
    const meldTiles = action.meldTiles ?? [];
    for (let i = 0; i < 4; i++) {
      if (i < meldTiles.length) {
        StatePackingCodec.writeSyncTile(writer, meldTiles[i]);
      } else {
        writer.writeBits(tileIdNone, 6n as UdonInt);
      }
    }
  }

  /**
   * アクションをアンパック
   */
  private static unpackAction(reader: BitStreamReader): SyncAction {
    // playerIndex: 2 bits
    const playerIndex = UdonTypeConverters.toUdonInt(
      reader.readBits(2n as UdonInt),
    );

    // actionType: 4 bits
    const actionTypeValue = UdonTypeConverters.toUdonInt(
      reader.readBits(4n as UdonInt),
    );
    const type = StatePackingCodec.actionValueToType(actionTypeValue);

    // seq: 32 bits
    const seq = UdonTypeConverters.toUdonInt(reader.readBits(32n as UdonInt));

    // tile: 6 bits
    const tile = StatePackingCodec.readSyncTile(reader);

    const from = UdonTypeConverters.toUdonInt(reader.readBits(3n as UdonInt));
    if (from > 3n && from !== 7n)
      throw new FullSyncPackingError("Invalid action source");

    // meldTiles: 4 * tileId
    const meldTiles: string[] = [];
    for (let i = 0; i < 4; i++) {
      const t = StatePackingCodec.readSyncTile(reader);
      if (t !== null) {
        meldTiles.push(t);
      }
    }

    const action: SyncAction = {
      playerIndex,
      type,
      seq,
    };
    if (from !== 7n) action.fromPlayer = from;
    if (tile !== null) {
      action.tile = tile;
    }
    if (meldTiles.length > 0) {
      action.meldTiles = meldTiles;
    }
    return action;
  }

  // ===========================================================================
  // Private Helpers - Pending
  // ===========================================================================

  /**
   * ペンディングをパック
   */
  private static packPending(
    writer: BitStreamWriter,
    pending: SyncPending,
    hasRonExtension: boolean,
  ): void {
    // pendingType: 2 bits (0=pon/kan, 1=ron, 2=chi, 3=chankan)
    let pendingType = 0;
    if (pending.type === "ron") pendingType = 1;
    else if (pending.type === "chi") pendingType = 2;
    else if (pending.type === "chankan") pendingType = 3;
    writer.writeBits(UdonTypeConverters.toUdonInt(pendingType), 2n as UdonInt);

    // tile: 6 bits
    StatePackingCodec.writeSyncTile(writer, pending.tile);

    // fromPlayer: 2 bits
    writer.writeBits(pending.fromPlayer, 2n as UdonInt);

    // waitingForMask: 4 bits
    let waitingMask = 0n;
    for (let i = 0; i < pending.waitingFor.length; i += 1) {
      const idx = pending.waitingFor[i];
      if (idx === undefined) {
        throw new PackingError("Missing waitingFor entry");
      }
      waitingMask |= 1n << BigInt(idx);
    }
    writer.writeBits(UdonTypeConverters.toUdonInt(waitingMask), 4n as UdonInt);

    // responsesMask: 4 bits
    let responsesMask = 0n;
    for (let i = 0; i < pending.responses.length; i += 1) {
      const idx = pending.responses[i];
      if (idx === undefined) {
        throw new PackingError("Missing responses entry");
      }
      responsesMask |= 1n << BigInt(idx);
    }
    writer.writeBits(
      UdonTypeConverters.toUdonInt(responsesMask),
      4n as UdonInt,
    );
    if (hasRonExtension) {
      const accepted = pending.acceptedRonSeats;
      if (accepted === undefined)
        throw new PackingError("Missing V15 accepted ron seats");
      let ronMask = 0n;
      for (let i = 0; i < accepted.length; i += 1) {
        const seat = accepted[i];
        if (seat === undefined) {
          throw new PackingError("Missing V15 accepted ron entry");
        }
        ronMask |= 1n << BigInt(seat);
      }
      writer.writeBits(UdonTypeConverters.toUdonInt(ronMask), 4n as UdonInt);
    }
  }

  /**
   * ペンディングをアンパック
   */
  private static unpackPending(
    reader: BitStreamReader,
    hasRonExtension: boolean,
  ): SyncPending {
    // pendingType: 2 bits
    const pendingTypeValue = reader.readBits(2n as UdonInt);
    let type: "call" | "ron" | "chi" | "chankan" = "call";
    if (pendingTypeValue === 1) type = "ron";
    else if (pendingTypeValue === 2) type = "chi";
    else if (pendingTypeValue === 3) type = "chankan";

    // tile: 6 bits
    const tile = StatePackingCodec.readSyncTile(reader);
    if (tile === null) {
      throw new FullSyncPackingError("Unexpected NONE tile in pending");
    }
    const pendingTile = tile as string;

    // fromPlayer: 2 bits
    const fromPlayer = reader.readBits(2n as UdonInt);

    // waitingForMask: 4 bits
    const waitingMask = reader.readBits(4n as UdonInt);
    const waitingFor: UdonInt[] = [];
    for (let i = 0; i < 4; i++) {
      if (waitingMask & (1 << i)) {
        waitingFor.push(UdonTypeConverters.toUdonInt(i));
      }
    }

    // responsesMask: 4 bits
    const responsesMask = reader.readBits(4n as UdonInt);
    const responses: UdonInt[] = [];
    for (let i = 0; i < 4; i++) {
      if (responsesMask & (1 << i)) {
        responses.push(UdonTypeConverters.toUdonInt(i));
      }
    }

    const pending: SyncPending = {
      type,
      tile: pendingTile,
      fromPlayer: UdonTypeConverters.toUdonInt(fromPlayer),
      waitingFor,
      responses,
    };
    if (hasRonExtension) {
      const mask = reader.readBits(4n as UdonInt);
      const accepted: UdonInt[] = [];
      for (let i = 0; i < 4; i++) {
        if (mask & (1 << i)) accepted.push(UdonTypeConverters.toUdonInt(i));
      }
      pending.acceptedRonSeats = accepted;
    }
    return pending;
  }

  // ===========================================================================
  // Private Helpers - Enum Conversion
  // ===========================================================================

  private static phaseToValue(phase: GamePhase): UdonInt {
    switch (phase) {
      case "lobby":
        return 0n as UdonInt;
      case "waiting":
        return 1n as UdonInt;
      case "playing":
        return 2n as UdonInt;
      case "ended":
        return 3n as UdonInt;
      default:
        throw new PackingError(`Unknown phase: ${phase}`);
    }
  }

  private static windToValue(wind: Wind): UdonInt {
    switch (wind) {
      case "E":
        return 0n as UdonInt;
      case "S":
        return 1n as UdonInt;
      case "W":
        return 2n as UdonInt;
      case "N":
        return 3n as UdonInt;
      default:
        throw new PackingError(`Unknown wind: ${wind}`);
    }
  }

  private static phaseValueToString(value: UdonInt): GamePhase {
    switch (value) {
      case 0n as UdonInt:
        return "lobby";
      case 1n as UdonInt:
        return "waiting";
      case 2n as UdonInt:
        return "playing";
      case 3n as UdonInt:
        return "ended";
      default:
        throw new FullSyncPackingError(`Invalid phase value: ${value}`);
    }
  }

  private static windValueToString(value: UdonInt): Wind {
    switch (value) {
      case 0n as UdonInt:
        return "E";
      case 1n as UdonInt:
        return "S";
      case 2n as UdonInt:
        return "W";
      case 3n as UdonInt:
        return "N";
      default:
        throw new FullSyncPackingError(`Invalid wind value: ${value}`);
    }
  }

  private static kanTypeValueToString(
    value: UdonInt,
  ): "ankan" | "minkan" | "kakan" {
    switch (value) {
      case 0n as UdonInt:
        return "ankan";
      case 1n as UdonInt:
        return "minkan";
      case 2n as UdonInt:
        return "kakan";
      default:
        throw new FullSyncPackingError(`Invalid kanType value: ${value}`);
    }
  }

  private static actionTypeToValue(type: SyncAction["type"]): UdonInt {
    switch (type) {
      case "discard":
        return 0n as UdonInt;
      case "pon":
        return 1n as UdonInt;
      case "chi":
        return 2n as UdonInt;
      case "kan":
        return 3n as UdonInt;
      case "riichi":
        return 4n as UdonInt;
      case "tsumo":
        return 5n as UdonInt;
      case "ron":
        return 6n as UdonInt;
      case "kita":
        return 7n as UdonInt;
      case "chankan":
        return 8n as UdonInt;
      case "kyuushu":
        return 9n as UdonInt;
      case "four-winds":
        return 10n as UdonInt;
      case "four-riichi":
        return 11n as UdonInt;
      case "four-kan":
        return 12n as UdonInt;
      case "triple-ron":
        return 13n as UdonInt;
      case "draw":
        // draw は actionTypeEnum に含まれていないため、discard として扱う
        // または例外をスローするか検討が必要
        throw new PackingError(
          "draw action type is not supported in packed format",
        );
      default:
        throw new PackingError(`Unknown action type: ${type}`);
    }
  }

  private static actionValueToType(value: UdonInt): SyncAction["type"] {
    switch (value) {
      case 0n as UdonInt:
        return "discard";
      case 1n as UdonInt:
        return "pon";
      case 2n as UdonInt:
        return "chi";
      case 3n as UdonInt:
        return "kan";
      case 4n as UdonInt:
        return "riichi";
      case 5n as UdonInt:
        return "tsumo";
      case 6n as UdonInt:
        return "ron";
      case 7n as UdonInt:
        return "kita";
      case 8n as UdonInt:
        return "chankan";
      case 9n as UdonInt:
        return "kyuushu";
      case 10n as UdonInt:
        return "four-winds";
      case 11n as UdonInt:
        return "four-riichi";
      case 12n as UdonInt:
        return "four-kan";
      case 13n as UdonInt:
        return "triple-ron";
      default:
        throw new FullSyncPackingError(`Invalid action type value: ${value}`);
    }
  }

  // ===========================================================================
  // Private Helpers - Validation
  // ===========================================================================

  private static isInRange(
    value: UdonInt,
    min: UdonInt,
    max: UdonInt,
  ): boolean {
    return value >= min && value <= max;
  }

  // Only the message is built here: the C# generator turns a throw into `out error`
  // of the enclosing method, which a void helper's caller drops, and it keeps the
  // `PackingError:` prefix only for a direct `new PackingError(...)` throw.
  private static rangeMessage(
    value: UdonInt,
    min: UdonInt,
    max: UdonInt,
    fieldName: string,
  ): string {
    return `${fieldName} value ${value} out of range [${min}, ${max}]`;
  }
}
