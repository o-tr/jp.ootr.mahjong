import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

export type IRandomGenerator = {
  shuffle(array: UdonInt[]): UdonInt[];
  pick(array: unknown[]): unknown;
  range(min: UdonInt, max: UdonInt): UdonInt;
};
