/**
 * VRChatNetworkAdapterBridge
 *
 * VRChatNetworkAdapterBase を INetworkAdapter として使用するためのブリッジ。
 * StatePackingCodec を使用して SyncGameState と PackedSyncGameState を変換する。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { Time } from "@ootr/typeudon/stubs/UnityTypes";
import {
  Networking,
  Utilities,
  type VRCPlayerApi,
} from "@ootr/typeudon/stubs/VRChatTypes";
import { PublicTableV1 } from "@/application/integration/PublicTableV1";
import type { INetworkAdapter } from "@/network/adapters/INetworkAdapter";
import type {
  DelayedEventListener,
  DelayedEventName,
  EventFromSlaveListener,
  MasterChangedListener,
  PlayerJoinedListener,
  PlayerLeftListener,
  SeatNamesChangedListener,
  SyncStateChangedListener,
} from "@/network/types/NetworkAdapterListeners";
import {
  handOverEvent,
  type NetworkEvent,
  type PlayerInfo,
} from "@/network/types/NetworkEvent";
import type { SyncGameState } from "@/network/types/SyncState";
import { StateSerializer } from "@/network/utils/StateSerializer";
import type { VRChatPublicTableV1 } from "../integration/VRChatPublicTableV1";
import { MailboxRouting } from "../utils/MailboxRouting";
import { NetworkEventCodec } from "../utils/NetworkEventCodec";
import { PackedStateWire } from "../utils/PackedStateWire";
import { SeatMailboxCodec } from "../utils/SeatMailboxCodec";
import { SeatNames } from "../utils/SeatNames";
import {
  FullSyncPackingError,
  PackingError,
  StatePackingCodec,
} from "../utils/StatePackingCodec";
import type {
  PackedSyncDelta,
  PackedSyncGameState,
} from "../utils/SyncableTypes";
import type { VRChatNetworkAdapterBase } from "./VRChatNetworkAdapterBase";

// Without a pause three CPU seats act within a few frames, and nobody can follow the table.
const CPU_TURN_PAUSE_SECONDS = 0.8;

/**
 * VRChat用ネットワークアダプタブリッジ
 *
 * VRChatNetworkAdapterBase を INetworkAdapter インターフェースとしてラップし、
 * TypeScript側の既存コードと連携可能にする。
 */
