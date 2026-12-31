import type { TurnActionDTO } from "../dtos/TurnActionDTO";

/** A normal CPU prefers legal Kita to a legal drawn-tile ankan, after tsumo. */
export function chooseCpuLockedAction(
  canKita: boolean,
  drawnAnkan: TurnActionDTO | null,
): TurnActionDTO | null {
  if (canKita) return { type: "kita" };
  return drawnAnkan;
}
