import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";

export class Score {
  constructor(public value: UdonInt) {}

  add(points: UdonInt): Score {
    this.value = UdonTypeConverters.toUdonInt(this.value + points);
    return this;
  }

  subtract(points: UdonInt): Score {
    this.value = UdonTypeConverters.toUdonInt(this.value - points);
    return this;
  }

  clone(): Score {
    return new Score(this.value);
  }
}
