/**
 * ネットワークイベント型の定義
 *
 * スレーブからマスターへの通信パターン:
 * 1. スレーブがイベント（NetworkEvent）を送信
 * 2. マスターがイベントを受信・処理
 * 3. マスターが同期変数（SyncGameState）を更新
 * 4. 同期変数の更新が全クライアントにブロードキャストされる
 *
 * 重要: UdonのSendCustomNetworkEventは返り値を取ることができないため、
 * 個別のイベント応答は行わない。結果はすべて同期変数の更新として反映される。
 */

import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { TurnActionDTO } from "../../application/dtos/TurnActionDTO";

/**
 * ネットワークイベント
 *
 * type で種別を判別する。種別ごとに別の record を持つ判別共用体にせず 1 つの
 * record に平坦化しているのは、typeudon が 3 本以上のリテラルタグ共用体を
 * 保持できないため。ワイヤ上の JSON の形は種別ごとの record と同じ。
 *
 * | type         | 使うフィールド          | 送信者と状況                             |
 * | ------------ | ----------------------- | ---------------------------------------- |
 * | playerAction | action, seq             | 現在のプレイヤーがターンアクションを実行 |
 * | joinRequest  | asPlayer, slotIndex     | 観戦者がプレイヤーとして参加             |
 * | leaveGame    | なし                    | プレイヤーが離脱（スロットは CPU になる）|
 * | startGame    | なし                    | マスターがゲームを開始（lobby のみ有効） |
 * | setTableMode | playerCount           | ロビーで三麻／四麻を選択                  |
 * | endGame      | なし                    | マスターがゲームを終了（ended のみ有効） |
 * | rematchPropose | shuffleSeats, assignmentSeed, wallSeed | オーナー（マスター）が複数人の再戦を提案 |
 * | rematchConfirm | proposalId            | 着席中のプレイヤーが提案 id を指定して再戦に同意 |
 *
 * rematchConfirm の proposalId は、オーナーが提案時にロビーの同期状態
 * （SyncGameState.rematchProposalId）へ公開した値。送信者はペイロードではなく
 * トランスポートから決まる。
 *
 * joinRequest の応答: 成功は SyncGameState.slots に自分の pid が現れることで、
 * 失敗は同期変数に反映されないことで判断する。slotIndex を省略すると、最も若い
 * インデックスの空き CPU スロットに自動割り当てされる。
 */
export type NetworkEvent = {
  type:
    | "playerAction"
    | "joinRequest"
    | "leaveGame"
    | "startGame"
    | "endGame"
    | "callResponse"
    | "setTableMode"
    | "rematchPropose"
    | "rematchConfirm";
  /** setTableMode: the requested table size (3 or 4). */
  playerCount?: UdonInt;
  /** rematchPropose: 席をシャッフルするか。 */
  shuffleSeats?: boolean;
  /** rematchPropose: 席割りの乱数シード（0 以上 2^31-1 以下）。 */
  assignmentSeed?: UdonInt;
  /** rematchPropose: 牌山のシード（0 以上 2^31-1 以下）。 */
  wallSeed?: UdonInt;
  /** rematchConfirm: 同意する提案の id（1 以上 2^31-1 以下）。 */
  proposalId?: UdonInt;
  /** playerAction: 実行するアクション。callResponse: 省略ならパス。 */
  action?: TurnActionDTO;
  /** playerAction/callResponse: アクションシーケンス番号（重複適用防止用） */
  seq?: UdonInt;
  /** joinRequest: プレイヤーとして参加するか（true）、観戦者として留まるか（false） */
  asPlayer?: boolean;
  /** joinRequest: 希望するスロットインデックス（CPU スロットであれば参加可能） */
  slotIndex?: UdonInt;
};

/**
 * An event that carries a copy of `action`: the sender keeps its own record, for example in the
 * open options, while the receiver keeps the event.
 */
export function actionEvent(
  type: "playerAction" | "callResponse",
  action: TurnActionDTO,
  seq: UdonInt,
): NetworkEvent {
  const codes = action.meldTiles;
  if (codes === undefined) {
    return {
      type,
      seq,
      action: {
        type: action.type,
        discardDrawn: action.discardDrawn,
        targetTile: action.targetTile,
        targetPlayer: action.targetPlayer,
      },
    };
  }
  const meldTiles: UdonInt[] = [];
  for (const code of codes) {
    if (code !== undefined) meldTiles.push(code);
  }
  return {
    type,
    seq,
    action: {
      type: action.type,
      discardDrawn: action.discardDrawn,
      targetTile: action.targetTile,
      targetPlayer: action.targetPlayer,
      meldTiles,
    },
  };
}

/**
 * A deep copy to pass to another behaviour, which then keeps it as its own. The compiler accepts
 * it only as one literal: not when a field was assigned after the record was made, nor when a
 * part comes from `copyTurnAction`, whose results are also kept elsewhere.
 */
export function handOverEvent(event: NetworkEvent): NetworkEvent {
  const action = event.action;
  const codes = action?.meldTiles;
  return {
    type: event.type,
    playerCount: event.playerCount,
    shuffleSeats: event.shuffleSeats,
    assignmentSeed: event.assignmentSeed,
    wallSeed: event.wallSeed,
    proposalId: event.proposalId,
    action:
      action === undefined
        ? undefined
        : {
            type: action.type,
            discardDrawn: action.discardDrawn,
            targetTile: action.targetTile,
            targetPlayer: action.targetPlayer,
            meldTiles: codes === undefined ? undefined : [...codes],
          },
    seq: event.seq,
    asPlayer: event.asPlayer,
    slotIndex: event.slotIndex,
  };
}

/**
 * 接続プレイヤーの情報
 *
 * INetworkAdapter.getConnectedPlayers() が返す型。
 */
export type PlayerInfo = {
  /** プレイヤーの一意識別子 */
  id: string;
  /** プレイヤー名 */
  name: string;
  /** 現在マスターかどうか */
  isMaster: boolean;
  /**
   * 割り当てられているスロットインデックス
   *
   * null の場合は観戦者（スロット未割り当て）
   */
  slotIndex: UdonInt | null;
};