@UdonBehaviour()
export class VRChatNetworkAdapterBridge
  extends TypeUdonBehaviour
  implements INetworkAdapter
{
  // Assigned in the Inspector: Udon cannot create a behaviour at runtime.
  @SerializeField
  private adapter: VRChatNetworkAdapterBase | null = null;

  @SerializeField
  private publicTable: VRChatPublicTableV1 | null = null;

  private publicTableOwner: string = "";
  private publicTableGeneration: UdonInt = UdonTypeConverters.toUdonInt(0);
  private publicTableSnapshotGeneration: UdonInt =
    UdonTypeConverters.toUdonInt(-1);
  private publicTableRevision: UdonInt = UdonTypeConverters.toUdonInt(-1);
  private publicTableSeatPids: (string | null)[] = [];
  private connected: boolean = false;
  private cachedSyncState: SyncGameState | null = null;
  private cachedAuthorityId: string = "";
  // Evidence of a successful local publication, not a remote acknowledgement.
  private localPublishedRevision: UdonInt = UdonTypeConverters.toUdonInt(-1);
  private localPublishedActionSeq: UdonInt = UdonTypeConverters.toUdonInt(-1);
  private replayOwnershipNotice = 0;
  // Only a real deserialization from the tracked owner while disconnected
  // can hydrate a cleared public table when the synced field has since rewound.
  private cachedReconnectGeneration: UdonInt = UdonTypeConverters.toUdonInt(-1);

  // Callbacks. One listener for each event, and a later registration replaces the earlier one:
  // another program (NetworkGameOrchestrator) registers them, and the compiler can hold a
  // reference that it was handed in a field but not in an array.
  private syncStateChangedListener: SyncStateChangedListener | null = null;
  private eventFromSlaveListener: EventFromSlaveListener | null = null;
  private playerJoinedListener: PlayerJoinedListener | null = null;
  private playerLeftListener: PlayerLeftListener | null = null;
  private seatNamesChangedListener: SeatNamesChangedListener | null = null;
  private masterChangedListener: MasterChangedListener | null = null;
  private delayedEventListener: DelayedEventListener | null = null;

  /** The adapter, or null after reporting that the scene does not assign one. */
  private assignedAdapter(): VRChatNetworkAdapterBase | null {
    const adapter = this.adapter;
    if (adapter === null) console.error("[MJ365] adapter is not assigned");
    return adapter;
  }

  // ===========================================================================
  // INetworkAdapter - Connection Management
  // ===========================================================================

  /** Inspector で adapter が割り当てられているか */
  hasAdapter(): boolean {
    return this.adapter != null;
  }

  connect(): void {
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    // VRChat での接続は自動的に行われるため、ここでは状態を更新するのみ
    // アダプタへ登録して、イベントをこのブリッジへ委譲させる
    adapter.setBridge(this);
    this.connected = true;
  }

  /** Whether the role can only be decided after the network settled (see the adapter). */
  waitsForNetwork(): boolean {
    const adapter = this.assignedAdapter();
    if (adapter === null) return false;
    return adapter.needsSettle();
  }

  disconnect(): void {
    this.connected = false;
    this.replayOwnershipNotice += 1;
    this.cachedSyncState = null;
    this.cachedReconnectGeneration = UdonTypeConverters.toUdonInt(-1);
    this.publicTableRevision = UdonTypeConverters.toUdonInt(-1);
    this.publicTableSeatPids = [];
    this.publicTable?.clearSnapshot();
  }

  isConnected(): boolean {
    return this.connected;
  }

  // ===========================================================================
  // INetworkAdapter - Role Management
  // ===========================================================================

  getLocalPlayerId(): string {
    const localPlayer = Networking.LocalPlayer;
    if (!localPlayer) {
      return "";
    }
    return localPlayer.playerId.toString();
  }

  isMaster(): boolean {
    const adapter = this.assignedAdapter();
    if (adapter === null) return false;
    return adapter.isAuthority();
  }

  requestMaster(): boolean {
    // VRChat では Ownership を取得することでマスターになる
    // 実際の実装は UdonSharp 側で行う
    // ここでは現在のマスター状態を返す
    return this.isMaster();
  }

  // ===========================================================================
  // INetworkAdapter - Sync State Operations
  // ===========================================================================

  serverTimeMs(): number {
    return Number(Networking.GetServerTimeInMilliseconds());
  }

  localMonotonicMs(): number {
    return Time.realtimeSinceStartupAsDouble * 1000;
  }

  /** The packed state carries no names, so every client takes them from the player list. */
  seatName(seat: UdonInt, pid: string | null, _current: string): string {
    const adapter = this.assignedAdapter();
    return SeatNames.displayName(
      Number(seat),
      pid,
      adapter === null || pid === null ? [] : adapter.getUdonPlayers(),
    );
  }

  setSyncState(state: SyncGameState): boolean {
    if (!this.isMaster()) {
      // マスター以外は同期状態を設定できない
      return false;
    }

    const packed = this.packForSync(state);
    if (packed === null) {
      // Nothing was handed to the adapter, so the synced field still holds the last good state.
      return false;
    }
    const adapter = this.assignedAdapter();
    if (adapter === null) return false;
    // Outside the `try` of `packForSync`: the adapter is another behaviour, and a native fault in
    // it ends only its own event, so a call inside a `try` would not reach the catch as in Node.
    adapter.setPackedSyncState(packed);
    adapter.RequestSerialization();
    this.cachedSyncState = state;
    this.cachedReconnectGeneration = UdonTypeConverters.toUdonInt(-1);
    this.cachedAuthorityId = adapter.getAuthorityPlayerId();
    this.localPublishedRevision = state.version;
    this.localPublishedActionSeq = state.lastActionSeq;
    this.logState(state, packed);
    this.publishSeatOwners(state);
    this.publishPublicTable(state, this.cachedAuthorityId, true);
    return true;
  }

  private observePublicTableOwner(owner: string): void {
    if (owner === this.publicTableOwner) return;
    this.publicTableOwner = owner;
    this.publicTableGeneration = UdonTypeConverters.toUdonInt(
      this.publicTableGeneration + 1n,
    );
  }

  private publishPublicTable(
    state: SyncGameState,
    owner: string,
    observed: boolean,
  ): void {
    const table = this.publicTable;
    // The adapter retains this bridge after disconnect. Delayed deliveries and
    // forced reads must not repopulate the cleared local API until reconnect.
    if (!this.connected || table === null) return;
    this.observePublicTableOwner(owner);
    if (
      this.publicTableSnapshotGeneration === this.publicTableGeneration &&
      state.version <= this.publicTableRevision
    )
      return;
    this.publicTableSnapshotGeneration = this.publicTableGeneration;
    this.publicTableRevision = state.version;
    // Keep the binding private to the bridge. A same-revision game reread
    // must never decide which roster names the public table is allowed to refresh.
    const pids: (string | null)[] = [];
    for (const slot of state.slots) pids.push(slot.pid);
    this.publicTableSeatPids = pids;
    table.acceptSnapshot(
      PublicTableV1.project(state),
      this.publicTableGeneration,
      // Two unknown owner lookups cannot establish same-owner continuity.
      observed && owner !== "",
    );
  }

  private canRefreshPublicTable(owner: string): boolean {
    // The same player can regain ownership without publishing in between.
    // A reread or roster update must not credit the retained state anew.
    return (
      owner === this.publicTableOwner &&
      this.publicTableSnapshotGeneration === this.publicTableGeneration
    );
  }

  /** One line per accepted state, so the logs of several clients can be compared. */
  private logState(state: SyncGameState, packed: PackedSyncGameState): void {
    console.log(
      `[MJ365] STATE pid=${this.getLocalPlayerId()} owner=${this.cachedAuthorityId} v=${state.version} phase=${state.phase} digest=${PackedStateWire.digest(packed)}`,
    );
  }

  /** Tells the seat mailboxes who may own them, from the state every client holds. */
  private publishSeatOwners(state: SyncGameState): void {
    const owners: string[] = ["", "", "", ""];
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    for (let i = 0; i < state.slots.length && i < 4; i += 1) {
      owners[i] = state.slots[i]?.pid ?? "";
    }
    adapter.setSeatOwners(
      owners[0] ?? "",
      owners[1] ?? "",
      owners[2] ?? "",
      owners[3] ?? "",
      this.cachedAuthorityId,
    );
  }

  /** The packed state, or null (after logging and showing a message) when it cannot be packed. */
  private packForSync(state: SyncGameState): PackedSyncGameState | null {
    // Read before the `try`: the adapter is another behaviour, whose native fault would end only
    // its own event, so a call inside a `try` could not reach the catch as it does in Node.
    const adapter = this.assignedAdapter();
    if (adapter === null) return null;
    const players = adapter.getUdonPlayers();
    let failure = "";
    try {
      const packed = StatePackingCodec.packGameState(state);
      this.fillSeatNames(state, players);
      return packed;
    } catch (error) {
      // typeudon reads `error.message` only after a check against one class, so the
      // two classes are not joined with `||`.
      if (error instanceof PackingError) {
        failure = error.message;
      } else if (error instanceof FullSyncPackingError) {
        failure = error.message;
      } else {
        throw error;
      }
    }
    console.error(`[MJ365] PACK-FAIL ${failure}`);
    adapter.showFailure(`Cannot publish the table state: ${failure}`);
    return null;
  }

  /**
   * Nothing is sent: a synced variable already reaches every client, so asking for a state only
   * re-reads the local copy and applies it when it is newer than the cached one.
   */
  requestSync(): void {
    this.applySyncedState(true);
  }

  hasSyncState(): boolean {
    if (this.cachedSyncState) return true;
    const adapter = this.assignedAdapter();
    if (adapter === null) return false;
    return adapter.getPackedSyncState().length > 0;
  }

  getSyncState(): SyncGameState | null {
    const state = this.readCachedState();
    return state === null ? null : StateSerializer.cloneSyncGameState(state);
  }

  private readCachedState(): SyncGameState | null {
    if (this.cachedSyncState) {
      return this.cachedSyncState;
    }

    const adapter = this.assignedAdapter();
    if (adapter === null) return null;
    const packed = adapter.getPackedSyncState();
    if (packed.length === 0) {
      return null;
    }

    const players = adapter.getUdonPlayers();
    try {
      const unpacked = StatePackingCodec.unpackGameState(packed);
      this.fillSeatNames(unpacked, players);
      this.cachedSyncState = unpacked;
      return this.cachedSyncState;
    } catch (_error) {
      return null;
    }
  }

  /** Replaces the listener registered before; only one is called. */
  onSyncStateChanged(listener: SyncStateChangedListener): void {
    this.syncStateChangedListener = listener;
  }

  /** Replaces the listener registered before; only one is called. */
  onSeatNamesChanged(listener: SeatNamesChangedListener): void {
    this.seatNamesChangedListener = listener;
  }

  // ===========================================================================
  // INetworkAdapter - Event Communication
  // ===========================================================================

  sendEventToMaster(event: NetworkEvent): void {
    if (this.isMaster()) {
      // 自分がマスターの場合は直接処理
      this.handleNetworkEvent(
        this.getLocalPlayerId(),
        NetworkEventCodec.pack(event),
      );
      return;
    }

    // The event goes through the mailbox of this player's seat (a join: the requested seat).
    const localPlayerId = this.getLocalPlayerId();
    const seat = MailboxRouting.seatFor(
      this.cachedSyncState,
      localPlayerId,
      event,
    );
    if (seat < 0n) {
      console.warn(`[MJ365] DROP no mailbox seat for ${event.type}`);
      return;
    }
    const payload = SeatMailboxCodec.encode(
      MailboxRouting.withSeat(event, seat),
    );
    if (payload === null) {
      console.warn(
        `[MJ365] DROP invalid mailbox command seat=${seat} type=${event.type}`,
      );
      return;
    }
    // Outside any `try`: the adapter is another behaviour.
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const sent = adapter.sendSeatEvent(seat, payload);
    if (!sent) {
      console.warn(`[MJ365] SEND-FAIL seat=${seat} type=${event.type}`);
      return;
    }
    console.log(`[MJ365] SEND seat=${seat} type=${event.type}`);
  }

  /** Replaces the listener registered before; only one is called. */
  onEventFromSlave(listener: EventFromSlaveListener): void {
    this.eventFromSlaveListener = listener;
  }

  // ===========================================================================
  // INetworkAdapter - Player Management
  // ===========================================================================

  getConnectedPlayers(): PlayerInfo[] {
    const adapter = this.assignedAdapter();
    if (adapter === null) return [];
    const players = adapter.getUdonPlayers();
    const state = this.readCachedState();

    const result: PlayerInfo[] = [];
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      if (!player) continue;
      // スロットインデックスを検索
      let slotIndex: UdonInt | null = null;
      if (state) {
        const pid = player.playerId.toString();
        let idx = -1;
        for (let i = 0; i < state.slots.length; i += 1) {
          if (state.slots[i]?.pid === pid) {
            idx = i;
            break;
          }
        }
        if (idx !== -1) {
          slotIndex = UdonTypeConverters.toUdonInt(idx);
        }
      }

      result.push({
        id: player.playerId.toString(),
        name: player.displayName ?? "",
        isMaster: player.isMaster,
        slotIndex,
      });
    }
    return result;
  }

  getConnectedPlayerIds(): string[] {
    const adapter = this.assignedAdapter();
    if (adapter === null) return [];
    const players = adapter.getUdonPlayers();
    const ids: string[] = [];
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      if (!Utilities.IsValid(player)) continue;
      ids.push(player.playerId.toString());
    }
    return ids;
  }

  getMasterPlayerId(): string {
    const adapter = this.assignedAdapter();
    if (adapter === null) return "";
    return adapter.getAuthorityPlayerId();
  }

  /** Replaces the listener registered before; only one is called. */
  onPlayerJoined(listener: PlayerJoinedListener): void {
    this.playerJoinedListener = listener;
  }

  /** Replaces the listener registered before; only one is called. */
  onPlayerLeft(listener: PlayerLeftListener): void {
    this.playerLeftListener = listener;
  }

  /** Replaces the listener registered before; only one is called. */
  onMasterChanged(listener: MasterChangedListener): void {
    this.masterChangedListener = listener;
  }

  // ===========================================================================
  // INetworkAdapter - Delayed Events
  // ===========================================================================

  scheduleDelayedEvent(name: DelayedEventName, paced: boolean): void {
    if (name === "ProcessNextTurn" && paced) {
      this.SendCustomEventDelayedSeconds(
        "HandleDelayedProcessNextTurn",
        UdonTypeConverters.toUdonFloat(CPU_TURN_PAUSE_SECONDS),
      );
    } else if (name === "ProcessNextTurn") {
      this.SendCustomEventDelayedFrames(
        "HandleDelayedProcessNextTurn",
        UdonTypeConverters.toUdonInt(1),
      );
    } else {
      this.SendCustomEventDelayedFrames(
        "HandleDelayedStartPlayingPhase",
        UdonTypeConverters.toUdonInt(1),
      );
    }
  }

  /** Replaces the listener registered before; only one is called. */
  onDelayedEvent(listener: DelayedEventListener): void {
    this.delayedEventListener = listener;
  }

  // ===========================================================================
  // Public Handlers (called from UdonSharp)
  // ===========================================================================

  HandleDeserialization(): void {
    this._handleDeserialization();
  }

  HandlePlayerLeft(): void {
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const leftId = adapter.getLastLeftPlayerId();
    console.log(`[MJ365] LEFT pid=${leftId}`);
    this.notifyPlayerLeft(leftId);
  }

  HandleOwnershipTransferred(): void {
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const newMasterId = adapter.getLastTransferredPlayerId();
    this._handleOwnershipTransferred(newMasterId);
  }

  HandlePlayerJoined(): void {
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    this.notifyPlayerJoined(adapter.getLastJoinedPlayerId());
  }

  HandleDelayedProcessNextTurn(): void {
    this.notifyDelayedEvent("ProcessNextTurn");
  }

  HandleDelayedStartPlayingPhase(): void {
    this.notifyDelayedEvent("StartPlayingPhase");
  }

  private notifyDelayedEvent(name: DelayedEventName): void {
    this.delayedEventListener?.onDelayedEvent(name);
  }

  /**
   * ネットワークイベントを処理する（UdonSharpから呼び出し）
   *
   * @param senderId - 送信元プレイヤーID
   * @param packedEvent - NetworkEventCodec でパックされたイベント
   */
  handleNetworkEvent(senderId: string, packedEvent: bigint[]): void {
    // unpack never throws: every event fits in the first 64-bit word, and a shorter
    // payload returns null.
    const event = NetworkEventCodec.unpack(packedEvent);
    if (event === null) {
      console.error("Failed to parse network event");
      return;
    }
    this.eventFromSlaveListener?.onEventFromSlave(
      handOverEvent(event),
      senderId,
    );
  }

  /**
   * An event that arrived in a seat mailbox (called by the adapter on the authority).
   * `senderId` is the owner of the mailbox, which the sender cannot choose.
   */
  handleSeatEvent(senderId: string, seat: UdonInt, payload: number[]): void {
    const event = SeatMailboxCodec.decode(payload);
    if (event === null) {
      console.log(`[MJ365] RECV seat=${seat} from=${senderId} accepted=false`);
      return;
    }
    this.deliverSeatEvent(senderId, seat, event);
  }

  private deliverSeatEvent(
    senderId: string,
    seat: UdonInt,
    event: NetworkEvent,
  ): void {
    // A join names its seat on the wire; it must be the mailbox it came in, so one player cannot
    // ask for another seat through a mailbox they own.
    if (
      event.type === "joinRequest" &&
      (event.slotIndex === undefined || event.slotIndex !== seat)
    ) {
      console.log(`[MJ365] RECV seat=${seat} from=${senderId} accepted=false`);
      return;
    }
    console.log(`[MJ365] RECV seat=${seat} from=${senderId} accepted=true`);
    this.eventFromSlaveListener?.onEventFromSlave(
      handOverEvent(event),
      senderId,
    );
    if (event.type === "joinRequest") {
      const state = this.cachedSyncState;
      const slot = state === null ? undefined : state.slots[Number(seat)];
      if (slot === undefined || slot.pid !== senderId) {
        // The join was refused: take the mailbox back so the sender cannot keep writing to it.
        this.assignedAdapter()?.reclaimMailbox(seat);
      }
    }
  }

  /**
   * 新しい権威になった直後の引き継ぎ。席の持ち主でない人が持つ郵便受けを取り戻し、
   * 旧権威が処理したか分からないイベントをやり直す。
   */
  replayPendingEvents(): void {
    const state = this.cachedSyncState;
    if (state === null) return;
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const owner = adapter.getAuthorityPlayerId();
    const ownershipNotice = this.replayOwnershipNotice;
    const owners: string[] = ["", "", "", ""];
    for (let i = 0; i < state.slots.length && i < 4; i += 1) {
      owners[i] = state.slots[i]?.pid ?? "";
    }
    adapter.reclaimStrayMailboxes(
      owners[0] ?? "",
      owners[1] ?? "",
      owners[2] ?? "",
      owners[3] ?? "",
    );
    let previousVersion = state.version;
    let previousSequence = state.lastActionSeq;
    const limit = Math.max(1, Math.min(state.slots.length, 4));
    for (let pass = 0; pass < limit; pass += 1) {
      const previousLocalPublication = this.localPublishedRevision;
      adapter.replayMailboxes();
      const installed = this.cachedSyncState;
      // Seat-index order need not match response order. Only a real action
      // publication during this pass can make an earlier mailbox relevant.
      if (
        installed === null ||
        installed.phase !== "playing" ||
        installed.pending === null ||
        this.localPublishedRevision === previousLocalPublication ||
        installed.version !== this.localPublishedRevision ||
        installed.lastActionSeq !== this.localPublishedActionSeq ||
        installed.version <= previousVersion ||
        installed.lastActionSeq <= previousSequence ||
        !this.connected ||
        this.replayOwnershipNotice !== ownershipNotice ||
        owner === "" ||
        this.cachedAuthorityId !== owner ||
        adapter.getAuthorityPlayerId() !== owner ||
        !this.isMaster()
      )
        return;
      previousVersion = installed.version;
      previousSequence = installed.lastActionSeq;
    }
  }

  /**
   * A mailbox event the old authority may not have processed. Only actions that carry a sequence
   * number above the state's are replayed: the normal validation applies them once. Joins, leaves
   * and starts have no sequence number; the player presses again.
   */
  replaySeatEvent(senderId: string, seat: UdonInt, payload: number[]): void {
    const state = this.cachedSyncState;
    if (state === null) return;
    const event = SeatMailboxCodec.decode(payload);
    if (event === null || event.seq === undefined) return;
    if (event.seq <= state.lastActionSeq) return;
    console.log(`[MJ365] REPLAY seat=${seat} seq=${event.seq}`);
    this.deliverSeatEvent(senderId, seat, event);
  }

  /**
   * 差分同期を処理する（UdonSharpから呼び出し）
   *
   * @param packedDelta - パックされた差分データ
   */
  handleSyncDelta(_packedDelta: PackedSyncDelta): void {
    // Delta sync is disabled in Udon build to reduce heap usage.
    // Request full sync instead.
    this.requestSync();
  }

  /**
   * プレイヤー参加を通知する（UdonSharpから呼び出し）
   *
   * @param playerId - 参加したプレイヤーID
   */
  notifyPlayerJoined(playerId: string): void {
    this.refreshSeatNames();
    this.playerJoinedListener?.onPlayerJoined(playerId);
  }

  /**
   * プレイヤー離脱を通知する（UdonSharpから呼び出し）
   *
   * @param playerId - 離脱したプレイヤーID
   */
  notifyPlayerLeft(playerId: string): void {
    this.playerLeftListener?.onPlayerLeft(playerId);
  }

  // ===========================================================================
  // Private Handlers
  // ===========================================================================

  /** packed state に載らない席名を、全クライアントで同じ規則で補う */
  private fillSeatNames(
    state: SyncGameState,
    players: (VRCPlayerApi | null)[],
  ): void {
    SeatNames.fill(state.slots, players);
  }

  /**
   * 状態を受け取った後に名簿へ載ったプレイヤーの名前を席へ反映する
   *
   * 状態のバージョンは進まず SyncStateChangedListener は呼ばれない。呼ぶと
   * 手番の入力要求がやり直されるため、名前専用のリスナーで知らせる。
   */
  private refreshSeatNames(): void {
    const state = this.cachedSyncState;
    if (state === null) {
      return;
    }
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const players = adapter.getUdonPlayers();
    this.refreshPublicSeatNames(players);
    const next = StateSerializer.forkTransition(state);
    this.fillSeatNames(next, players);
    let changed = false;
    for (let i = 0; i < state.slots.length; i += 1) {
      if (next.slots[i]?.name !== state.slots[i]?.name) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      return;
    }
    this.cachedSyncState = next;
    this.seatNamesChangedListener?.onSeatNamesChanged(
      StateSerializer.handOverSyncGameState(next),
    );
  }

  private refreshPublicSeatNames(players: (VRCPlayerApi | null)[]): void {
    const table = this.publicTable;
    if (!this.connected || table === null) return;
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    if (
      // A cache-filling getSyncState followed by a same-revision forced
      // baseline does not establish the game cache's authority. Check the
      // current owner against the public binding without rebasing either.
      !this.canRefreshPublicTable(adapter.getAuthorityPlayerId())
    )
      return;
    const pids = this.publicTableSeatPids;
    const names: string[] = [];
    for (let seat = 0; seat < pids.length; seat += 1) {
      const pid = pids[seat];
      // A missing binding is not a CPU seat. Do not publish a partial refresh.
      if (pid === undefined) return;
      names.push(SeatNames.displayName(seat, pid, players));
    }
    table.acceptSeatNames(names, this.publicTableGeneration);
  }

  /**
   * デシリアライゼーション完了時の処理
   */
  private _handleDeserialization(): void {
    this.applySyncedState(false);
  }

  /**
   * Reads the synced field and applies it. A value that arrived before `connect` reached no
   * bridge (the adapter drops deserializations while it has none); the field still holds it, and
   * the game start asks for it with `requestSync`. `force` hands an already cached state to the listeners
   * again: a listener that registers after the state arrived (the game starts once the network
   * has settled) would otherwise never see it.
   */
  private applySyncedState(force: boolean): void {
    const adapter = this.assignedAdapter();
    if (adapter === null) return;
    const packed = adapter.getPackedSyncState();
    if (packed.length === 0) {
      return;
    }

    const players = adapter.getUdonPlayers();
    let state: ReturnType<typeof StatePackingCodec.unpackGameState>;
    try {
      state = StatePackingCodec.unpackGameState(packed);
      this.fillSeatNames(state, players);
    } catch (_error) {
      console.error("Failed to handle deserialization");
      return;
    }

    // A state is stale when its version is not newer, unless a different authority published it:
    // an authority promoted from an older state restarts below the version the others hold, and
    // the others must still follow it. Only a state that just arrived can be that. Re-reading the
    // local copy (`force`) after the owner changed shows the old authority's last state; it is
    // handed to the listeners again when it is the cached version, but never credited to the new
    // owner, which would make the new owner's own, lower-version states look stale.
    const authorityId = adapter.getAuthorityPlayerId();
    const cached = this.cachedSyncState;
    if (cached !== null) {
      if (force) {
        if (state.version < cached.version) {
          // Never redeliver gameplay state or round events through this
          // baseline. A repeated owner ID alone does not prove continuity.
          if (
            this.publicTable?.hasSnapshot() === false &&
            authorityId === this.cachedAuthorityId &&
            authorityId === this.publicTableOwner &&
            this.cachedReconnectGeneration === this.publicTableGeneration
          ) {
            this.publishPublicTable(cached, authorityId, false);
          }
          return;
        }
      } else if (
        state.version <= cached.version &&
        authorityId === this.cachedAuthorityId
      ) {
        return;
      }
    }
    const sameAsCached =
      force && cached !== null && cached.version === state.version;
    this.cachedSyncState = state;
    this.cachedReconnectGeneration =
      !force &&
      !this.connected &&
      authorityId !== "" &&
      authorityId === this.publicTableOwner
        ? this.publicTableGeneration
        : UdonTypeConverters.toUdonInt(-1);
    if (!sameAsCached) {
      this.cachedAuthorityId = authorityId;
      this.logState(state, packed);
    }
    this.publishSeatOwners(state);
    // Same-revision forced reads redeliver the game state to late listeners,
    // but cannot replace an accepted public snapshot. That path may reread a
    // duplicate publication or the old owner's retained field. Genuine roster
    // updates have their own path; a cleared table still needs a baseline.
    if (!sameAsCached || this.publicTable?.hasSnapshot() === false) {
      this.publishPublicTable(state, authorityId, !force);
    }

    // The listeners run outside the try: a fault in a listener ends the event on Udon and
    // cannot be caught there, so the listener errors propagate here as well.
    this.syncStateChangedListener?.onSyncStateChanged(
      StateSerializer.handOverSyncGameState(state),
    );
  }

  /**
   * オーナーシップ転送時の処理
   */
  private _handleOwnershipTransferred(newMasterId: string): void {
    this.replayOwnershipNotice += 1;
    if (this.publicTable !== null) this.observePublicTableOwner(newMasterId);
    console.log(
      `[MJ365] OWNER old=${this.cachedAuthorityId} new=${newMasterId}`,
    );
    console.log(
      `[MJ365] ROLE pid=${this.getLocalPlayerId()} role=${this.isMaster() ? "authority" : "slave"} reason=ownership`,
    );
    this.masterChangedListener?.onMasterChanged(newMasterId);
  }
}
