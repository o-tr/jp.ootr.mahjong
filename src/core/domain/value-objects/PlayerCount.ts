/**
 * プレイヤー人数の定義
 *
 * 麻雀におけるプレイヤー人数を表す。
 * UdonSharp の int と同じく、TypeScript 上の実体も bigint に統一する。
 */
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

export const PlayerCount = {
  /** 3人麻雀 */
  Three: 3n as UdonInt,
  /** 4人麻雀 */
  Four: 4n as UdonInt,
} as const;

export type PlayerCount = (typeof PlayerCount)[keyof typeof PlayerCount];

/**
 * プレイヤー配列の長さから PlayerCount に変換
 */
export class PlayerCountHelpers {
  static toPlayerCount(length: UdonInt): PlayerCount {
    return PlayerCountHelpers.fromSeatCount(Number(length));
  }

  static fromSeatCount(count: number): PlayerCount {
    if (count === 3) return PlayerCount.Three;
    if (count === 4) return PlayerCount.Four;
    throw new Error("Unsupported rule player count");
  }
}
