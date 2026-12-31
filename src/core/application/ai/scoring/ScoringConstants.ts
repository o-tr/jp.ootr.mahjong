import { UdonStatic } from "@ootr/typeudon/stubs/UdonDecorators";
import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";

@UdonStatic
export class ScoringConstants {
  static MELD: UdonInt = UdonTypeConverters.toUdonInt(20);
  static RYANMEN: UdonInt = UdonTypeConverters.toUdonInt(10);
  static RYANKAN: UdonInt = UdonTypeConverters.toUdonInt(8);
  static KANCHAN: UdonInt = UdonTypeConverters.toUdonInt(5);
  static PENCHAN: UdonInt = UdonTypeConverters.toUdonInt(5);
  static TOITSU: UdonInt = UdonTypeConverters.toUdonInt(8);
  static DORA: UdonInt = UdonTypeConverters.toUdonInt(15);
  static FLOATING: UdonInt = UdonTypeConverters.toUdonInt(0);
}
