import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  type PublicTableCursorV1,
  type PublicTableSeatV1,
  type PublicTableSnapshotV1,
  PublicTableV1,
} from "../../core/application/integration/PublicTableV1";

import { PublicPlacement } from "../../core/application/presenters/PublicPlacement";
import { validSeatOrder } from "../../core/domain/value-objects/SeatOrder";
import type { MahjongPublicTableListenerV1 } from "./MahjongPublicTableListenerV1";

@UdonBehaviour({ syncMode: "None" })
export class VRChatPublicTableV1 extends TypeUdonBehaviour {
  @SerializeField
  private localListener: MahjongPublicTableListenerV1 | null = null;

  private current: PublicTableSnapshotV1 | null = null;
  private declarationSeat: UdonInt = UdonTypeConverters.toUdonInt(-1);
  private cursor: PublicTableCursorV1 | null = null;

  /** Internal bridge connection; never send this event over the network. */
  acceptSnapshot(
    snapshot: PublicTableSnapshotV1,
    generation: UdonInt,
    observed: boolean,
  ): void {
    const previous = this.cursor;
    if (
      previous !== null &&
      (generation < previous.authorityGeneration ||
        (generation === previous.authorityGeneration &&
          (snapshot.revision < previous.revision ||
            (observed && snapshot.revision === previous.revision))))
    )
      return;

    const next = PublicTableV1.advance(previous, snapshot, generation);
    this.current = snapshot;
    this.cursor = next.cursor;
    this.declarationSeat =
      observed && next.riichiSeat !== undefined
        ? next.riichiSeat
        : UdonTypeConverters.toUdonInt(-1);
    if (!observed || this.localListener === null) return;
    if (next.event === "matchStarted") {
      this.localListener.OnMahjongV1MatchStarted();
    } else if (next.event === "roundStarted") {
      this.localListener.OnMahjongV1RoundStarted();
    } else if (next.event === "riichiDeclared") {
      this.localListener.OnMahjongV1RiichiDeclared();
    } else if (next.event === "roundEnded") {
      this.localListener.OnMahjongV1RoundEnded();
    }
  }

  /** Internal bridge roster refresh; the accepted game fields and cursor do not change. */
  acceptSeatNames(names: string[], generation: UdonInt): void {
    const current = this.current;
    const cursor = this.cursor;
    if (
      current === null ||
      cursor === null ||
      generation !== cursor.authorityGeneration ||
      names.length !== current.seats.length
    )
      return;

    let changed = false;
    const seats: PublicTableSeatV1[] = [];
    for (const seat of current.seats) {
      const name = names[seats.length];
      if (name === undefined) return;
      if (name === seat.name) {
        seats.push(seat);
      } else {
        changed = true;
        seats.push({ ...seat, name });
      }
    }
    if (changed) this.current = { ...current, seats };
  }

  /** Internal bridge connection. The next snapshot is a new baseline. */
  clearSnapshot(): void {
    this.current = null;
    this.cursor = null;
    this.declarationSeat = UdonTypeConverters.toUdonInt(-1);
  }

  getApiVersion(): string {
    return "1";
  }
  hasSnapshot(): boolean {
    return this.current !== null;
  }
  getRevision(): UdonInt {
    return this.current?.revision ?? UdonTypeConverters.toUdonInt(-1);
  }
  getPhase(): string {
    return this.current?.phase ?? "";
  }
  getPlayerCount(): UdonInt {
    return this.current?.playerCount ?? UdonTypeConverters.toUdonInt(0);
  }
  getRound(): UdonInt {
    return this.current?.round ?? UdonTypeConverters.toUdonInt(0);
  }
  getWind(): string {
    return this.current?.wind ?? "";
  }
  getHonba(): UdonInt {
    return this.current?.honba ?? UdonTypeConverters.toUdonInt(0);
  }
  getDealer(): UdonInt {
    return this.current?.dealer ?? UdonTypeConverters.toUdonInt(-1);
  }
  getTurnSeat(): UdonInt {
    return this.current?.current ?? UdonTypeConverters.toUdonInt(-1);
  }
  getRiichiDeclarationSeat(): UdonInt {
    return this.declarationSeat;
  }
  getRiichiSticks(): UdonInt {
    return this.current?.riichiSticks ?? UdonTypeConverters.toUdonInt(0);
  }
  getWallRemaining(): UdonInt {
    return this.current?.wallRemaining ?? UdonTypeConverters.toUdonInt(0);
  }
  getMatchLength(): string {
    return this.current?.matchLength ?? "";
  }
  getRuleId(): UdonInt {
    return this.current?.ruleId ?? UdonTypeConverters.toUdonInt(0);
  }
  getRuleVersion(): UdonInt {
    return this.current?.ruleVersion ?? UdonTypeConverters.toUdonInt(0);
  }

  getLiveStandings(local: UdonInt): string {
    if (this.current === null) return "";
    return PublicPlacement.standings(this.current, local);
  }

  /** Hypothetical ordinary win only. Payer -1 is self draw, otherwise a seat. */
  getPlacementCondition(
    local: UdonInt,
    targetRank: UdonInt,
    payer: UdonInt,
  ): string {
    if (this.current === null) return "";
    return PublicPlacement.condition(this.current, local, targetRank, payer);
  }

  /** Seat in the preceding lobby that breaks equal scores; the seat itself when unrecorded. */
  getSeatInitialSeat(seat: UdonInt): UdonInt {
    const current = this.current;
    if (current === null) return seat;
    const order = validSeatOrder(current.initialSeats, current.seats.length);
    if (order === undefined) return seat;
    const initial = order[Number(seat)];
    return initial === undefined ? seat : initial;
  }

  getSeatName(seat: UdonInt): string {
    return this.findSeat(seat)?.name ?? "";
  }
  getSeatScore(seat: UdonInt): UdonInt {
    return this.findSeat(seat)?.score ?? UdonTypeConverters.toUdonInt(0);
  }
  isSeatCpu(seat: UdonInt): boolean {
    return this.findSeat(seat)?.isCpu ?? false;
  }
  isSeatConnected(seat: UdonInt): boolean {
    return this.findSeat(seat)?.connected ?? false;
  }
  isSeatRiichi(seat: UdonInt): boolean {
    return this.findSeat(seat)?.riichi ?? false;
  }
  getDoraIndicator(index: UdonInt): string {
    return this.tileAt(this.current?.doraIndicators, index);
  }
  getSeatDiscard(seat: UdonInt, index: UdonInt): string {
    return this.tileAt(this.findSeat(seat)?.discards, index);
  }
  getSeatKita(seat: UdonInt, index: UdonInt): string {
    return this.tileAt(this.findSeat(seat)?.kitas, index);
  }
  getSeatOpenMeld(seat: UdonInt, index: UdonInt): string {
    return this.tileAt(this.findSeat(seat)?.openMelds, index);
  }

  private findSeat(seat: UdonInt): PublicTableSeatV1 | null {
    const current = this.current;
    const idx = Number(seat);
    if (current === null) return null;
    const seats = current.seats;
    for (let i = 0; i < seats.length; i += 1) {
      if (i === idx) return seats[i] ?? null;
    }
    return null;
  }

  private tileAt(tiles: readonly string[] | undefined, index: UdonInt): string {
    const idx = Number(index);
    if (tiles === undefined) return "";
    for (let i = 0; i < tiles.length; i += 1) {
      if (i === idx) return tiles[i] ?? "";
    }
    return "";
  }
}
