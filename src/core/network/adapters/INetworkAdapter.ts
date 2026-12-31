/**
 * ネットワークアダプタの抽象インターフェース
 *
 * VRChatのUdonSharpネットワーク基盤を抽象化し、
 * テスト用のLocalNetworkAdapterと本番用のUdonNetworkAdapterを
 * 共通のインターフェースで扱えるようにする。
 *
 * Udon基盤の前提:
 * - 同期変数（UdonSynced）はマスターのみが更新可能
 * - SendCustomNetworkEventは返り値を取ることができない
 * - マスター移行はUdonシステムが自動的に処理
 */

import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type {
  DelayedEventListener,
  DelayedEventName,
  EventFromSlaveListener,
  MasterChangedListener,
  PlayerJoinedListener,
  PlayerLeftListener,
  SeatNamesChangedListener,
  SyncStateChangedListener,
} from "../types/NetworkAdapterListeners";
import type { NetworkEvent, PlayerInfo } from "../types/NetworkEvent";
import type { SyncGameState } from "../types/SyncState";

/**
 * ネットワークアダプタインターフェース
 *
 * ネットワーク接続、ロール管理、同期変数操作、イベント送受信を抽象化する。
 *
 * リスナーはイベントごとに1つだけ、1回だけ登録する。呼ばれると約束するのは最後に
 * 登録したものだけで、それより前のものも呼ぶかどうかは実装による。接続し直しても
 * 登録は残る。
 */
