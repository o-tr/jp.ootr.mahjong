import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { GameLength } from "../../domain/value-objects/GameLength";
import type { PlayerCount } from "../../network/types/PlayerCount";
import type { PlayerIndex } from "../../network/types/PlayerIndex";
import type {
  GamePhase,
  SyncGameState,
  SyncMeld,
  Wind,
} from "../../network/types/SyncState";

export type PublicTableSeatV1 = {
  readonly index: UdonInt;
  readonly name: string;
  readonly isCpu: boolean;
  readonly connected: boolean;
  readonly score: UdonInt;
  readonly riichi: boolean;
  readonly discards: readonly string[];
  readonly openMelds?: readonly string[];
  readonly kitas: readonly string[];
};

/** Detached table-visible data. The sync revision is not an event ID. */
export type PublicTableSnapshotV1 = {
  readonly apiVersion: "1";
  readonly revision: UdonInt;
  readonly phase: GamePhase;
  readonly playerCount: PlayerCount;
  readonly ruleId: UdonInt;
  readonly ruleVersion: UdonInt;
  readonly matchLength: GameLength;
  readonly wind: Wind;
  readonly round: UdonInt;
  readonly honba: UdonInt;
  readonly riichiSticks: UdonInt;
  readonly dealer: PlayerIndex;
  readonly current: PlayerIndex;
  readonly wallRemaining: UdonInt;
  readonly doraIndicators: readonly string[];
  readonly seats: readonly PublicTableSeatV1[];
  /**
   * Seat to its seat in the preceding lobby, the order that breaks equal
   * scores. Additive and optional: a consumer that lacks it uses identity.
   */
  readonly initialSeats?: readonly UdonInt[];
};

export type PublicTableCursorV1 = {
  /** Older cursors establish a baseline for declaration detection. */
  readonly riichiCandidate?: PlayerIndex | null;
  readonly riichiBaselineSticks?: UdonInt;
  readonly authorityGeneration: UdonInt;
  readonly revision: UdonInt;
  readonly phase: GamePhase;
  readonly wind: Wind;
  readonly round: UdonInt;
  readonly honba: UdonInt;
  readonly dealer: PlayerIndex;
};

export type PublicRoundEventV1 = "roundStarted" | "roundEnded";
export type PublicTableEventV1 =
  | "matchStarted"
  | "riichiDeclared"
  | PublicRoundEventV1;

export type PublicTableAdvanceV1 = {
  readonly cursor: PublicTableCursorV1;
  readonly riichiSeat?: PlayerIndex;
  /** Null for a baseline, a duplicate, a gap, or an unrelated snapshot. */
  readonly event: PublicTableEventV1 | null;
};

/** Committed open groups only; never a pending response or concealed-kan copy. */
function isCommittedPublicOpenMeld(meld: SyncMeld): boolean {
  if (meld.concealed !== false || meld.kanType === "ankan") return false;
  if (
    meld.type === "KAN" &&
    meld.kanType !== "kakan" &&
    meld.kanType !== "minkan"
  )
    return false;
  return meld.tiles.length === (meld.type === "KAN" ? 4 : 3);
}

/**
 * Internal physical-code projection for a committed state, not a new V1
 * consumer field. A claimed discard already left its river; count it only in
 * the meld. Copy only explicitly visible codes, never partial pending changes.
 * Shape work already counts its own fixed melds, so callers may omit that
 * seat's melds without omitting its river or extracted norths.
 */
export function projectCommittedPublicTileInventory(
  state: SyncGameState,
  excludingMeldsForSeat: UdonInt | null = null,
): {
  readonly doraIndicators: string[];
  readonly visible: string[];
} {
  const doraIndicators: string[] = [...state.doraIndicators];
  const visible: string[] = [...doraIndicators];
  for (let i = 0; i < state.slots.length; i++) {
    const slot = state.slots[i];
    if (slot === undefined) continue;
    for (const code of slot.disc) visible.push(code);
    for (const code of slot.kitas) visible.push(code);
    if (excludingMeldsForSeat !== null && i === Number(excludingMeldsForSeat))
      continue;
    for (const meld of slot.melds) {
      if (!isCommittedPublicOpenMeld(meld)) continue;
      for (const code of meld.tiles) visible.push(code);
    }
  }
  return { doraIndicators, visible };
}

