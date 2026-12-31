import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";

/**
 * Element access whose bounds are proved by the loop that finds it. The VRChat
 * port cannot prove that a computed index lies inside an array, and a native
 * fault inside try/catch cannot be unwound.
 */
export class UdonIntArrays {
  static at(values: readonly UdonInt[], index: number): UdonInt {
    let position = 0;
    for (const value of values) {
      if (position === index) {
        // 行動の境界を越えた配列の要素は存在を証明できないので、ここで確かめる。
        if (value === undefined) {
          throw new Error(`Element ${index} is missing`);
        }
        return value;
      }
      position += 1;
    }
    throw new Error(`Index out of range: ${index}`);
  }

  static sum(left: UdonInt, right: UdonInt): UdonInt {
    return UdonTypeConverters.toUdonInt(Number(left) + Number(right));
  }
}
