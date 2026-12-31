/** Action vocabulary shared by the typed state and text decoder.
 * The packed codec separately assigns protocol numbers (and rejects draw).
 */
export const syncActionTypes = [
  "discard",
  "pon",
  "chi",
  "kan",
  "riichi",
  "tsumo",
  "ron",
  "chankan",
  "kyuushu",
  "four-winds",
  "four-riichi",
  "four-kan",
  "triple-ron",
  "kita",
  "draw",
] as const;

export type SyncActionType = (typeof syncActionTypes)[number];
