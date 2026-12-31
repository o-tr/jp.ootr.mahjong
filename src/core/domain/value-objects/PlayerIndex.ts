/**
 * プレイヤーインデックスの定義
 *
 * 麻雀における座席位置を表す。
 * UdonSharp の int と同じく、TypeScript 上の実体も bigint に統一する。
 */
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

export const PlayerIndex = {
  /** 東家（親） */
  East: 0n as UdonInt,
  /** 南家 */
  South: 1n as UdonInt,
  /** 西家 */
  West: 2n as UdonInt,
  /** 北家 */
  North: 3n as UdonInt,
} as const;

export type PlayerIndex = (typeof PlayerIndex)[keyof typeof PlayerIndex];

/**
 * 座席番号（UdonInt）から PlayerIndex への変換
 *
 * 型の主張（as）では 0〜3 以外の値が型だけ PlayerIndex になってしまうため、
 * 値で照合し、座席でない値は null とする。
 */
export class PlayerIndexHelpers {
  static toPlayerIndex(value: UdonInt): PlayerIndex | null {
    if (value === PlayerIndex.East) return PlayerIndex.East;
    if (value === PlayerIndex.South) return PlayerIndex.South;
    if (value === PlayerIndex.West) return PlayerIndex.West;
    if (value === PlayerIndex.North) return PlayerIndex.North;
    return null;
  }
}
