import { Utilities, type VRCPlayerApi } from "@ootr/typeudon/stubs/VRChatTypes";
import type { SyncPlayerSlot } from "@/network/types/SyncState";

/**
 * packed state は名前を運ばないため、受信側が pid から名前を補う。
 * 全クライアントで同じ名前になるよう、CPU 席と退出済みプレイヤーの
 * ラベルもここで決める。
 */
export class SeatNames {
  /** 各席の name を補完する。name は同期されないため破壊的に書き換えてよい */
  static fill(slots: SyncPlayerSlot[], players: (VRCPlayerApi | null)[]): void {
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      if (slot === undefined) continue;
      slot.name = SeatNames.displayName(i, slot.pid, players);
    }
  }

  static displayName(
    seat: number,
    pid: string | null,
    players: (VRCPlayerApi | null)[],
  ): string {
    if (pid === null) return `CPU-${seat + 1}`;
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      // An invalid departing-player reference can fault even when non-null.
      if (Utilities.IsValid(player) && player.playerId.toString() === pid) {
        const name = player.displayName;
        if (name !== null && name !== "") return name;
      }
    }
    // A missing roster label can reach the public API. Use a seat, not an ID.
    return `P${seat}`;
  }
}
