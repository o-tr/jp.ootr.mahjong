import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { DragonYaku } from "./DragonYaku";

/**
 * Chun (中) - Red Dragon
 * 1 han
 * Triplet or quad of red dragons
 */
export class ChunYaku extends DragonYaku {
  constructor() {
    super("Chun", "中", UdonTypeConverters.toUdonInt(33));
  }
}
