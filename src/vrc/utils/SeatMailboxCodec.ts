/**
 * SeatMailbox numeric wire v1. Each field is an integer represented as a JS number.
 * The seat, writer attribution and delivery nonce belong to the mailbox, not this payload.
 *
 * [1, kind]                                  leave=2, start=3, end=4
 * [1, 1, seat, asPlayer]                      join (-1 absent, 0 false, 1 true)
 * [1, 6, playerCount]                         set table mode
 * [1, 7, shuffle, assignmentSeed, wallSeed]    rematch propose (shuffle 0/1, seeds 0..2^31-1)
 * [1, 8, proposalId]                           rematch confirm (id 1..2^31-1)
 * [1, 5, seq]                                 pass
 * [1, kind, seq, action, tile, target, ...]    player action=0 / call answer=5
 *
 * Optional tile/target are -1. A present meld list appends its count (0–4) and its tiles.
 * Unknown versions, lengths, discriminants and out-of-range/non-integral fields are rejected.
 * This codec checks transport structure. The master validates action semantics for the current
 * phase, turn, call window and hand; the wire does not decide whether a player may play an action.
 */
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { DiscardSource } from "@/application/dtos/DiscardSource";
import type { TurnActionDTO } from "@/application/dtos/TurnActionDTO";
import type { NetworkEvent } from "@/network/types/NetworkEvent";

