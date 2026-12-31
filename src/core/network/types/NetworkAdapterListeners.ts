import type { NetworkEvent } from "./NetworkEvent";
import type { SyncGameState } from "./SyncState";

export class SyncStateChangedListener {
  onSyncStateChanged(_state: SyncGameState): void {}
}

/**
 * マスター／スレーブのマネージャーが、自分の状態が変わったことを呼び出し側へ伝えるリスナー。
 *
 * アダプタから届く SyncStateChangedListener とは別の基底クラスにしてある。
 * Orchestrator はアダプタから届いた同期状態を現在のマネージャーへ渡し、マネージャーは
 * その結果をこのリスナーで Orchestrator へ返す。同じ型で保持すると、マネージャーの
 * 通知先にアダプタ用リスナーが含まれる経路が静的に残り、Behaviour 間の呼び出しの
 * 循環として拒否される。
 */
export class ManagerStateChangedListener {
  onSyncStateChanged(_state: SyncGameState): void {}
}

/**
 * ゲーム状態の変化を NetworkGameOrchestrator の利用者へ伝えるリスナー。
 *
 * SyncStateChangedListener とは別の基底クラスにしてある。Orchestrator 自身が
 * アダプタへ渡す内部リスナーも SyncStateChangedListener を継承するため、同じ型で
 * 保持すると、外部通知の呼び出し先に内部リスナーが含まれる経路が静的に残り、
 * Behaviour 間の呼び出しの循環として拒否される。
 */
export class NetworkGameStateListener {
  onNetworkGameStateChanged(_state: SyncGameState): void {}

  /**
   * 席名だけが更新された。状態のバージョンは進まず、手番の入力要求もやり直されない。
   * 席名を表示する盤面外の UI（ロビーなど）が描き直すために使う。
   */
  onNetworkSeatNamesChanged(_state: SyncGameState): void {}
}

/**
 * 席名だけが変わったことを伝えるリスナー。
 *
 * SyncStateChangedListener は受け取る側が手番の入力要求をやり直すため、
 * 名簿の遅れを埋めるだけの更新には使えない。
 */
export class SeatNamesChangedListener {
  onSeatNamesChanged(_state: SyncGameState): void {}
}

export class EventFromSlaveListener {
  onEventFromSlave(_event: NetworkEvent, _playerId: string): void {}
}

export class PlayerJoinedListener {
  onPlayerJoined(_playerId: string): void {}
}

export class PlayerLeftListener {
  onPlayerLeft(_playerId: string): void {}
}

export class MasterChangedListener {
  onMasterChanged(_newMasterId: string): void {}
}

/**
 * 遅延イベント名。Udon の SendCustomEventDelayed* は公開イベント名で
 * 呼び出し先を指定するため、コールバックではなく名前で表す。
 */
export type DelayedEventName = "ProcessNextTurn" | "StartPlayingPhase";

export class DelayedEventListener {
  onDelayedEvent(_name: DelayedEventName): void {}
}
