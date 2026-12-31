/**
 * NetworkEventCodec
 *
 * NetworkEvent と bigint[] の相互変換を行うコーデック。
 * JSON ではなく固定幅のビットフィールドにするのは、typeudon が
 * `Record<string, unknown>` や JSON.parse の結果（形が未知の値）を保持できないため。
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { DiscardSource } from "@/application/dtos/DiscardSource";
import type { TurnActionDTO } from "@/application/dtos/TurnActionDTO";
import type { NetworkEvent } from "@/network/types/NetworkEvent";
import { PackingError } from "./StatePackingCodec";
import { BitStreamReader, BitStreamWriter } from "./SyncableTypes";

export class NetworkEventCodec {
  private static eventTypes(): string[] {
    return [
      "playerAction",
      "joinRequest",
      "leaveGame",
      "startGame",
      "endGame",
      "callResponse",
      "setTableMode",
    ];
  }

  /** Largest seed / proposal id: a 31-bit non-negative value. */
  private static maxRematchValue(): UdonInt {
    return UdonTypeConverters.toUdonInt(2147483647);
  }

  /**
   * The eighth 3-bit type code introduces the rematch family without widening the type field
   * (which would move every existing wire layout): one more bit selects propose (0) or confirm (1).
   */
  private static rematchTypeCode(): UdonInt {
    return UdonTypeConverters.toUdonInt(7);
  }

  private static inRematchRange(value: UdonInt | undefined): boolean {
    return (
      value !== undefined &&
      value >= 0n &&
      value <= NetworkEventCodec.maxRematchValue()
    );
  }

  private static actionTypes(): string[] {
    return [
      "draw",
      "discard",
      "pon",
      "chi",
      "kan",
      "riichi",
      "tsumo",
      "ron",
      "abort",
      "kita",
    ];
  }

  private static tileNone(): UdonInt {
    return UdonTypeConverters.toUdonInt(63);
  }

  private static indexNone(): UdonInt {
    return UdonTypeConverters.toUdonInt(7);
  }

  private static maxMeldTiles(): UdonInt {
    return UdonTypeConverters.toUdonInt(4);
  }

  /**
   * NetworkEvent を bigint[] にパックする。範囲外の値は PackingError。
   */
  static pack(event: NetworkEvent): bigint[] {
    const writer = new BitStreamWriter();

    if (event.type === "rematchPropose" || event.type === "rematchConfirm") {
      NetworkEventCodec.write(
        writer,
        NetworkEventCodec.rematchTypeCode(),
        3n as UdonInt,
      );
      if (event.type === "rematchConfirm") {
        const proposalId = event.proposalId;
        if (
          !NetworkEventCodec.inRematchRange(proposalId) ||
          proposalId === undefined ||
          proposalId === 0n
        )
          throw new PackingError("Invalid rematch proposal id");
        NetworkEventCodec.write(writer, 1n as UdonInt, 1n as UdonInt);
        NetworkEventCodec.write(writer, proposalId, 31n as UdonInt);
        return writer.getResult();
      }
      const assignmentSeed = event.assignmentSeed;
      const wallSeed = event.wallSeed;
      if (
        event.shuffleSeats === undefined ||
        assignmentSeed === undefined ||
        wallSeed === undefined ||
        !NetworkEventCodec.inRematchRange(assignmentSeed) ||
        !NetworkEventCodec.inRematchRange(wallSeed)
      )
        throw new PackingError("Invalid rematch proposal");
      NetworkEventCodec.write(writer, 0n as UdonInt, 1n as UdonInt);
      NetworkEventCodec.write(
        writer,
        UdonTypeConverters.toUdonInt(event.shuffleSeats ? 1 : 0),
        1n as UdonInt,
      );
      NetworkEventCodec.write(writer, assignmentSeed, 31n as UdonInt);
      NetworkEventCodec.write(writer, wallSeed, 31n as UdonInt);
      return writer.getResult();
    }

    // type: 3 bits
    const typeValue = NetworkEventCodec.eventTypes().indexOf(event.type);
    if (typeValue < 0) {
      throw new PackingError(`Unknown network event type: ${event.type}`);
    }
    NetworkEventCodec.write(
      writer,
      UdonTypeConverters.toUdonInt(typeValue),
      3n as UdonInt,
    );

    if (event.type === "setTableMode") {
      const playerCount = event.playerCount;
      if (playerCount === undefined)
        throw new PackingError("Missing table mode");
      if (playerCount !== 3n && playerCount !== 4n) {
        throw new PackingError("Invalid table mode");
      }
      NetworkEventCodec.write(writer, playerCount, 7n as UdonInt);
      return writer.getResult();
    }

    // action: 1 bit presence, then the action
    const action = event.action;
    if (action === undefined) {
      NetworkEventCodec.write(writer, 0n as UdonInt, 1n as UdonInt);
    } else {
      NetworkEventCodec.write(writer, 1n as UdonInt, 1n as UdonInt);
      if (action.discardDrawn !== undefined && event.type !== "playerAction")
        throw new PackingError(
          "Explicit discard source requires a player action",
        );
      NetworkEventCodec.packAction(writer, action);
    }

    // seq: 1 bit presence, 31 bits
    const seq = event.seq;
    if (seq === undefined) {
      NetworkEventCodec.write(writer, 0n as UdonInt, 1n as UdonInt);
    } else {
      const seqValue = Number(seq);
      if (seqValue < 0 || seqValue > 0x7fffffff) {
        throw new PackingError(`seq out of range: ${seqValue}`);
      }
      NetworkEventCodec.write(writer, 1n as UdonInt, 1n as UdonInt);
      NetworkEventCodec.write(
        writer,
        UdonTypeConverters.toUdonInt(seqValue),
        31n as UdonInt,
      );
    }

    // asPlayer: 2 bits (0 false, 1 true, 2 absent)
    const asPlayer = event.asPlayer;
    if (asPlayer === undefined) {
      NetworkEventCodec.write(writer, 2n as UdonInt, 2n as UdonInt);
    } else {
      NetworkEventCodec.write(
        writer,
        UdonTypeConverters.toUdonInt(asPlayer ? 1 : 0),
        2n as UdonInt,
      );
    }

    // slotIndex: 3 bits (7 absent)
    NetworkEventCodec.writeIndex(writer, event.slotIndex, "slotIndex");

    return writer.getResult();
  }

  /**
   * A seat mailbox carries exactly two 64-bit words. The largest event (a call with four meld
   * tiles, a 31-bit seq and a seat) needs 82 bits, so one word is not enough.
   */
  static packPair(event: NetworkEvent): bigint[] {
    const words = NetworkEventCodec.pack(event);
    if (words.length > 2) {
      throw new PackingError(`event needs ${words.length} words, at most 2`);
    }
    while (words.length < 2) words.push(0n);
    return words;
  }

  /**
   * bigint[] を NetworkEvent にアンパックする。不正なデータは null。
   */
  static unpack(packed: bigint[]): NetworkEvent | null {
    const reader = BitStreamReader.fromWords(packed);
    if (reader.getRemainingBits() < NetworkEventCodec.minimumBits()) {
      return null;
    }

    const typeValue = NetworkEventCodec.read(reader, 3n as UdonInt);
    if (typeValue === NetworkEventCodec.rematchTypeCode()) {
      return NetworkEventCodec.unpackRematch(reader);
    }
    if (Number(typeValue) >= NetworkEventCodec.eventTypes().length) {
      return null;
    }
    const type = NetworkEventCodec.eventTypes()[Number(typeValue)];
    if (type === "setTableMode") {
      const playerCount = NetworkEventCodec.read(reader, 7n as UdonInt);
      if (playerCount !== 3n && playerCount !== 4n) return null;
      return { type, playerCount };
    }
    if (
      type !== "playerAction" &&
      type !== "joinRequest" &&
      type !== "leaveGame" &&
      type !== "startGame" &&
      type !== "endGame" &&
      type !== "callResponse"
    ) {
      return null;
    }
    const event: NetworkEvent = { type };

    if (NetworkEventCodec.read(reader, 1n as UdonInt) === 1n) {
      const action = NetworkEventCodec.unpackAction(reader);
      if (
        action === null ||
        (action.discardDrawn !== undefined && type !== "playerAction")
      ) {
        return null;
      }
      event.action = action;
    }

    // seq presence + asPlayer + slotIndex
    if (reader.getRemainingBits() < 6) {
      return null;
    }
    if (NetworkEventCodec.read(reader, 1n as UdonInt) === 1n) {
      // seq + asPlayer + slotIndex
      if (reader.getRemainingBits() < 36) {
        return null;
      }
      event.seq = UdonTypeConverters.toUdonInt(
        NetworkEventCodec.read(reader, 31n as UdonInt),
      );
    }

    const asPlayer = NetworkEventCodec.read(reader, 2n as UdonInt);
    if (asPlayer === 0n) {
      event.asPlayer = false;
    } else if (asPlayer === 1n) {
      event.asPlayer = true;
    }

    const slotIndex = NetworkEventCodec.read(reader, 3n as UdonInt);
    if (slotIndex !== NetworkEventCodec.indexNone()) {
      event.slotIndex = UdonTypeConverters.toUdonInt(slotIndex);
    }

    return event;
  }

  private static unpackRematch(reader: BitStreamReader): NetworkEvent | null {
    const confirm = NetworkEventCodec.read(reader, 1n as UdonInt) === 1n;
    if (confirm) {
      if (reader.getRemainingBits() < 31) return null;
      const proposalId = NetworkEventCodec.read(reader, 31n as UdonInt);
      if (proposalId === 0n) return null;
      return { type: "rematchConfirm", proposalId };
    }
    // shuffle + two seeds
    if (reader.getRemainingBits() < 63) return null;
    const shuffleSeats = NetworkEventCodec.read(reader, 1n as UdonInt) === 1n;
    const assignmentSeed = NetworkEventCodec.read(reader, 31n as UdonInt);
    const wallSeed = NetworkEventCodec.read(reader, 31n as UdonInt);
    return { type: "rematchPropose", shuffleSeats, assignmentSeed, wallSeed };
  }

  private static minimumBits(): UdonInt {
    // type + action presence + seq presence + asPlayer + slotIndex
    return 10n as UdonInt;
  }

  private static packAction(
    writer: BitStreamWriter,
    action: TurnActionDTO,
  ): void {
    const explicit = action.discardDrawn;
    const actionType =
      explicit === undefined
        ? NetworkEventCodec.actionTypes().indexOf(action.type)
        : DiscardSource.encode(action.type, explicit);
    if (
      explicit !== undefined &&
      (action.targetTile === undefined ||
        action.targetPlayer !== undefined ||
        action.meldTiles !== undefined)
    )
      throw new PackingError("Explicit discard source requires only a tile");
    if (actionType < 0) {
      throw new PackingError(`Unknown turn action type: ${action.type}`);
    }
    NetworkEventCodec.write(
      writer,
      UdonTypeConverters.toUdonInt(actionType),
      4n as UdonInt,
    );
    NetworkEventCodec.writeTile(writer, action.targetTile);
    NetworkEventCodec.writeIndex(writer, action.targetPlayer, "targetPlayer");

    const meldTiles = action.meldTiles;
    if (meldTiles === undefined) {
      NetworkEventCodec.write(writer, 0n as UdonInt, 1n as UdonInt);
      return;
    }
    if (meldTiles.length > NetworkEventCodec.maxMeldTiles()) {
      throw new PackingError(`too many meld tiles: ${meldTiles.length}`);
    }
    NetworkEventCodec.write(writer, 1n as UdonInt, 1n as UdonInt);
    NetworkEventCodec.write(
      writer,
      UdonTypeConverters.toUdonInt(meldTiles.length),
      3n as UdonInt,
    );
    for (let i = 0; i < NetworkEventCodec.maxMeldTiles(); i += 1) {
      if (i < meldTiles.length) {
        NetworkEventCodec.writeTile(writer, meldTiles[i]);
      } else {
        NetworkEventCodec.write(
          writer,
          NetworkEventCodec.tileNone(),
          6n as UdonInt,
        );
      }
    }
  }

  private static unpackAction(reader: BitStreamReader): TurnActionDTO | null {
    // type + targetTile + targetPlayer + meld flag
    if (reader.getRemainingBits() < 14) {
      return null;
    }
    const actionType = NetworkEventCodec.read(reader, 4n as UdonInt);
    if (actionType > 13n) return null;
    const type =
      actionType === 10n || actionType === 11n
        ? "discard"
        : actionType === 12n || actionType === 13n
          ? "riichi"
          : NetworkEventCodec.actionTypes()[Number(actionType)];
    if (
      type !== "draw" &&
      type !== "discard" &&
      type !== "pon" &&
      type !== "chi" &&
      type !== "kan" &&
      type !== "riichi" &&
      type !== "tsumo" &&
      type !== "ron" &&
      type !== "abort" &&
      type !== "kita"
    ) {
      return null;
    }
    const action: TurnActionDTO = { type };

    const targetTile = NetworkEventCodec.read(reader, 6n as UdonInt);
    if (targetTile !== NetworkEventCodec.tileNone()) {
      action.targetTile = UdonTypeConverters.toUdonInt(targetTile);
    }
    if (actionType >= 10n) {
      if (targetTile > 36n) return null;
      action.discardDrawn = actionType === 10n || actionType === 12n;
    }
    const targetPlayer = NetworkEventCodec.read(reader, 3n as UdonInt);
    if (targetPlayer !== NetworkEventCodec.indexNone()) {
      action.targetPlayer = UdonTypeConverters.toUdonInt(targetPlayer);
    }

    const hasMeld = NetworkEventCodec.read(reader, 1n as UdonInt) === 1n;
    if (
      actionType >= 10n &&
      (hasMeld || targetPlayer !== NetworkEventCodec.indexNone())
    )
      return null;
    if (hasMeld) {
      // count + four tile slots
      if (reader.getRemainingBits() < 27) {
        return null;
      }
      const count = NetworkEventCodec.read(reader, 3n as UdonInt);
      if (count > NetworkEventCodec.maxMeldTiles()) {
        return null;
      }
      const meldTiles: UdonInt[] = [];
      for (let i = 0; i < NetworkEventCodec.maxMeldTiles(); i += 1) {
        const tile = NetworkEventCodec.read(reader, 6n as UdonInt);
        if (i < count) {
          meldTiles.push(UdonTypeConverters.toUdonInt(tile));
        }
      }
      action.meldTiles = meldTiles;
    }
    return action;
  }

  private static writeTile(
    writer: BitStreamWriter,
    tile: UdonInt | undefined,
  ): void {
    if (tile === undefined) {
      NetworkEventCodec.write(
        writer,
        NetworkEventCodec.tileNone(),
        6n as UdonInt,
      );
      return;
    }
    const value = Number(tile);
    if (value < 0 || value > 36) {
      throw new PackingError(`tile code out of range: ${value}`);
    }
    NetworkEventCodec.write(writer, tile, 6n as UdonInt);
  }

  private static writeIndex(
    writer: BitStreamWriter,
    index: UdonInt | undefined,
    name: string,
  ): void {
    if (index === undefined) {
      NetworkEventCodec.write(
        writer,
        NetworkEventCodec.indexNone(),
        3n as UdonInt,
      );
      return;
    }
    const value = Number(index);
    if (value < 0 || value > 3) {
      throw new PackingError(`${name} out of range: ${value}`);
    }
    NetworkEventCodec.write(writer, index, 3n as UdonInt);
  }

  private static write(
    writer: BitStreamWriter,
    value: UdonInt,
    width: UdonInt,
  ): void {
    writer.writeBits(value, width);
  }

  private static read(reader: BitStreamReader, width: UdonInt): UdonInt {
    return UdonTypeConverters.toUdonInt(reader.readBits(width));
  }
}
