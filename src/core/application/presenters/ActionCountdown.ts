import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { ActionDeadline } from "../../network/logic/ActionDeadline";
import { DiscardResponseWindow } from "../../network/logic/DiscardResponseWindow";
import type { SyncGameState } from "../../network/types/SyncState";

/** Retain only the local prompt, not the table, hands or receipt time. */
export class ActionCountdown {
  version: UdonInt | null = null;
  private isCall = false;
  startMs = 0;
  private displayed = -1;
  private english = false;

  bind(state: SyncGameState, localSeat: UdonInt | null): void {
    this.version = null;
    this.displayed = -1;
    if (
      state.phase !== "playing" ||
      ActionDeadline.budgetMs(state) === 0 ||
      localSeat === null
    )
      return;
    if (state.pending === null) {
      if (state.current !== localSeat) return;
    } else {
      const response = DiscardResponseWindow.active(state);
      if (response === null || response.seat !== localSeat) return;
    }
    this.version = state.version;
    this.isCall = state.pending !== null;
    this.startMs = Number(state.turnStartTime);
  }

  /** Null leaves the existing label alone; the empty string explicitly clears it. */
  update(
    remainingMs: number,
    english: boolean,
    sampleMayRecover: boolean = false,
  ): string | null {
    if (remainingMs < 0 || this.version === null) {
      // A missing sample hides stale text, but doesn't retire a clock which the
      // same local authority still attests to for this exact prompt.
      if (!sampleMayRecover) this.version = null;
      this.displayed = -1;
      return "";
    }
    const seconds = Math.ceil(remainingMs / 1000);
    if (this.displayed === seconds && this.english === english) return null;
    this.displayed = seconds;
    this.english = english;
    const warning = seconds <= 3 ? "! " : "";
    if (english)
      return `${warning}${this.isCall ? "Call" : "Turn"}: ${seconds}s`;
    return `${warning}${this.isCall ? "応答" : "手番"}: 残り${seconds}秒`;
  }
}
