import {
  HandAnalyzerDecompositionService,
  type WaitShape,
} from "../../domain/services/HandAnalyzerDecompositionService";
import type { Hand } from "../../domain/value-objects/Hand";
import {
  Tile,
  type TileCode,
  type TileKind,
} from "../../domain/value-objects/Tile";
import { PlayerCount } from "../../network/types/PlayerCount";
import { standardWaitLabel } from "./WaitShapeLabels";

/** An observer's current visible zones, not an event log or a packed table. */
export type VisibleWaitTiles = {
  /** Current rivers only: a discard transferred to a meld must not remain here. */
  readonly rivers: readonly (readonly Tile[])[];
  /** Publicly known meld tiles of OTHER seats, including the transferred tile. */
  readonly opponentMelds: readonly (readonly Tile[])[];
  /** Newly known copies of a publicly declared kind, not yet counted in a meld. */
  readonly pendingKan: { readonly tile: Tile; readonly copies: number } | null;
  readonly kita: readonly Tile[];
  readonly doraIndicators: readonly Tile[];
};

export type WaitFuritenInput = {
  /** Known own discards, including called tiles, or null if unavailable. */
  readonly ownDiscardHistory: readonly Tile[] | null;
  readonly temporary: boolean;
  readonly riichiPass: boolean;
};

export type VisibleWait = {
  readonly kind: TileKind;
  /** Upper bound from public information; it is not a live wall count. */
  readonly remaining: number;
};

export interface WaitShapeText {
  readonly waits: string;
  readonly drawn: string;
}

type RiichiAdvice = {
  readonly discard: TileCode;
  readonly waits: readonly VisibleWait[];
  /** A match prevents ron on every wait, not the riichi declaration. */
  readonly matchingDiscards: readonly TileKind[];
};

export type WaitAdvice = {
  /** Completion shape only, without yaku, furiten or actual wall knowledge. */
  readonly waits: readonly VisibleWait[];
  readonly furiten: {
    readonly matchingDiscards: readonly TileKind[] | null;
    readonly temporary: boolean;
    readonly riichiPass: boolean;
  };
  readonly riichiDiscards: readonly RiichiAdvice[];
};

/** A matching discard blocks ron on every end of this specific wait set. */
export function discardFuritenText(
  waits: readonly VisibleWait[],
  matching: readonly TileKind[] | null,
  english: boolean,
  context: "current" | "candidate",
): string {
  if (matching === null || matching.length === 0) return "";
  let reason = english ? "Discard furiten:" : "捨て牌振聴:";
  for (const kind of matching) reason += ` ${Tile.fromKind(kind).toString()}`;
  if (context === "candidate") reason = ` (${reason})`;
  if (waits.length > 1)
    reason += english ? " — no ron on any wait" : "（すべての待ちでロン不可）";
  return reason;
}

/**
 * On-demand local advice. The caller supplies only the viewer's hand and
 * public tiles, and owns permission/phase filtering for riichi discard codes.
 * This never authorizes an action or reads an opponent's concealed hand.
 */
export class WaitAdvicePresenter {
  private readonly analyzer: HandAnalyzerDecompositionService;

  constructor(analyzer?: HandAnalyzerDecompositionService) {
    this.analyzer = analyzer ?? new HandAnalyzerDecompositionService();
  }