export class SeatMailboxCodec {
  static maxFields(): number {
    return 11;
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

  static encode(event: NetworkEvent): number[] | null {
    if (event.type === "leaveGame") return [1, 2];
    if (event.type === "startGame") return [1, 3];
    if (event.type === "endGame") return [1, 4];
    if (event.type === "joinRequest") {
      const seat = event.slotIndex;
      if (seat === undefined || seat < 0n || seat > 3n) return null;
      const player = event.asPlayer;
      return [1, 1, Number(seat), player === undefined ? -1 : player ? 1 : 0];
    }
    if (event.type === "setTableMode") {
      const count = event.playerCount;
      if (count === undefined) return null;
      if (count !== 3n && count !== 4n) return null;
      return [1, 6, Number(count)];
    }
    if (event.type === "rematchPropose") {
      const assignmentSeed = event.assignmentSeed;
      const wallSeed = event.wallSeed;
      if (
        event.shuffleSeats === undefined ||
        assignmentSeed === undefined ||
        wallSeed === undefined ||
        assignmentSeed < 0n ||
        assignmentSeed > 0x7fffffffn ||
        wallSeed < 0n ||
        wallSeed > 0x7fffffffn
      )
        return null;
      return [
        1,
        7,
        event.shuffleSeats ? 1 : 0,
        Number(assignmentSeed),
        Number(wallSeed),
      ];
    }
    if (event.type === "rematchConfirm") {
      const proposalId = event.proposalId;
      if (
        proposalId === undefined ||
        proposalId < 1n ||
        proposalId > 0x7fffffffn
      )
        return null;
      return [1, 8, Number(proposalId)];
    }
    if (event.type !== "playerAction" && event.type !== "callResponse")
      return null;
    const sequence = event.seq;
    if (sequence === undefined || sequence < 0n || sequence > 0x7fffffffn)
      return null;
    const action = event.action;
    if (action === undefined) {
      return event.type === "callResponse" ? [1, 5, Number(sequence)] : null;
    }

    const kind = event.type === "callResponse" ? 5 : 0;
    const explicit = action.discardDrawn;
    const actionId =
      explicit === undefined
        ? SeatMailboxCodec.actionTypes().indexOf(action.type)
        : DiscardSource.encode(action.type, explicit);
    if (
      explicit !== undefined &&
      (kind !== 0 ||
        action.targetTile === undefined ||
        action.targetPlayer !== undefined ||
        action.meldTiles !== undefined)
    )
      return null;
    if (actionId < 0) return null;
    const tile = action.targetTile;
    const target = action.targetPlayer;
    if (tile !== undefined && (tile < 0n || tile > 36n)) return null;
    if (target !== undefined && (target < 0n || target > 3n)) return null;
    const fields: number[] = [
      1,
      kind,
      Number(sequence),
      actionId,
      tile === undefined ? -1 : Number(tile),
      target === undefined ? -1 : Number(target),
    ];
    const meld = action.meldTiles;
    if (meld !== undefined) {
      if (meld.length > 4) return null;
      fields.push(meld.length);
      for (const value of meld) {
        if (value === undefined || value < 0n || value > 36n) return null;
        fields.push(Number(value));
      }
    }
    return fields;
  }

  static decode(fields: number[]): NetworkEvent | null {
    if (fields.length < 2 || fields.length > SeatMailboxCodec.maxFields())
      return null;
    if (fields[0] !== 1) return null;
    const kind = fields[1];
    if (kind === 1) {
      if (fields.length !== 4) return null;
      const seat = fields[2];
      const asPlayer = fields[3];
      if (seat === undefined || !SeatMailboxCodec.inRange(seat, 0, 3))
        return null;
      if (asPlayer !== -1 && asPlayer !== 0 && asPlayer !== 1) return null;
      const event: NetworkEvent = {
        type: "joinRequest",
        slotIndex: UdonTypeConverters.toUdonInt(seat),
      };
      if (asPlayer !== -1) event.asPlayer = asPlayer === 1;
      return event;
    }
    if (kind === 2 || kind === 3 || kind === 4) {
      if (fields.length !== 2) return null;
      if (kind === 2) return { type: "leaveGame" };
      if (kind === 3) return { type: "startGame" };
      return { type: "endGame" };
    }
    if (kind === 6) {
      if (fields.length !== 3) return null;
      const count = fields[2];
      if (count !== 3 && count !== 4) return null;
      return {
        type: "setTableMode",
        playerCount: UdonTypeConverters.toUdonInt(count),
      };
    }
    if (kind === 7) {
      if (fields.length !== 5) return null;
      const shuffle = fields[2];
      const assignmentSeed = fields[3];
      const wallSeed = fields[4];
      if (shuffle !== 0 && shuffle !== 1) return null;
      if (
        assignmentSeed === undefined ||
        wallSeed === undefined ||
        !SeatMailboxCodec.inRange(assignmentSeed, 0, 0x7fffffff) ||
        !SeatMailboxCodec.inRange(wallSeed, 0, 0x7fffffff)
      )
        return null;
      return {
        type: "rematchPropose",
        shuffleSeats: shuffle === 1,
        assignmentSeed: UdonTypeConverters.toUdonInt(assignmentSeed),
        wallSeed: UdonTypeConverters.toUdonInt(wallSeed),
      };
    }
    if (kind === 8) {
      if (fields.length !== 3) return null;
      const proposalId = fields[2];
      if (
        proposalId === undefined ||
        !SeatMailboxCodec.inRange(proposalId, 1, 0x7fffffff)
      )
        return null;
      return {
        type: "rematchConfirm",
        proposalId: UdonTypeConverters.toUdonInt(proposalId),
      };
    }
    if (kind !== 0 && kind !== 5) return null;
    const seq = fields[2];
    if (seq === undefined || !SeatMailboxCodec.inRange(seq, 0, 0x7fffffff))
      return null;
    const sequence = UdonTypeConverters.toUdonInt(seq);
    if (kind === 5 && fields.length === 3)
      return { type: "callResponse", seq: sequence };
    if (fields.length < 6) return null;
    const action = SeatMailboxCodec.decodeAction(fields);
    if (action === null) return null;
    if (kind !== 0 && action.discardDrawn !== undefined) return null;
    if (kind === 0) return { type: "playerAction", seq: sequence, action };
    return { type: "callResponse", seq: sequence, action };
  }

  private static decodeAction(fields: number[]): TurnActionDTO | null {
    const actionId = fields[3];
    const tile = fields[4];
    const target = fields[5];
    if (actionId === undefined || !SeatMailboxCodec.inRange(actionId, 0, 13))
      return null;
    if (tile === undefined || !SeatMailboxCodec.inRange(tile, -1, 36))
      return null;
    if (target === undefined || !SeatMailboxCodec.inRange(target, -1, 3))
      return null;
    const type =
      actionId === 10 || actionId === 11
        ? "discard"
        : actionId === 12 || actionId === 13
          ? "riichi"
          : SeatMailboxCodec.actionTypes()[actionId];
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
    )
      return null;
    const action: TurnActionDTO = { type };
    if (tile !== -1) action.targetTile = UdonTypeConverters.toUdonInt(tile);
    if (actionId >= 10) {
      if (tile === -1 || target !== -1 || fields.length !== 6) return null;
      action.discardDrawn = actionId === 10 || actionId === 12;
    }
    if (target !== -1)
      action.targetPlayer = UdonTypeConverters.toUdonInt(target);
    if (fields.length > 6) {
      const count = fields[6];
      if (
        count === undefined ||
        !SeatMailboxCodec.inRange(count, 0, 4) ||
        fields.length !== 7 + count
      )
        return null;
      const meld: UdonInt[] = [];
      for (let i = 0; i < count; i += 1) {
        const value = fields[7 + i];
        if (value === undefined || !SeatMailboxCodec.inRange(value, 0, 36))
          return null;
        meld.push(UdonTypeConverters.toUdonInt(value));
      }
      action.meldTiles = meld;
    }
    return action;
  }

  private static inRange(value: number, min: number, max: number): boolean {
    return value >= min && value <= max && Math.floor(value) === value;
  }
}
