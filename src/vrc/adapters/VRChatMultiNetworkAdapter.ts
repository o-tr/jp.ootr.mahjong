/**
 * VRChatMultiNetworkAdapter
 *
 * The network adapter for a world with several real clients.
 *
 * - The state object is this behaviour's own GameObject. Whoever owns it is the authority.
 *   Nobody calls `SetOwner` on it and `OnOwnershipRequest` refuses, so the owner only changes when
 *   VRChat reassigns it.
 * - The packed state is the synced array `packedHalves`: each element is one unsigned 32-bit half
 *   of a 64-bit word, low half first.
 * - Events from seated clients reach the authority through the four SeatMailbox objects.
 */

import {
  SerializeField,
  UdonBehaviour,
  UdonSynced,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { Time } from "@ootr/typeudon/stubs/UnityTypes";
import { Networking, VRCPlayerApi } from "@ootr/typeudon/stubs/VRChatTypes";
import type { SeatMailbox } from "../implementations/SeatMailbox";
import { MailboxNonces } from "../utils/MailboxNonces";
import type { PackedSyncGameState } from "../utils/SyncableTypes";
import { VRChatNetworkAdapterBase } from "./VRChatNetworkAdapterBase";

@UdonBehaviour({ syncMode: "Manual" })
export class VRChatMultiNetworkAdapter extends VRChatNetworkAdapterBase {
  @UdonSynced()
  private packedHalves: number[] = [];

  // One field per seat: TypeUdon does not accept assignment to an array element.
  @SerializeField
  private mailbox0: SeatMailbox | null = null;

  @SerializeField
  private mailbox1: SeatMailbox | null = null;

  @SerializeField
  private mailbox2: SeatMailbox | null = null;

  @SerializeField
  private mailbox3: SeatMailbox | null = null;

  private readonly nonces = new MailboxNonces(UdonTypeConverters.toUdonInt(4));

  // Start-up evidence for late joins: what this
  // client knew inside `Start` and when its first values arrived. Times are milliseconds since the
  // client started; each event is logged once.
  private startMs = -1;
  private firstValueLogged = false;
  private firstDeserializationLogged = false;

  private nowMs(): UdonInt {
    return UdonTypeConverters.toUdonInt(
      Math.floor(Time.realtimeSinceStartup * 1000),
    );
  }

  private localPid(): string {
    const local = Networking.LocalPlayer;
    return local === null ? "" : local.playerId.toString();
  }

  Start(): void {
    this.startMs = Number(this.nowMs());
    const local = Networking.LocalPlayer;
    const isMaster = local !== null && local.isMaster;
    console.log(
      `[MJ365] BOOT pid=${this.localPid()} ev=start t=${this.startMs} isOwner=${Networking.IsOwner(this.gameObject)} owner=${this.getAuthorityPlayerId()} isMaster=${isMaster} players=${VRCPlayerApi.GetPlayerCount()} halves=${this.packedHalves.length}`,
    );
  }

  override OnDeserialization(): void {
    const first = !this.firstDeserializationLogged;
    const firstValue = !this.firstValueLogged && this.packedHalves.length > 0;
    if (first || firstValue) {
      this.firstDeserializationLogged = true;
      if (firstValue) this.firstValueLogged = true;
      const now = Number(this.nowMs());
      const event = firstValue ? "first-values" : "first-deserialization";
      const startRan = this.startMs >= 0;
      console.log(
        `[MJ365] BOOT pid=${this.localPid()} ev=${event} t=${now} sinceStart=${startRan ? now - this.startMs : -1} startRan=${startRan} isOwner=${Networking.IsOwner(this.gameObject)} halves=${this.packedHalves.length}`,
      );
    }
    super.OnDeserialization();
  }

  override isAuthority(): boolean {
    return Networking.IsOwner(this.gameObject);
  }

  override needsSettle(): boolean {
    return true;
  }

  override getAuthorityPlayerId(): string {
    const owner = Networking.GetOwner(this.gameObject);
    return owner === null ? "" : `${owner.playerId}`;
  }

  override OnOwnershipRequest(
    requestingPlayer: VRCPlayerApi,
    requestedOwner: VRCPlayerApi,
  ): boolean {
    console.log(
      `[MJ365] OWNREQ obj=state local=${this.localPid()} requester=${requestingPlayer.playerId} newOwner=${requestedOwner.playerId} answer=false`,
    );
    return false;
  }

  override setPackedSyncState(packed: PackedSyncGameState): void {
    // Build the whole array first and assign the field once.
    const halves: number[] = [];
    for (const half of packed) {
      if (half === undefined) throw new Error("Packed state must be dense");
      halves.push(half);
    }
    this.packedHalves = halves;
  }

  override getPackedSyncState(): PackedSyncGameState {
    // Copied into an array allocated here: the compiler leaves a method out of the program's
    // exports when it cannot prove that the array it returns is fresh (as the solo adapter does
    // when it builds its result locally).
    const result: PackedSyncGameState = [];
    for (const half of this.packedHalves) {
      if (half === undefined) throw new Error("Packed state must be dense");
      result.push(half);
    }
    return result;
  }

  override OnPostSerialization(): void {
    console.log(`[MJ365] SERIALIZED halves=${this.packedHalves.length}`);
  }

  override sendSeatEvent(seat: UdonInt, payload: number[]): boolean {
    const mailbox = this.mailboxOf(Number(seat));
    if (mailbox === null) return false;
    return mailbox.send(payload);
  }

  override setSeatOwners(
    seat0: string,
    seat1: string,
    seat2: string,
    seat3: string,
    authorityId: string,
  ): void {
    if (this.mailbox0 !== null) this.mailbox0.setOwners(seat0, authorityId);
    if (this.mailbox1 !== null) this.mailbox1.setOwners(seat1, authorityId);
    if (this.mailbox2 !== null) this.mailbox2.setOwners(seat2, authorityId);
    if (this.mailbox3 !== null) this.mailbox3.setOwners(seat3, authorityId);
  }

  override reclaimMailbox(seat: UdonInt): void {
    const mailbox = this.mailboxOf(Number(seat));
    if (mailbox !== null) mailbox.reclaim();
  }

  override reclaimStrayMailboxes(
    seat0: string,
    seat1: string,
    seat2: string,
    seat3: string,
  ): void {
    this.reclaimIfStray(this.mailbox0, seat0);
    this.reclaimIfStray(this.mailbox1, seat1);
    this.reclaimIfStray(this.mailbox2, seat2);
    this.reclaimIfStray(this.mailbox3, seat3);
  }

  /** A seated player's mailbox belongs to that player; a CPU seat's to the authority. */
  private reclaimIfStray(
    mailbox: SeatMailbox | null,
    seatPlayerId: string,
  ): void {
    if (mailbox === null) return;
    const wanted =
      seatPlayerId === "" ? this.getAuthorityPlayerId() : seatPlayerId;
    if (mailbox.ownerId() === wanted) return;
    mailbox.reclaim();
  }

  override replayMailboxes(): void {
    if (this.mailbox0 !== null) this.mailbox0.replay();
    if (this.mailbox1 !== null) this.mailbox1.replay();
    if (this.mailbox2 !== null) this.mailbox2.replay();
    if (this.mailbox3 !== null) this.mailbox3.replay();
  }

  /** Called by a mailbox on the authority when it replays its last event. */
  replayMailboxEvent(seat: UdonInt, ownerId: string, payload: number[]): void {
    const bridge = this.bridge;
    if (bridge === null || !this.isAuthority()) return;
    if (ownerId === "") return;
    bridge.replaySeatEvent(ownerId, seat, payload);
  }

  /**
   * Called by a mailbox on every client when it deserializes. Every client keeps the nonce; only
   * the authority delivers the event, attributed to the mailbox's owner.
   */
  receiveMailbox(
    seat: UdonInt,
    nonce: UdonInt,
    writer: UdonInt,
    payload: number[],
    ownerId: string,
  ): void {
    if (seat < 0n || seat > 3n) return;
    if (!this.nonces.isNew(seat, nonce, writer)) return;
    const bridge = this.bridge;
    if (bridge === null || !this.isAuthority()) return;
    if (ownerId === "") {
      console.log(`[MJ365] RECV seat=${seat} nonce=${nonce} accepted=false`);
      return;
    }
    bridge.handleSeatEvent(ownerId, seat, payload);
  }

  private mailboxOf(seat: number): SeatMailbox | null {
    if (seat === 0) return this.mailbox0;
    if (seat === 1) return this.mailbox1;
    if (seat === 2) return this.mailbox2;
    if (seat === 3) return this.mailbox3;
    return null;
  }
}
