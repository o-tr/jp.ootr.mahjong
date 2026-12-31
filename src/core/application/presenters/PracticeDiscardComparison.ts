import type {
  ShantenAnalyzer,
  ShantenWork,
  UkeireResult,
} from "../../domain/services/ShantenAnalyzer";
import type { Meld } from "../../domain/value-objects/Meld";
import { Tile, type TileCounts } from "../../domain/value-objects/Tile";
import type { PlayerCount } from "../../network/types/PlayerCount";

type DiscardRow = { readonly tile: Tile; readonly result: UkeireResult };

export type PracticeDiscardHint = {
  readonly tiles: string[];
  readonly shanten: number;
  readonly upperBound: number;
};

/** Shape work is local, sliced and independent of changing public information. */
export class PracticeDiscardComparison {
  private readonly rows: DiscardRow[] = [];
  private index = 0;
  private work: ShantenWork | null = null;
  private ready = false;

  constructor(
    private readonly analyzer: ShantenAnalyzer,
    private readonly hand: Tile[],
    private readonly melds: Meld[],
    private readonly playerCount: PlayerCount,
    private readonly candidates: Tile[],
  ) {}

  advance(): boolean {
    const tile = this.candidates[this.index];
    if (tile === undefined) return true;
    // At most fourteen physical choices. An earlier row of the same
    // normalized kind already holds the one structural computation.
    for (const row of this.rows) {
      if (row.tile.kind !== tile.kind) continue;
      this.rows.push({ tile, result: row.result });
      this.index++;
      return this.index === this.candidates.length;
    }
    const work = this.work;
    if (work === null) {
      this.work = this.analyzer.beginDiscard(
        this.hand,
        this.melds,
        [],
        tile,
        this.playerCount,
      );
      return false;
    }
    if (!this.ready) {
      this.ready = work.advance();
      return false;
    }
    const result = work.result();
    this.rows.push({ tile, result });
    this.work = null;
    this.ready = false;
    this.index++;
    return this.index === this.candidates.length;
  }

  /** Lower shanten, then more unseen improving copies. Keep all physical ties. */
  rank(publicCounts: TileCounts | null): PracticeDiscardHint | null {
    if (this.index !== this.candidates.length || this.rows.length === 0)
      return null;
    let tiles: string[] = [];
    let shanten = Number.POSITIVE_INFINITY;
    let upperBound = -1;
    for (const row of this.rows) {
      let count = 0;
      for (const draw of row.result.effectiveTiles) {
        const seen =
          publicCounts === null
            ? 0
            : Number(Tile.countAt(publicCounts, Number(draw.tile.kind)));
        count += Math.max(0, draw.remaining - seen);
      }
      const shape = row.result.shape.shanten;
      if (shape < shanten || (shape === shanten && count > upperBound)) {
        shanten = shape;
        upperBound = count;
        tiles = [];
      }
      if (shape === shanten && count === upperBound)
        tiles.push(row.tile.toString());
    }
    return { tiles, shanten, upperBound };
  }
}
