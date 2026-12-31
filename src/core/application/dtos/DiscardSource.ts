/** Exact tile code (including red identity) has already been compared by the caller. */
export class DiscardSource {
  /**
   * -1 = invalid, 0 = held, 1 = drawn. An unqualified ambiguous request stays
   * hand-first; a matching draw with no matching held tile proves tsumogiri.
   * This identifies the source group, not an identity for immutable equal tiles.
   */
  static resolve(
    hasHeld: boolean,
    hasDrawn: boolean,
    riichi: boolean,
    drawn: boolean | undefined,
  ): number {
    if (riichi) return hasDrawn && drawn !== false ? 1 : -1;
    if (drawn === true) return hasDrawn ? 1 : -1;
    if (drawn === false) return hasHeld ? 0 : -1;
    if (hasHeld) return 0;
    return hasDrawn ? 1 : -1;
  }

  /** Use previously unused 4-bit action discriminants, never seat/tile sentinels. */
  static encode(type: string, drawn: boolean): number {
    if (type === "discard") return drawn ? 10 : 11;
    if (type === "riichi") return drawn ? 12 : 13;
    return -1;
  }
}
