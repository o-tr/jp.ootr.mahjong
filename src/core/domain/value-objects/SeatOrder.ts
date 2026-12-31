import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

/** Recorded initial seats must be a permutation of the current seat range. */
export function isSeatPermutation(
  order: readonly UdonInt[],
  count: number,
): boolean {
  if (order.length !== count) return false;
  const seen: boolean[] = [];
  for (let i = 0; i < count; i++) seen.push(false);
  for (const seat of order) {
    if (typeof seat !== "bigint" || seat < 0n || seat >= BigInt(count))
      return false;
    if (seen[Number(seat)]) return false;
    seen[Number(seat)] = true;
  }
  return true;
}

/** A public snapshot without a valid recorded order uses identity order. */
export function validSeatOrder(
  order: readonly UdonInt[] | undefined,
  count: number,
): readonly UdonInt[] | undefined {
  return order !== undefined && isSeatPermutation(order, count)
    ? order
    : undefined;
}
