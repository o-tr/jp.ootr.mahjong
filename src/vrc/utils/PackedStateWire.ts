/**
 * PackedStateWire
 *
 * The packed state is `number[]` of unsigned 32-bit halves, low half first: a synced field of the
 * compiler may be `number[]` but not `bigint[]`, and bigint
 * arithmetic costs about 1 ms per operation on Udon.
 */

export class PackedStateWire {
  /** A short checksum of a packed state, for comparing what clients hold in their logs. */
  static digest(halves: number[]): string {
    let hash = 7;
    for (let i = 0; i < halves.length; i += 1) {
      const half = halves[i];
      if (half === undefined) throw new Error("Packed state must be dense");
      hash = (hash * 31 + half) % 4294967291;
    }
    return `${hash}`;
  }
}
