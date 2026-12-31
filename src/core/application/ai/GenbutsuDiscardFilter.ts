import type { RuleSet } from "../../config/RuleSet";
import { Tile, type TileCode } from "../../domain/value-objects/Tile";
import type { CpuTurnObservation } from "./CpuTurnObservation";

/**
 * One entry per opposing seat in this hand. Include that seat's own public
 * discards even when a tile was subsequently claimed for a meld.
 */
export type PublicOpponentDiscards = {
  readonly isRiichi: boolean;
  readonly discards: readonly Tile[];
};

/** Restrict candidates for a caller that has already decided to play defensively. */
export class GenbutsuDiscardFilter {
  /**
   * Keep every authorized held code with safety against the most riichi opponents.
   * A tile is genbutsu against a seat that discarded its kind: if they could win
   * on it, their own discard makes them furiten (unable to ron).
   *
   * Missing evidence means unknown, not dangerous or safe. Red and normal fives
   * share safety but retain their exact physical authorization. The caller can
   * pass the tied candidates to EfficientDiscardPolicy for ordinary ranking.
   */
  static select(
    held: readonly Tile[],
    legalDiscards: readonly TileCode[],
    opponents: readonly PublicOpponentDiscards[],
  ): TileCode[] {
    return GenbutsuDiscardFilter.rank(
      held,
      legalDiscards,
      opponents,
      false,
      null,
    );
  }

  /**
   * The closing fold only accepts proven ron safety: either genbutsu for every
   * riichi opponent or no possible winning shape. Suji is not a proof.
   * The observation owns the current draw, hand, melds and dora indicators;
   * additionalVisibleTiles owns only other current public locations.
   */
  static safeAgainstAll(
    observation: CpuTurnObservation,
    legalDiscards: readonly TileCode[],
    opponents: readonly PublicOpponentDiscards[],
    additionalVisibleTiles: readonly Tile[],
    rules: Pick<RuleSet, "reducedManzu" | "redFives">,
  ): TileCode[] {
    if (opponents.length === 0) return [];
    const visible = [...additionalVisibleTiles, ...observation.doraIndicators];
    for (const meld of observation.melds)
      for (const tile of meld.tiles) visible.push(tile);
    // Extra exact physical copies invalidate the inventory proof, not river evidence.
    const documented = GenbutsuDiscardFilter.visibleCounts(
      observation.tiles,
      visible,
      rules,
    );
    return GenbutsuDiscardFilter.rank(
      observation.tiles,
      legalDiscards,
      opponents,
      false,
      documented,
      true,
    );
  }

  /**
   * Opt-in fold heuristic. Break equal genbutsu counts by the number of
   * remaining riichi opponents for whom all two-sided waits are ruled out.
   * Other shapes (including pairs and closed waits) can still win.
   */
  static selectWithSuji(
    held: readonly Tile[],
    legalDiscards: readonly TileCode[],
    opponents: readonly PublicOpponentDiscards[],
  ): TileCode[] {
    return GenbutsuDiscardFilter.rank(
      held,
      legalDiscards,
      opponents,
      true,
      null,
    );
  }

  /**
   * Opt in to combining suji with four visible copies (kabe). Supply each
   * public tile outside held exactly once, by current location, not history.
   * In particular, count a claimed discard in its meld only. Rivers above
   * record origin for furiten, never extra copies. No concealed hands or wall.
   * Ordinary barriers only exclude two-sided shapes. A simple tile with all
   * copies accounted for and every sequence blocked cannot complete a ron.
   */
  static selectWithVisibleBarriers(
    held: readonly Tile[],
    legalDiscards: readonly TileCode[],
    opponents: readonly PublicOpponentDiscards[],
    visibleOutsideHand: readonly Tile[],
    rules: Pick<RuleSet, "reducedManzu" | "redFives">,
  ): TileCode[] {
    const known = GenbutsuDiscardFilter.visibleCounts(
      held,
      visibleOutsideHand,
      rules,
    );
    if (known === null) throw new Error("Invalid visible tile inventory");
    return GenbutsuDiscardFilter.rank(
      held,
      legalDiscards,
      opponents,
      true,
      known,
    );
  }

