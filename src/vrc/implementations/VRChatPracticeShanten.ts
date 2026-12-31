import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import type { TextMeshProUGUI } from "@ootr/typeudon/stubs/UnityTypes";
import {
  PracticeDiscardComparison,
  type PracticeDiscardHint,
} from "../../core/application/presenters/PracticeDiscardComparison";
import {
  type EffectiveTile,
  ShantenAnalyzer,
  type ShantenWork,
} from "../../core/domain/services/ShantenAnalyzer";
import { Tile, type TileCounts } from "../../core/domain/value-objects/Tile";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import { practiceMelds, practiceTiles } from "./PracticeShantenMelds";

type PracticeShantenHand = {
  generation: string;
  seat: UdonInt;
  playerCount: PlayerCount;
  tiles: string;
  melds: string;
  legalDiscards: string | null;
  discardRevision: UdonInt;
};

/** Local, opt-in shape readout. Never sends an action or observes another seat. */
@UdonBehaviour()
export class VRChatPracticeShanten extends TypeUdonBehaviour {
  @SerializeField
  private output: TextMeshProUGUI | null = null;

  @SerializeField
  private showImprovingKinds = false;

  private improvingKinds = "";
  private structuralDraws: EffectiveTile[] = [];
  private visibleCodes: string | null = null;
  private publicCopyBounds = "";
  private ownedCounts: TileCounts | null = null;
  private discardWork: PracticeDiscardComparison | null = null;
  private discardHint: PracticeDiscardHint | null = null;
  private actualPublicCounts = false;
  private hand: PracticeShantenHand | null = null;
  private open = false;
  private english = false;
  private queued = false;
  private analyzer: ShantenAnalyzer | null = null;
  private work: ShantenWork | null = null;
  private complete = false;
  private shanten: number | null = null;

  Start(): void {
    this.render();
  }

  setPracticeLanguage(english: boolean): void {
    if (this.english === english) return;
    this.english = english;
    this.render();
  }

  showsImprovingKinds(): boolean {
    return this.showImprovingKinds;
  }

  setPracticeHand(
    generation: string,
    seat: UdonInt,
    playerCount: PlayerCount,
    tiles: string,
    melds: string,
    visibleCodes: string | null,
    legalDiscards: string | null,
    discardRevision: UdonInt,
  ): void {
    if (
      this.output === null ||
      (playerCount !== PlayerCount.Three && playerCount !== PlayerCount.Four) ||
      seat < 0n ||
      seat >= playerCount ||
      tiles.length < 2 ||
      tiles.length > 28 ||
      tiles.length % 2 !== 0 ||
      melds.length > 36
    ) {
      this.clearPracticeHand();
      return;
    }
    const previous = this.hand;
    if (previous !== null) {
      if (
        previous.generation !== generation ||
        previous.seat !== seat ||
        previous.playerCount !== playerCount
      ) {
        this.clearPracticeHand();
      } else if (
        previous.tiles === tiles &&
        previous.melds === melds &&
        previous.legalDiscards === legalDiscards &&
        (legalDiscards === null || previous.discardRevision === discardRevision)
      ) {
        if (this.visibleCodes !== visibleCodes) {
          this.visibleCodes = visibleCodes;
          if (this.open && this.shanten !== null) {
            this.refreshPublicCopyBounds(playerCount);
            this.render();
          }
        }
        return;
      }
    }
    this.visibleCodes = visibleCodes;
    // Scalar arguments make this an owned snapshot across behaviour boundaries.
    this.hand = {
      generation,
      seat,
      playerCount,
      tiles,
      melds,
      legalDiscards,
      discardRevision,
    };
    this.invalidateResult();
    if (this.open) this.queue();
  }

  clearPracticeHand(): void {
    if (this.hand === null && !this.open) return;
    this.hand = null;
    this.visibleCodes = null;
    this.open = false;
    this.invalidateResult();
  }

  override Interact(): void {
    if (this.output === null || this.hand === null) return;
    this.open = !this.open;
    if (!this.open) {
      this.work = null;
      this.complete = false;
    } else if (this.shanten === null) {
      this.queue();
    } else {
      this.refreshPublicCopyBounds(this.hand.playerCount);
      if (this.discardWork !== null && this.discardHint === null) this.queue();
    }
    this.render();
  }

  private invalidateResult(): void {
    this.work = null;
    this.complete = false;
    this.shanten = null;
    this.improvingKinds = "";
    this.structuralDraws = [];
    this.ownedCounts = null;
    this.discardWork = null;
    this.discardHint = null;
    this.actualPublicCounts = false;
    this.publicCopyBounds = "";
    this.render();
  }

  private queue(): void {
    if (this.queued) return;
    // A previous hand's queued event drains this single slot; it never holds
    // a reference to old work. Two frames account for pre-Update scheduling.
    this.queued = true;
    this.SendCustomEventDelayedFrames(
      "StepPracticeShanten",
      UdonTypeConverters.toUdonInt(2),
    );
  }

  StepPracticeShanten(): void {
    if (!this.queued) return;
    this.queued = false;
    const hand = this.hand;
    if (!this.open || hand === null || this.output === null) return;
    const work = this.work;
    if (work === null) {
      if (this.shanten !== null) {
        const comparison = this.discardWork;
        if (comparison === null) return;
        if (comparison.advance()) {
          this.refreshPublicCopyBounds(hand.playerCount);
          this.render();
        } else this.queue();
        return;
      }
      if (!this.begin(hand)) {
        this.clearPracticeHand();
        return;
      }
    } else if (!this.complete) this.complete = work.advance();
    else {
      const result = work.result();
      this.shanten = result.shape.shanten;
      // Shape work stays independent of the public inventory. It gives
      // the bound after subtracting our held tiles and fixed melds.
      if (this.showImprovingKinds) {
        this.structuralDraws = result.effectiveTiles;
        const kinds: string[] = [];
        for (const draw of this.structuralDraws)
          kinds.push(draw.tile.toString());
        this.improvingKinds = kinds.join(" ");
        this.refreshPublicCopyBounds(hand.playerCount);
      }
      this.work = null;
      if (this.discardWork !== null) this.queue();
      this.render();
      return;
    }
    this.queue();
  }