  analyze(
    ownHand: Hand,
    visible: VisibleWaitTiles,
    furiten: WaitFuritenInput,
    legalRiichiDiscards: readonly TileCode[],
    playerCount: PlayerCount,
    drawnTile: Tile | null = null,
  ): WaitAdvice {
    const seen = new Array<number>(34).fill(0);
    for (const tile of ownHand.tiles)
      seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;
    if (drawnTile !== null)
      seen[Number(drawnTile.kind)] = (seen[Number(drawnTile.kind)] ?? 0) + 1;
    for (const meld of ownHand.melds) {
      for (const tile of meld.tiles)
        seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;
    }
    for (const river of visible.rivers) {
      for (const tile of river)
        seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;
    }
    for (const meld of visible.opponentMelds) {
      for (const tile of meld)
        seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;
    }
    const pendingKan = visible.pendingKan;
    if (pendingKan !== null)
      seen[Number(pendingKan.tile.kind)] =
        (seen[Number(pendingKan.tile.kind)] ?? 0) + pendingKan.copies;
    for (const tile of visible.kita)
      seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;
    for (const tile of visible.doraIndicators)
      seen[Number(tile.kind)] = (seen[Number(tile.kind)] ?? 0) + 1;

    const waits = this.withVisibleCounts(
      this.analyzer.checkTenpai(ownHand).waits,
      seen,
      playerCount,
    );
    const ownDiscardHistory = furiten.ownDiscardHistory;
    const discardKinds = new Set<TileKind>();
    if (ownDiscardHistory !== null) {
      for (const tile of ownDiscardHistory) discardKinds.add(tile.kind);
    }
    const matchingDiscards =
      ownDiscardHistory === null
        ? null
        : this.matches(waits, discardKinds, null);

    const riichiDiscards: RiichiAdvice[] = [];
    if (legalRiichiDiscards.length > 0) {
      const tiles = [...ownHand.tiles];
      if (drawnTile !== null) tiles.push(drawnTile);
      for (const candidate of this.analyzer.analyzeDiscards(
        tiles,
        ownHand.melds,
        playerCount,
      )) {
        if (legalRiichiDiscards.includes(candidate.discard.code)) {
          // After discarding a held copy moves into the public river, so the
          // same physical tiles remain visible to the viewer.
          const nextWaits = this.withVisibleCounts(
            candidate.waits,
            seen,
            playerCount,
          );
          riichiDiscards.push({
            discard: candidate.discard.code,
            waits: nextWaits,
            matchingDiscards: this.matches(
              nextWaits,
              discardKinds,
              candidate.discard.kind,
            ),
          });
        }
      }
    }
    return {
      waits,
      furiten: {
        matchingDiscards,
        temporary: furiten.temporary,
        riichiPass: furiten.riichiPass,
      },
      riichiDiscards,
    };
  }

  private matches(
    waits: readonly VisibleWait[],
    discardKinds: Set<TileKind>,
    proposed: TileKind | null,
  ): TileKind[] {
    const result: TileKind[] = [];
    for (const wait of waits) {
      if (wait.kind === proposed || discardKinds.has(wait.kind))
        result.push(wait.kind);
    }
    return result;
  }

  private withVisibleCounts(
    tiles: readonly Tile[],
    seen: readonly number[],
    playerCount: PlayerCount,
  ): VisibleWait[] {
    const result: VisibleWait[] = [];
    const listed = new Set<TileKind>();
    for (const tile of tiles) {
      const index = Number(tile.kind);
      const copies = Tile.copiesInWall(
        tile.kind,
        playerCount === PlayerCount.Three,
      );
      if (copies === 0) continue;
      if (listed.has(tile.kind)) continue;
      listed.add(tile.kind);
      result.push({
        kind: tile.kind,
        remaining: Math.max(0, copies - (seen[index] ?? 0)),
      });
    }
    return result;
  }

  shapeList(
    hand: Hand,
    waits: readonly VisibleWait[],
    drawn: Tile | null,
    english: boolean,
  ): WaitShapeText {
    // Keep the riichi discard search count-only. Decompose only current waits
    // after sanma filtering, never every hypothetical post-discard hand.
    let shapes = "";
    let drawnShape = "";
    for (const wait of waits) {
      const tile = Tile.fromKind(wait.kind);
      let labels = "";
      for (const shape of this.analyzer.waitShapes(hand, tile)) {
        const label = english ? shape : japaneseShape(shape);
        if (shape === "kokushi-13") {
          // All listed kinds share this one reading. The actual draw may
          // be a different orphan from the first list entry.
          if (drawn !== null) {
            for (const entry of waits) {
              if (entry.kind === drawn.kind)
                return { waits: label, drawn: `${drawn.toString()}(${label})` };
            }
          }
          return { waits: label, drawn: "" };
        }
        if (labels !== "") labels += "/";
        labels += label;
      }
      if (labels === "") continue;
      if (shapes !== "") shapes += "  ";
      shapes += `${tile.toString()}(${labels})`;
      // Reuse that wait's shape text; a red draw retains its own tile code.
      if (drawn !== null && drawn.kind === wait.kind)
        drawnShape = `${drawn.toString()}(${labels})`;
    }
    return { waits: shapes, drawn: drawnShape };
  }
}

function japaneseShape(shape: WaitShape): string {
  if (shape === "chiitoitsu") return "七対子";
  if (shape === "kokushi-13") return "国士十三面";
  if (shape === "kokushi") return "国士";
  return standardWaitLabel(shape, false) ?? "単一待ち";
}