  private static visibleCounts(
    held: readonly Tile[],
    visibleOutsideHand: readonly Tile[],
    rules: Pick<RuleSet, "reducedManzu" | "redFives">,
  ): number[] | null {
    const known = new Array<number>(34).fill(0);
    const physical = new Array<number>(37).fill(0);
    for (const group of [held, visibleOutsideHand]) {
      for (const tile of group) {
        const code = Number(tile.code);
        const count = (physical[code] ?? 0) + 1;
        if (
          count >
          Tile.physicalCopiesInWall(tile, rules.reducedManzu, rules.redFives)
        )
          return null;
        physical[code] = count;
        const kind = Number(tile.kind);
        known[kind] = (known[kind] ?? 0) + 1;
      }
    }
    return known;
  }

  private static isBlockedSimple(
    kind: number,
    known: readonly number[],
  ): boolean {
    const rank = kind % 9;
    if (kind >= 27 || rank === 0 || rank === 8 || known[kind] !== 4)
      return false;
    // No concealed copy remains for a pair (including chiitoitsu) or triplet.
    // Check every sequence containing the offered tile, not just ryanmen.
    // Thirteen orphans is why terminal and honor tiles were excluded above.
    const suit = kind - rank;
    const first = rank >= 2 ? rank - 2 : 0;
    const last = rank <= 6 ? rank : 6;
    for (let start = first; start <= last; start++) {
      let blocked = false;
      for (let step = 0; step < 3; step++) {
        const companion = suit + start + step;
        if (companion !== kind && known[companion] === 4) blocked = true;
      }
      if (!blocked) return false;
    }
    return true;
  }

  private static rank(
    held: readonly Tile[],
    legalDiscards: readonly TileCode[],
    opponents: readonly PublicOpponentDiscards[],
    useSuji: boolean,
    known: readonly number[] | null,
    requireAll = false,
  ): TileCode[] {
    const sujiAgainst = useSuji ? new Array<number>(34).fill(0) : null;
    const safeAgainst = new Array<number>(34).fill(0);
    let threats = 0;
    for (const opponent of opponents) {
      if (!opponent.isRiichi) continue;
      threats++;
      const seen = new Array<boolean>(34).fill(false);
      for (const tile of opponent.discards) {
        const kind = Number(tile.kind);
        if (!seen[kind]) {
          seen[kind] = true;
          safeAgainst[kind] = (safeAgainst[kind] ?? 0) + 1;
        }
      }
      if (sujiAgainst !== null) {
        // Opposite ends are three apart in one suit. Ranks 4–6 have
        // two possible partners. Each direction independently requires
        // that seat's opposite discard or a fully visible interior kind.
        for (let kind = 0; kind < 27; kind++) {
          if (seen[kind]) continue;
          const index = kind % 9;
          if (
            index >= 3 &&
            !seen[kind - 3] &&
            (known === null || (known[kind - 1] !== 4 && known[kind - 2] !== 4))
          )
            continue;
          if (
            index <= 5 &&
            !seen[kind + 3] &&
            (known === null || (known[kind + 1] !== 4 && known[kind + 2] !== 4))
          )
            continue;
          sujiAgainst[kind] = (sujiAgainst[kind] ?? 0) + 1;
        }
      }
    }

    if (requireAll && threats === 0) return [];
    let best = -1;
    let bestSuji = -1;
    let codes: TileCode[] = [];
    for (const tile of held) {
      if (!legalDiscards.includes(tile.code)) continue;
      const kind = Number(tile.kind);
      const blocked =
        known !== null && GenbutsuDiscardFilter.isBlockedSimple(kind, known);
      const count = blocked ? threats : (safeAgainst[kind] ?? 0);
      if (requireAll && count !== threats) continue;
      const suji =
        blocked || sujiAgainst === null ? 0 : (sujiAgainst[kind] ?? 0);
      if (count < best || (count === best && suji < bestSuji)) continue;
      if (count > best || suji > bestSuji) {
        best = count;
        bestSuji = suji;
        codes = [];
      }
      if (!codes.includes(tile.code)) codes.push(tile.code);
    }
    return codes;
  }
}