  private begin(hand: PracticeShantenHand): boolean {
    const tiles = practiceTiles(hand.tiles);
    const melds = practiceMelds(hand.melds);
    if (tiles === null || melds === null || melds.length > 4) return false;
    const size = tiles.length + melds.length * 3;
    if (size !== 13 && size !== 14) return false;

    // Reject invalid input before entering the shared work, whose contract
    // requires legal inventory even when we only show its shape result.
    const held = [...tiles];
    for (const meld of melds) {
      for (const tile of meld.tiles) held.push(tile);
    }
    const counts = Tile.countFromTiles(held);
    for (let kind = 0; kind < 34; kind++) {
      const inventory = Tile.copiesInWall(
        UdonTypeConverters.toUdonInt(kind),
        hand.playerCount === PlayerCount.Three,
      );
      if (Number(Tile.countAt(counts, kind)) > inventory) return false;
    }
    this.ownedCounts = counts;
    const analyzer = this.analyzer ?? new ShantenAnalyzer();
    this.analyzer = analyzer;
    // Public tiles affect effective copies, not structural shanten.
    this.work = analyzer.beginAnalysis(tiles, melds, [], hand.playerCount);
    if (size === 14 && this.showImprovingKinds && hand.legalDiscards !== null) {
      const legal = practiceTiles(hand.legalDiscards);
      if (legal !== null) {
        const candidates: Tile[] = [];
        for (const candidate of analyzer.discardCandidates(tiles)) {
          if (legal.some((tile) => tile.code === candidate.code))
            candidates.push(candidate);
        }
        if (candidates.length > 0) {
          this.discardWork = new PracticeDiscardComparison(
            analyzer,
            tiles,
            melds,
            hand.playerCount,
            candidates,
          );
        }
      }
    }
    this.complete = false;
    return true;
  }

  private selectedPublicCounts(playerCount: PlayerCount): TileCounts | null {
    const codes = this.visibleCodes;
    const owned = this.ownedCounts;
    if (codes === null || owned === null) return null;
    const cap = Tile.totalWallCopies(playerCount === PlayerCount.Three);
    if (codes.length > cap * 2) return null;
    const visible = practiceTiles(codes);
    if (visible === null) return null;
    const counts = Tile.countFromTiles(visible);
    for (let kind = 0; kind < 34; kind++) {
      const total =
        Number(Tile.countAt(counts, kind)) + Number(Tile.countAt(owned, kind));
      const inventory = Tile.copiesInWall(
        UdonTypeConverters.toUdonInt(kind),
        playerCount === PlayerCount.Three,
      );
      if (total > inventory) return null;
    }
    return counts;
  }

  private refreshPublicCopyBounds(playerCount: PlayerCount): void {
    this.publicCopyBounds = "";
    const counts = this.selectedPublicCounts(playerCount);
    this.actualPublicCounts = counts !== null;
    const comparison = this.discardWork;
    // Malformed supplied visibility does not authorize a recommendation.
    // Truly absent visibility can only support an own-tiles upper bound.
    this.discardHint =
      comparison !== null && (counts !== null || this.visibleCodes === null)
        ? comparison.rank(counts)
        : null;
    if (counts === null) return;
    const bounds: string[] = [];
    for (const draw of this.structuralDraws) {
      const seen = Number(Tile.countAt(counts, Number(draw.tile.kind)));
      bounds.push(`${draw.tile.toString()}×${draw.remaining - seen}`);
    }
    this.publicCopyBounds = bounds.join(" ");
  }

  private appendDiscardHint(text: string): string {
    const hint = this.discardHint;
    if (hint === null) return text;
    const scope = this.actualPublicCounts
      ? this.english
        ? "public upper bound"
        : "公開情報での残り上限"
      : this.english
        ? "own tiles only"
        : "自牌のみでの残り上限";
    const label = this.english
      ? "Practice discard (shape)"
      : "練習の打牌候補（形）";
    const shanten = this.english ? "shanten" : "向聴";
    return `${text}
${label}: ${hint.tiles.join(" ")} (${shanten} ${hint.shanten}, ${scope}: ${hint.upperBound})`;
  }

  private render(): void {
    const output = this.output;
    if (output === null) return;
    if (!this.open) output.text = "";
    else if (this.shanten === null)
      output.text = this.english ? "Calculating shape…" : "向聴数を計算中…";
    else if (this.shanten < 0)
      output.text = this.appendDiscardHint(
        this.english
          ? "Complete shape (not win legality)"
          : "和了形（和了可否とは別）",
      );
    else {
      let text = this.english
        ? `Shanten (shape): ${this.shanten}`
        : `向聴数（形）: ${this.shanten}`;
      if (this.showImprovingKinds && this.improvingKinds !== "") {
        text += this.english
          ? `\nImproving kinds (ignores availability): ${this.improvingKinds}`
          : `\n有効牌（残数未考慮）: ${this.improvingKinds}`;
        if (this.publicCopyBounds !== "") {
          text += this.english
            ? `\nPublic copy upper bounds: ${this.publicCopyBounds}`
            : `\n公開情報での残り上限: ${this.publicCopyBounds}`;
        }
      }
      output.text = this.appendDiscardHint(text);
    }
  }
}
