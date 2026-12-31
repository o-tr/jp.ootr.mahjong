import { UdonTypeConverters } from "@ootr/typeudon/stubs/UdonTypes";
import { DragonYaku } from "./DragonYaku";

/**
 * Hatsu (發) - Green Dragon
 * 1 han
 * Triplet or quad of green dragons
 */
export class HatsuYaku extends DragonYaku {
  constructor() {
    super("Hatsu", "發", UdonTypeConverters.toUdonInt(32));
  }
}
