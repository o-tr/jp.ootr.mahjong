import type {
  UdonDouble,
  UdonFloat,
  UdonInt,
} from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import type { IRandomGenerator } from "../../application/ports/IRandomGenerator";

/**
 * Seeded Random Generator using a simple LCG algorithm.
 * Suitable for deterministic game state reproduction.
 */
export class SeededRandomGenerator implements IRandomGenerator {
  private state: UdonInt;

  constructor(seed: UdonInt) {
    this.state = UdonTypeConverters.toUdonInt(Number(seed) >>> 0);
  }

  /** One exact, signed 32-bit step without float rounding or a stream instance. */
  static nextWord(seed: UdonInt): UdonInt {
    // LCG constants (based on Numerical Recipes)
    return UdonTypeConverters.toUdonInt(
      (Math.imul(1664525, Number(seed)) + 1013904223) | 0,
    );
  }

  private advance(): void {
    this.state = SeededRandomGenerator.nextWord(this.state);
  }

  /**
   * Generates a random number between 0 (inclusive) and 1 (exclusive).
   * Uses a Linear Congruential Generator (LCG).
   */
  private next(): UdonFloat {
    this.advance();
    return UdonTypeConverters.toUdonFloat(
      (Number(this.state) >>> 0) / 4294967296,
    );
  }

  /**
   * The state as a fraction of 2^32 in [0, 1), kept in double precision. The unsigned value is
   * rebuilt by adding 2^32 to a negative state rather than with `>>> 0`, which the UdonSharp
   * transpile casts back to a signed `int`.
   */
  private unit(): UdonDouble {
    const signed = Number(this.state);
    return ((signed < 0 ? signed + 4294967296 : signed) /
      4294967296) as UdonDouble;
  }

  shuffle(array: UdonInt[]): UdonInt[] {
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
      // The index scales the high bits of the state. A remainder would couple consecutive draws
      // through the low bits of the LCG, and `toUdonFloat` rounds to single precision, which can
      // give exactly 1 and an index one past the end of the array.
      this.advance();
      const j = Math.floor(this.unit() * (i + 1)) | 0;
      const temp = newArray[i];
      const other = newArray[j];
      // `j` is always within the array. The test states it for the TypeUdon compiler, which
      // cannot bound it and would otherwise treat the result as an array that may have holes.
      if (
        j >= 0 &&
        j < newArray.length &&
        temp !== undefined &&
        other !== undefined
      ) {
        newArray[i] = other;
        newArray[j] = temp;
      }
    }
    return newArray;
  }

  pickIndex(length: number): number {
    return Math.floor(Number(this.next()) * length);
  }

  pick(array: unknown[]): unknown {
    return array[this.pickIndex(array.length)];
  }

  range(min: UdonInt, max: UdonInt): UdonInt {
    return UdonTypeConverters.toUdonInt(
      Math.floor(Number(this.next()) * Number(max - min + 1n)) + Number(min),
    );
  }
}
