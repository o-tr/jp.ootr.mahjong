export type Suit = "m" | "p" | "s";
export type Wind = "E" | "S" | "W" | "N";
export type Dragon = "Wh" | "G" | "R";
export type Honor = Wind | Dragon;
export type Rank = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";

const SUITS: readonly Suit[] = ["m", "p", "s"];
const WINDS: readonly Wind[] = ["E", "S", "W", "N"];
const DRAGONS: readonly Dragon[] = ["Wh", "G", "R"];
const HONORS: readonly Honor[] = [...WINDS, ...DRAGONS];
const RANKS: readonly Rank[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export class MahjongConstants {
  static getSuits(): readonly Suit[] {
    return SUITS;
  }

  static getWinds(): readonly Wind[] {
    return WINDS;
  }

  static relativeSeatOffset(
    seat: number,
    dealer: number,
    count: number,
  ): number {
    return (seat - dealer + count) % count;
  }

  static windAtOffset(offset: number, threeSeats = false): Wind | undefined {
    const winds = MahjongConstants.getWinds();
    const eligibleWinds = threeSeats ? winds.slice(0, 3) : winds;
    return eligibleWinds[offset];
  }

  static getDragons(): readonly Dragon[] {
    return DRAGONS;
  }

  static getHonors(): readonly Honor[] {
    return HONORS;
  }

  static getRanks(): readonly Rank[] {
    return RANKS;
  }
}
