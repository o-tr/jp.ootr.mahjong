/**
 * MailboxNonces
 *
 * The last nonce seen in each seat mailbox. Every client keeps one so that a client promoted to
 * authority already knows which mailbox contents were delivered.
 */

import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";

export class MailboxNonces {
  private readonly seen: UdonInt[] = [];
  private readonly seenWriter: UdonInt[] = [];

  constructor(seatCount: UdonInt) {
    for (let i = 0; i < Number(seatCount); i += 1) {
      this.seen.push(UdonTypeConverters.toUdonInt(0));
      this.seenWriter.push(UdonTypeConverters.toUdonInt(-1));
    }
  }

  /** Only a positive nonce marks a written frame; 0 is the initial value. */
  static isWritten(nonce: UdonInt): boolean {
    return nonce > 0n;
  }

  /**
   * True when the nonce or the writer differs from the last recorded for `seat`; records them. A
   * new owner counts from its own copy of the nonce, which can lag and repeat a value the others
   * saw, so a change of writer also makes a write new.
   */
  isNew(seat: UdonInt, nonce: UdonInt, writer: UdonInt): boolean {
    if (!MailboxNonces.isWritten(nonce)) return false;
    const index = Number(seat);
    if (
      index < 0 ||
      index >= this.seen.length ||
      index >= this.seenWriter.length
    ) {
      throw new Error(`Mailbox seat out of range: ${index}`);
    }
    const last = this.seen[index];
    if (last === undefined) throw new Error(`Mailbox ${index} is missing`);
    const lastWriter = this.seenWriter[index];
    if (last === nonce && lastWriter === writer) return false;
    this.seen[index] = nonce;
    this.seenWriter[index] = writer;
    return true;
  }

  last(seat: UdonInt): UdonInt {
    const value = this.seen[Number(seat)];
    if (value === undefined) {
      throw new Error(`Mailbox seat out of range: ${seat}`);
    }
    return value;
  }
}
