import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { DragonYaku } from "./DragonYaku";

/**
 * Haku (白) - White Dragon
 * 1 han
 * Triplet or quad of white dragons
 */
export class HakuYaku extends DragonYaku {
  constructor() {
    super("Haku", "白", UdonTypeConverters.toUdonInt(31));
  }
}
