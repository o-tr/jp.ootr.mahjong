/** Standard decomposition wait labels, without caller-specific aliases or fallbacks. */
export function standardWaitLabel(
  type: string,
  english: boolean,
): string | undefined {
  if (type === "ryanmen") return english ? "Two-sided" : "両面";
  if (type === "kanchan") return english ? "Closed middle" : "嵌張";
  if (type === "penchan") return english ? "Edge" : "辺張";
  if (type === "shanpon") return english ? "Double pair" : "双碰";
  if (type === "tanki") return english ? "Single tile" : "単騎";
  return undefined;
}