export class PublicTableV1 {
  /**
   * Internal host boundary: pass a committed snapshot, never expose the input
   * itself to a consumer. Do not spread records from the network DTO: new
   * fields added there are private until explicitly reviewed here.
   */
  static project(state: SyncGameState): PublicTableSnapshotV1 {
    const seats: PublicTableSeatV1[] = [];
    for (const slot of state.slots) {
      // Only committed open groups, never pending responses, last actions or
      // concealed kan tiles. Copy a display value, not a network record.
      const openMelds: string[] = [];
      for (const meld of slot.melds) {
        if (!isCommittedPublicOpenMeld(meld)) continue;
        openMelds.push(meld.type + " " + meld.tiles.join(""));
      }
      seats.push({
        index: UdonTypeConverters.toUdonInt(seats.length),
        name: slot.name,
        isCpu: slot.pid === null,
        connected: slot.conn,
        score: slot.score,
        riichi: slot.riichi,
        discards: [...slot.disc],
        kitas: [...slot.kitas],
        openMelds,
      });
    }
    return {
      apiVersion: "1",
      revision: state.version,
      phase: state.phase,
      playerCount: state.playerCount,
      ruleId: state.ruleId,
      ruleVersion: state.ruleVersion,
      matchLength: state.matchLength,
      wind: state.wind,
      round: state.round,
      honba: state.honba,
      riichiSticks: state.riichiSticks,
      dealer: state.dealer,
      current: state.current,
      wallRemaining: state.wallCount,
      doraIndicators: [...state.doraIndicators],
      seats,
      initialSeats: [...state.initialSeats],
    };
  }

  /**
   * One cursor per listener/table. Start at null for a snapshot without
   * replay. The host increments generation on authority replacement or
   * table reset before delivering its first accepted snapshot. Update the
   * stored cursor before invoking an event listener, including reentrantly.
   */
  static advance(
    previous: PublicTableCursorV1 | null,
    snapshot: PublicTableSnapshotV1,
    authorityGeneration: UdonInt,
  ): PublicTableAdvanceV1 {
    if (
      previous !== null &&
      (authorityGeneration < previous.authorityGeneration ||
        (authorityGeneration === previous.authorityGeneration &&
          snapshot.revision <= previous.revision))
    ) {
      return { cursor: previous, event: null };
    }

    const cursor: PublicTableCursorV1 = {
      authorityGeneration,
      riichiCandidate:
        snapshot.seats[Number(snapshot.current)]?.riichi === false
          ? snapshot.current
          : null,
      riichiBaselineSticks: snapshot.riichiSticks,
      revision: snapshot.revision,
      phase: snapshot.phase,
      wind: snapshot.wind,
      round: snapshot.round,
      honba: snapshot.honba,
      dealer: snapshot.dealer,
    };
    let event: PublicTableEventV1 | null = null;
    // A latest-only snapshot cannot establish which transitions happened
    // inside a gap, including repeated rounds at the same wind and number.
    if (
      previous !== null &&
      authorityGeneration === previous.authorityGeneration &&
      snapshot.revision === previous.revision + 1n
    ) {
      // The authority publishes a newly accepted normal or rematch start
      // from the lobby into waiting, before dealing and starting the round.
      if (previous.phase === "lobby" && snapshot.phase === "waiting") {
        event = "matchStarted";
      } else if (
        snapshot.wind === previous.wind &&
        snapshot.round === previous.round &&
        snapshot.honba === previous.honba &&
        snapshot.dealer === previous.dealer
      ) {
        if (previous.phase === "waiting" && snapshot.phase === "playing") {
          event = "roundStarted";
        } else if (previous.phase === "playing" && snapshot.phase === "ended") {
          event = "roundEnded";
        } else if (
          previous.phase === "playing" &&
          snapshot.phase === "playing" &&
          previous.riichiCandidate !== undefined &&
          previous.riichiCandidate !== null &&
          previous.riichiBaselineSticks !== undefined &&
          snapshot.riichiSticks === previous.riichiBaselineSticks + 1n &&
          snapshot.seats[Number(previous.riichiCandidate)]?.riichi === true
        ) {
          // Ron can still refund the deposit while the discarder retains
          // the turn. Carry the original public baseline through responses.
          if (snapshot.current === previous.riichiCandidate) {
            return {
              cursor: {
                ...cursor,
                riichiCandidate: previous.riichiCandidate,
                riichiBaselineSticks: previous.riichiBaselineSticks,
              },
              event: null,
            };
          }
          return {
            cursor,
            event: "riichiDeclared",
            riichiSeat: previous.riichiCandidate,
          };
        }
      }
    }
    return { cursor, event };
  }
}