export type INetworkAdapter = {
  // --- 接続管理 ---

  /**
   * ネットワークに接続する
   *
   * @returns 接続完了を表す同期処理
   */
  connect(): void;

  /**
   * ネットワークから切断する
   */
  disconnect(): void;

  /**
   * 現在接続中かどうかを返す
   *
   * @returns 接続中なら true
   */
  isConnected(): boolean;

  // --- ロール管理 ---

  /**
   * ローカルプレイヤーのIDを取得する
   *
   * @returns ローカルプレイヤーの一意識別子
   */
  getLocalPlayerId(): string;

  /**
   * 自分がマスターかどうかを返す
   *
   * @returns マスターなら true
   */
  isMaster(): boolean;

  /**
   * マスター権限をリクエストする
   *
   * Udon基盤では通常自動的にマスターが決定されるが、
   * テスト用途で明示的にマスターを指定する場合に使用する。
   *
   * @returns マスター昇格に成功したら true
   */
  requestMaster(): boolean;

  /** Process-local monotonic milliseconds for retry cadence; never compare with peer or wall time. */
  localMonotonicMs(): number;
  /** Signed 32-bit milliseconds shared by all peers in this instance. */
  serverTimeMs(): number;

  // --- 同期変数操作 ---

  /**
   * 同期状態を設定する（マスターのみ）
   *
   * マスターが状態を更新し、全クライアントにブロードキャストする。
   * スレーブがこのメソッドを呼び出しても効果はない。
   *
   * The adapter keeps `state` as its own: hand over a copy that nothing else holds.
   * The two sides can be separate behaviours, so neither sees a later change by the other.
   * @param state 新しい同期状態
   * @returns 状態を公開できたら true。パックできない状態は何も公開せず false を返す
   */
  setSyncState(state: SyncGameState): boolean;

  /**
   * The name to show for a seat. The authority asks before it publishes, because a
   * transport that does not carry names knows them only from its own roster.
   * A transport that carries them answers `current`.
   */
  seatName(seat: UdonInt, pid: string | null, current: string): string;

  /**
   * 同期をリクエストする
   *
   * マスターに対して最新の同期状態を送信するようリクエストする。
   * 再接続時や状態の不整合が疑われる場合に使用する。
   */
  requestSync(): void;

  /** 同期状態が既に届いている(または発行済み)かどうか。null を返す呼び出しを避けるための問い合わせ */
  hasSyncState(): boolean;

  /**
   * 現在の同期状態を取得する
   *
   * @returns Detached snapshot of the current state, or null before reception.
   */
  getSyncState(): SyncGameState | null;

  /**
   * 同期状態が変更されたときのコールバックを登録する
   *
   * @param callback 新しい同期状態を受け取るコールバック関数
   */
  onSyncStateChanged(listener: SyncStateChangedListener): void;

  /**
   * 席名だけが更新されたときのコールバックを登録する
   *
   * 席名は同期状態に載らず、受信側が名簿から補う。状態を受け取った時点で
   * 名簿に載っていなかった席の名前が後から分かったときに呼ばれる。
   * 状態のバージョンは進まず、手番の入力要求もやり直さない。
   *
   * @param listener 名前が更新された状態を受け取るリスナー
   */
  onSeatNamesChanged(listener: SeatNamesChangedListener): void;

  // --- イベント送受信 ---

  /**
   * イベントをマスターに送信する
   *
   * スレーブからマスターへの通信に使用する。
   * マスターがこのメソッドを呼び出した場合は、自身で処理する。
   *
   * @param event 送信するイベント
   */
  sendEventToMaster(event: NetworkEvent): void;

  /**
   * スレーブからのイベントを受信したときのコールバックを登録する（マスターのみ）
   *
   * @param callback イベントと送信元プレイヤーIDを受け取るコールバック関数
   */
  onEventFromSlave(listener: EventFromSlaveListener): void;

  // --- プレイヤー管理 ---

  /**
   * 接続中のプレイヤー一覧を取得する
   *
   * @returns 接続中のプレイヤー情報の配列
   */
  getConnectedPlayers(): PlayerInfo[];

  /**
   * 現在マスターのプレイヤーIDを取得する
   *
   * 呼び出し側が一覧全体を必要としないとき、PlayerInfo の配列を渡さずに
   * 済ませるために用意している。
   *
   * @returns マスターのプレイヤーID。マスターが見つからない場合は空文字列
   */
  getMasterPlayerId(): string;

  /**
   * いまインスタンスにいるプレイヤーの id。名簿の突き合わせに使う
   * （`getConnectedPlayers` はオブジェクトの配列で、behaviour 間では運べない）
   */
  getConnectedPlayerIds(): string[];

  /**
   * プレイヤーが接続したときのコールバックを登録する
   *
   * @param callback 接続したプレイヤーのIDを受け取るコールバック関数
   */
  onPlayerJoined(listener: PlayerJoinedListener): void;

  /**
   * プレイヤーが切断したときのコールバックを登録する
   *
   * @param callback 切断したプレイヤーのIDを受け取るコールバック関数
   */
  onPlayerLeft(listener: PlayerLeftListener): void;

  /**
   * マスターが変更されたときのコールバックを登録する
   *
   * Udon基盤ではルームのマスターが切断すると自動的に新マスターが選出される。
   *
   * @param callback 新マスターのIDを受け取るコールバック関数
   */
  onMasterChanged(listener: MasterChangedListener): void;

  // --- 遅延イベント ---

  /**
   * 遅延イベントを発火するよう予約する。通常は次のフレームで発火する
   *
   * 同一同期ループ内での連鎖処理を避けるために使う。
   * Udon では SendCustomEventDelayedFrames に対応する。
   *
   * @param name 発火するイベント名
   * @param paced CPU の手番の前など、人が目で追える間を置いてよいとき true。
   *   間の長さはアダプタが決め、画面のないアダプタは間を置かない。
   */
  scheduleDelayedEvent(name: DelayedEventName, paced: boolean): void;

  /**
   * 新しい権威になった直後に呼ぶ。旧権威が処理する前に席の郵便受けへ書かれた
   * イベント（seq が lastActionSeq より大きいもの）を通常の検証へ渡し、席の持ち主
   * でない人が持つ郵便受けを取り戻す。郵便受けのないアダプタでは何もしない。
   */
  replayPendingEvents(): void;

  /**
   * 遅延イベントが発火したときのコールバックを登録する
   *
   * @param listener イベント名を受け取るコールバック
   */
  onDelayedEvent(listener: DelayedEventListener): void;
};
