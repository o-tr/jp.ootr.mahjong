import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { PlayerCount } from "../value-objects/PlayerCount";
import { Tile } from "../value-objects/Tile";

/** A ron claim wins on another seat's discard. Head bump awards it to the closest claimant. */
export type RonPolicy =
  | "head-bump"
  | "head-bump-triple-abort"
  | "multiple-triple-abort"
  | "multiple";

export type RonDecision = {
  winningSeats: UdonInt[];
  isTripleRonAbort: boolean;
};

/** Adjudicates already legal claims. It knows nothing about request order, timeouts, or scores. */
export class DiscardResponseArbitration {
  /** Only after all discard ron claims pass. Unrevealed committed kans count; robbed ones do not. */
  static abortBeforeMelds(committedKans: number, kanOwners: number): boolean {
    return committedKans >= 4 && kanOwners >= 2;
  }

  /** After ron is resolved, an already committed fourth kan takes precedence. */
  static abortAfterRon(
    fourKan: boolean,
    fourRiichi: boolean,
  ): "four-kan" | "four-riichi" | null {
    return fourKan ? "four-kan" : fourRiichi ? "four-riichi" : null;
  }

  /** A four-seat first cycle, with one first discard per seat, after all claims pass. */
  static fourWindsAfterClaims(
    uninterrupted: boolean,
    firstDiscards: readonly UdonInt[],
  ): boolean {
    if (!uninterrupted || firstDiscards.length !== 4) return false;
    const first = firstDiscards[0];
    if (first === undefined || !Tile.fromCode(first).isWind()) return false;
    for (const discard of firstDiscards) {
      if (discard !== first) return false;
    }
    return true;
  }

  static seatAtDistance(
    discarder: UdonInt,
    playerCount: PlayerCount,
    distance: number,
  ): UdonInt {
    return UdonTypeConverters.toUdonInt(
      (Number(discarder) + distance) % Number(playerCount),
    );
  }

  /** Zero is not a claim. Higher wins, with nearer opponents winning equal claim classes. */
  static callPriority(
    action: string,
    seat: UdonInt,
    discarder: UdonInt,
    playerCount: PlayerCount,
  ): number {
    if (
      seat < 0n ||
      seat >= playerCount ||
      discarder < 0n ||
      discarder >= playerCount ||
      seat === discarder
    ) {
      return 0;
    }

    const count = Number(playerCount);
    const distance = (Number(seat) - Number(discarder) + count) % count;
    const nearer = count - distance;
    if (action === "ron") return 3 * count + nearer;
    if (action === "pon" || action === "kan") return 2 * count + nearer;
    // Only the next seat can chi. Eligibility (including whether chi is enabled)
    // has already been checked by the caller against the active rules.
    if (action === "chi" && distance === 1) return count + nearer;
    return 0;
  }

  /** In V1, after the nearest legal acceptance only a triple abort can change the result. */
  static needsMoreV1RonResponses(
    accepted: number,
    remainingLegal: number,
  ): boolean {
    return (
      remainingLegal > 0 && (accepted === 0 || accepted + remainingLegal === 3)
    );
  }

  static resolveRon(
    claims: readonly UdonInt[],
    discarder: UdonInt,
    playerCount: PlayerCount,
    policy: RonPolicy,
  ): RonDecision {
    if (discarder < 0n || discarder >= playerCount) {
      return { winningSeats: [], isTripleRonAbort: false };
    }

    // Iterating seats instead of claim arrivals also ignores duplicate and invalid seats.
    const ordered: UdonInt[] = [];
    for (let distance = 1; distance < Number(playerCount); distance++) {
      const seat = DiscardResponseArbitration.seatAtDistance(
        discarder,
        playerCount,
        distance,
      );
      if (claims.includes(seat)) ordered.push(seat);
    }

    if (
      ordered.length === 3 &&
      (policy === "head-bump-triple-abort" ||
        policy === "multiple-triple-abort")
    ) {
      return { winningSeats: [], isTripleRonAbort: true };
    }

    const nearest = ordered[0];
    if (
      nearest !== undefined &&
      (policy === "head-bump" || policy === "head-bump-triple-abort")
    ) {
      return { winningSeats: [nearest], isTripleRonAbort: false };
    }
    return { winningSeats: ordered, isTripleRonAbort: false };
  }
}
