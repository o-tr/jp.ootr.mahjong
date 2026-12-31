import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { MeldStateDTO } from "../../application/dtos/PlayerStateDTO";
import type { PaoResponsibility } from "../../domain/entities/Round";
import { paoTrigger } from "../../domain/services/PaoTrigger";
import type { SyncMeld } from "../types/SyncState";
import type { DeserializedMeld, StateSerializerPort } from "./StateSerializer";

/** Project only public calls. The trigger index still points at the original
 * pon source after a kakan, just as it does for network settlement. */
export function presentMelds(
  calls: readonly SyncMeld[],
  serializer: StateSerializerPort,
  targetId: UdonInt,
  playerCount: UdonInt,
): { melds: MeldStateDTO[]; responsibility: PaoResponsibility | null } {
  const melds: MeldStateDTO[] = [];
  const decoded: DeserializedMeld[] = [];
  for (const call of calls) {
    const meld = serializer.deserializeMeld(call);
    decoded.push(meld);
    const tiles: UdonInt[] = [];
    for (const tile of meld.tiles) tiles.push(tile.code);
    melds.push(
      new MeldStateDTO(
        meld.type,
        tiles,
        meld.isOpen,
        meld.kanType,
        call.concealed ? null : (call.source ?? null),
      ),
    );
  }
  const trigger = paoTrigger(decoded);
  if (trigger !== null) {
    const offenderId = melds[trigger.meldIndex]?.sourcePlayerIndex;
    if (
      offenderId !== undefined &&
      offenderId !== null &&
      offenderId >= 0n &&
      offenderId < playerCount &&
      offenderId !== targetId
    ) {
      return {
        melds,
        responsibility: { offenderId, targetId, type: trigger.kind },
      };
    }
  }
  return { melds, responsibility: null };
}
