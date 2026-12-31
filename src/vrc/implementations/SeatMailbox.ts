/**
 * SeatMailbox
 *
 * One synced mailbox per seat, owned by the player in that seat.
 * The sender writes one numeric payload and a nonce in the same serialization; every client records the
 * nonce and only the authority delivers the event. The authority attributes the event to the
 * *owner* of this object, which the sender cannot forge: an event written here can only come from
 * the player VRChat lists as this object's owner.
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
  UdonSynced,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  Networking,
  type VRCPlayerApi,
} from "@ootr/typeudon/stubs/VRChatTypes";
import type { VRChatMultiNetworkAdapter } from "../adapters/VRChatMultiNetworkAdapter";
import { MailboxNonces } from "../utils/MailboxNonces";
import { SeatMailboxCodec } from "../utils/SeatMailboxCodec";

type PendingSeatEvent = { readonly fields: number[] };

@UdonBehaviour({ syncMode: "Manual" })
export class SeatMailbox extends TypeUdonBehaviour {
  @SerializeField
  private adapter: VRChatMultiNetworkAdapter | null = null;

  @SerializeField
  private seat: UdonInt = UdonTypeConverters.toUdonInt(0);

  @UdonSynced()
  private payload: number[] = [];

  @UdonSynced()
  private nonce: UdonInt = UdonTypeConverters.toUdonInt(0);

  // The player id of whoever wrote the payload. The receiver compares it with the owner at delivery:
  // a write that ownership overtook (another player took the mailbox before it was delivered) is
  // dropped instead of being credited to the new owner.
  @UdonSynced()
  private writer: UdonInt = UdonTypeConverters.toUdonInt(-1);

  // Who may own this mailbox, from the state every client holds. An empty id is a CPU seat, which
  // anyone may ask for (a join attempt); `seatKnown` is false until the first state arrives.
  private seatPlayerId = "";
  private authorityPlayerId = "";
  private seatKnown = false;

  // Events not yet written. One is in flight at a time, so two quick sends are never merged into
  // a single serialization.
  private readonly pending: PendingSeatEvent[] = [];
  private inFlight = false;

  setOwners(seatPlayerId: string, authorityPlayerId: string): void {
    this.seatPlayerId = seatPlayerId;
    this.authorityPlayerId = authorityPlayerId;
    this.seatKnown = true;
  }

  /**
   * Ownership moves only to the authority (taking the mailbox back) or to a player who asks for it
   * for themselves and may use the seat: the seated player, or anyone for a CPU seat.
   */
  override OnOwnershipRequest(
    requestingPlayer: VRCPlayerApi,
    requestedOwner: VRCPlayerApi,
  ): boolean {
    const local = Networking.LocalPlayer;
    const localId = local === null ? "none" : `${local.playerId}`;
    // Real-client evidence: which client runs the callback, and what it answers.
    console.log(
      `[MJ365] OWNREQ obj=mailbox seat=${this.seat} local=${localId} requester=${requestingPlayer.playerId} newOwner=${requestedOwner.playerId} seatKnown=${this.seatKnown}`,
    );
    if (!this.seatKnown) return false;
    const requested = `${requestedOwner.playerId}`;
    // Nobody can take a mailbox away from its seat for the authority: only the authority asks.
    if (`${requestingPlayer.playerId}` !== requested) return false;
    if (requested === this.authorityPlayerId) return true;
    return this.seatPlayerId === "" || this.seatPlayerId === requested;
  }

  /** The authority takes the mailbox back (a refused join, a seat that changed hands). */
  reclaim(): void {
    const local = Networking.LocalPlayer;
    if (local === null) return;
    Networking.SetOwner(local, this.gameObject);
  }

  /** The owner of this mailbox as a player id ("" when nobody is known). */
  ownerId(): string {
    const owner = Networking.GetOwner(this.gameObject);
    return owner === null ? "" : `${owner.playerId}`;
  }

  /**
   * Hands the event last written here to the authority again (a new authority replays what the
   * old one may not have processed). Nothing was ever written when the nonce is still 0; a write
   * the owner did not make (ownership overtook it) is attributed to nobody.
   */
  replay(): void {
    if (!MailboxNonces.isWritten(this.nonce)) return;
    this.deliver(true);
  }

  /** Writes an event. False when this player cannot own the mailbox (seat taken or refused). */
  send(payload: number[]): boolean {
    if (payload.length < 2 || payload.length > SeatMailboxCodec.maxFields())
      return false;
    // Own the queued packet; later edits by the caller cannot affect the frame.
    const fields: number[] = [];
    for (const field of payload) {
      if (field === undefined) return false;
      fields.push(field);
    }
    const local = Networking.LocalPlayer;
    if (local === null) return false;
    if (!Networking.IsOwner(this.gameObject)) {
      Networking.SetOwner(local, this.gameObject);
    }
    if (!Networking.IsOwner(this.gameObject)) return false;
    this.pending.push({ fields });
    this.flush();
    return true;
  }

  private flush(): void {
    if (this.inFlight) return;
    const next = this.pending.shift();
    if (next === undefined) return;
    this.inFlight = true;
    this.payload = next.fields;
    // Wraps to 1 instead of clamping: a clamped nonce would equal the last one seen and every
    // later event would be dropped as a duplicate. 0 is the value every client starts from.
    this.nonce =
      this.nonce >= 0x7fffffffn
        ? UdonTypeConverters.toUdonInt(1)
        : UdonTypeConverters.toUdonInt(this.nonce + 1n);
    const local = Networking.LocalPlayer;
    this.writer =
      local === null ? UdonTypeConverters.toUdonInt(-1) : local.playerId;
    this.RequestSerialization();
  }

  /**
   * Losing the mailbox drops what was queued or in flight: a write the new owner overtook never
   * reaches anyone, so waiting for its OnPostSerialization would block every later send.
   */
  override OnOwnershipTransferred(_player: VRCPlayerApi): void {
    if (Networking.IsOwner(this.gameObject)) return;
    this.pending.length = 0;
    this.inFlight = false;
  }

  override OnPostSerialization(): void {
    this.inFlight = false;
    this.flush();
  }

  override OnDeserialization(): void {
    this.deliver(false);
  }

  private deliver(replaying: boolean): void {
    const adapter = this.adapter;
    if (adapter === null) return;
    const length = this.payload.length;
    const bounded = length >= 2 && length <= SeatMailboxCodec.maxFields();
    if (replaying && !bounded) return;
    const owner = Networking.GetOwner(this.gameObject);
    // Only a write made by the current owner is attributed to anyone.
    const ownerId =
      owner !== null && owner.playerId === this.writer
        ? `${owner.playerId}`
        : "";
    // Copy a bounded frame so a receiver cannot change what a later replay sees.
    // A malformed live delivery still records its nonce and is rejected as empty.
    const snapshot: number[] = bounded ? this.payload.slice() : [];
    if (replaying) {
      adapter.replayMailboxEvent(this.seat, ownerId, snapshot);
    } else {
      adapter.receiveMailbox(
        this.seat,
        this.nonce,
        this.writer,
        snapshot,
        ownerId,
      );
    }
  }
}
