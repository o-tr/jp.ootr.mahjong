export type AbortiveDrawReason =
  | "kyuushu"
  | "four-winds"
  | "four-riichi"
  | "four-kan"
  | "triple-ron";

/** The shared abortive settlement reasons; other action/outcome types are not aborts. */
export function isAbortiveDrawReason(
  reason: string,
): reason is AbortiveDrawReason {
  switch (reason) {
    case "kyuushu":
    case "four-winds":
    case "four-riichi":
    case "four-kan":
    case "triple-ron":
      return true;
    default:
      return false;
  }
}

// One table for the local and network paths so their wording cannot drift.
export class AbortiveDrawLabels {
  static of(reason: AbortiveDrawReason): string {
    if (reason === "kyuushu") return "九種九牌";
    if (reason === "four-winds") return "四風連打";
    if (reason === "four-riichi") return "四家立直";
    if (reason === "four-kan") return "四槓散了";
    return "三家和";
  }
}
