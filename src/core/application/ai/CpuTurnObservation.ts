import type { Meld } from "../../domain/value-objects/Meld";
import type { Tile } from "../../domain/value-objects/Tile";

/** Only the acting seat's tiles and publicly applicable dora. No opponent or wall state. */
export type CpuTurnObservation = {
  readonly tiles: readonly Tile[];
  readonly melds: readonly Meld[];
  readonly doraIndicators: readonly Tile[];
  readonly reducedManzu: boolean;
};
