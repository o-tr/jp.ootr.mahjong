import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import { RuleSets } from "../../config/RuleSet";
import type { HandAnalyzer } from "../services/HandAnalyzer";
import { RankedKanRules } from "../services/RankedKanRules";
import { Hand } from "../value-objects/Hand";
import { Meld } from "../value-objects/Meld";
import { PlayerCount } from "../value-objects/PlayerCount";
import type { Score } from "../value-objects/Score";
import { Tile } from "../value-objects/Tile";
import type { DiscardPool } from "./DiscardPool";

export type PlayerStateInit = {
  isRiichi?: boolean;
  kitas?: readonly Tile[];
  isDoubleRiichi?: boolean;
  isTemporaryFuriten?: boolean;
  isRiichiFuriten?: boolean;
  isIppatsuEligible?: boolean;
  pendingRiichiDiscard?: boolean;
};

export class PlayerState {
  public isRiichi: boolean;
  public kitas: readonly Tile[];
  public isDoubleRiichi: boolean;
  public isTemporaryFuriten: boolean;
  public isRiichiFuriten: boolean;
  public isIppatsuEligible: boolean;
  public pendingRiichiDiscard: boolean;

  constructor(
    isRiichi: boolean = false,
    kitas: readonly Tile[] = [],
    isDoubleRiichi: boolean = false,
    isTemporaryFuriten: boolean = false,
    isRiichiFuriten: boolean = false,
    isIppatsuEligible: boolean = false,
    pendingRiichiDiscard: boolean = false,
  ) {
    this.isRiichi = isRiichi;
    this.kitas = kitas;
    this.isDoubleRiichi = isDoubleRiichi;
    this.isTemporaryFuriten = isTemporaryFuriten;
    this.isRiichiFuriten = isRiichiFuriten;
    this.isIppatsuEligible = isIppatsuEligible;
    this.pendingRiichiDiscard = pendingRiichiDiscard;
  }

  withTemporaryFuriten(value: boolean): PlayerState {
    this.isTemporaryFuriten = value;
    return this;
  }

  withKitas(kitas: readonly Tile[]): PlayerState {
    this.kitas = kitas;
    return this;
  }

  withIppatsuStatus(
    isIppatsuEligible: boolean,
    pendingRiichiDiscard: boolean,
  ): PlayerState {
    this.isIppatsuEligible = isIppatsuEligible;
    this.pendingRiichiDiscard = pendingRiichiDiscard;
    return this;
  }

  clearIppatsuStatus(): PlayerState {
    this.isIppatsuEligible = false;
    this.pendingRiichiDiscard = false;
    return this;
  }

  withRiichiFlags(
    isRiichi: boolean,
    isDoubleRiichi: boolean,
    isIppatsuEligible: boolean,
    pendingRiichiDiscard: boolean,
  ): PlayerState {
    this.isRiichi = isRiichi;
    this.isDoubleRiichi = isDoubleRiichi;
    this.isIppatsuEligible = isIppatsuEligible;
    this.pendingRiichiDiscard = pendingRiichiDiscard;
    return this;
  }

  withRiichiFuriten(value: boolean): PlayerState {
    this.isRiichiFuriten = value;
    return this;
  }

  withIppatsuEligible(value: boolean): PlayerState {
    this.isIppatsuEligible = value;
    return this;
  }

  withDoubleRiichi(value: boolean): PlayerState {
    this.isDoubleRiichi = value;
    return this;
  }

  static default(): PlayerState {
    return new PlayerState();
  }

  static fromInit(init?: PlayerState | PlayerStateInit): PlayerState {
    if (!init) {
      return PlayerState.default();
    }
    if (init instanceof PlayerState) {
      return init;
    }
    return new PlayerState(
      init.isRiichi ?? false,
      init.kitas ?? [],
      init.isDoubleRiichi ?? false,
      init.isTemporaryFuriten ?? false,
      init.isRiichiFuriten ?? false,
      init.isIppatsuEligible ?? false,
      init.pendingRiichiDiscard ?? false,
    );
  }

  clone(): PlayerState {
    return new PlayerState(
      this.isRiichi,
      [...this.kitas],
      this.isDoubleRiichi,
      this.isTemporaryFuriten,
      this.isRiichiFuriten,
      this.isIppatsuEligible,
      this.pendingRiichiDiscard,
    );
  }
}

export class Player {
  public state: PlayerState;

  constructor(
    public id: UdonInt,
    public hand: Hand,
    public discardPool: DiscardPool,
    public score: Score,
    state: PlayerState | PlayerStateInit = PlayerState.default(),
  ) {
    this.state = PlayerState.fromInit(state);
  }

  // Delegate accessors for backward compatibility
  get isRiichi(): boolean {
    return this.state.isRiichi;
  }
  get kitas(): readonly Tile[] {
    return this.state.kitas;
  }
  get isDoubleRiichi(): boolean {
    return this.state.isDoubleRiichi;
  }
  get isTemporaryFuriten(): boolean {
    return this.state.isTemporaryFuriten;
  }
  get isRiichiFuriten(): boolean {
    return this.state.isRiichiFuriten;
  }
  get isIppatsuEligible(): boolean {
    return this.state.isIppatsuEligible;
  }
  get pendingRiichiDiscard(): boolean {
    return this.state.pendingRiichiDiscard;
  }

  draw(tile: Tile): Player {
    this.hand.addTile(tile);
    this.state.withTemporaryFuriten(false);
    return this;
  }

  discard(tile: Tile, isTsumogiri: boolean = false): Player {
    let nextPendingRiichiDiscard = this.pendingRiichiDiscard;
    let nextIppatsuEligible = this.isIppatsuEligible;
    const isRiichiDiscard = this.isRiichi && this.pendingRiichiDiscard;

    if (this.isRiichi) {
      if (this.pendingRiichiDiscard) {
        nextPendingRiichiDiscard = false;
      } else if (this.isIppatsuEligible) {
        nextIppatsuEligible = false;
      }
    }

    this.hand.removeTile(tile);
    this.discardPool.add(tile, isTsumogiri, isRiichiDiscard);
    this.state.withIppatsuStatus(nextIppatsuEligible, nextPendingRiichiDiscard);
    return this;
  }

  declareKita(tile: Tile): Player {
    this.hand.removeTile(tile);
    this.state.withKitas([...this.kitas, tile]);
    return this;
  }

  declareRiichi(
    isDouble: boolean = false,
    stickPoints: UdonInt = RuleSets.forPlayerCount(
      PlayerCount.Four,
    ).riichiStickPoints,
  ): Player {
    if (this.score.value < stickPoints) {
      throw new Error("Not enough points for Riichi");
    }
    this.score.subtract(stickPoints);
    this.state.withRiichiFlags(true, isDouble, true, true);
    return this;
  }

  cancelRiichi(
    stickPoints: UdonInt = RuleSets.forPlayerCount(
      PlayerCount.Four,
    ).riichiStickPoints,
  ): Player {
    if (!this.isRiichi) {
      throw new Error("Player is not in Riichi");
    }
    this.score.add(stickPoints);
    this.state.withRiichiFlags(false, false, false, false);
    return this;
  }

  callPon(discardedTile: Tile, tilesFromHand: Tile[]): Player {
    if (tilesFromHand.length !== 2) {
      throw new Error("Pon requires 2 tiles from hand");
    }

    for (const tile of tilesFromHand) {
      this.hand.removeTile(tile);
    }

    const meld = new Meld("pon", [...tilesFromHand, discardedTile], true);
    this.hand.addMeld(meld);
    this.state.clearIppatsuStatus();

    return this;
  }

  callChi(discardedTile: Tile, tilesFromHand: Tile[]): Player {
    if (tilesFromHand.length !== 2) {
      throw new Error("Chi requires 2 tiles from hand");
    }

    // Validate that the 3 tiles form a valid sequence
    const allTiles = [...tilesFromHand, discardedTile];
    this.validateChiSequence(allTiles);

    for (const tile of tilesFromHand) {
      this.hand.removeTile(tile);
    }

    const meld = new Meld("chi", allTiles, true);
    this.hand.addMeld(meld);
    this.state.clearIppatsuStatus();

    return this;
  }

  private validateChiSequence(tiles: Tile[]): void {
    // Chi requires exactly 3 tiles
    if (tiles.length !== 3) {
      throw new Error("Chi requires exactly 3 tiles");
    }

    // All tiles must be number tiles (not honors) and of the same suit
    const firstTile = tiles[0];
    if (!firstTile) {
      throw new Error("Chi requires exactly 3 tiles");
    }
    const firstSuitIndex = Tile.suitIndexFromKind(firstTile.kind);
    const ranks: UdonInt[] = [];
    for (const tile of tiles) {
      if (!tile.isNumber()) {
        throw new Error(
          "Chi can only be called with number tiles (not honors)",
        );
      }
      if (Tile.suitIndexFromKind(tile.kind) !== firstSuitIndex) {
        throw new Error("Chi requires all tiles to be of the same suit");
      }
      ranks.push(Tile.rankFromKind(tile.kind));
    }

    // Ranks must be consecutive (e.g., 1-2-3, 5-6-7)
    // Sorted as three values: comparing elements of an array read by index is not supported.
    const first = ranks[0];
    const second = ranks[1];
    const third = ranks[2];
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error("Chi requires exactly 3 tiles");
    }
    let rank0 = first;
    let rank1 = second;
    let rank2 = third;
    if (rank1 < rank0) {
      const temp = rank0;
      rank0 = rank1;
      rank1 = temp;
    }
    if (rank2 < rank1) {
      const temp = rank1;
      rank1 = rank2;
      rank2 = temp;
    }
    if (rank1 < rank0) {
      const temp = rank0;
      rank0 = rank1;
      rank1 = temp;
    }
    if (rank1 - rank0 !== 1n || rank2 - rank1 !== 1n) {
      throw new Error(
        `Chi requires three consecutive tiles (e.g., 1-2-3). Got ranks: ${rank0}-${rank1}-${rank2}`,
      );
    }
  }

  callKan(
    discardedTile: Tile,
    tilesFromHand: Tile[],
    type: "ankan" | "minkan" | "kakan",
    handAnalyzer: HandAnalyzer,
    drawnTile: Tile | null = null,
  ): Player {
    if (this.isRiichi) {
      if (
        type !== "ankan" ||
        drawnTile === null ||
        drawnTile.kind !== discardedTile.kind ||
        tilesFromHand.length !== 4
      )
        throw new Error(
          "Cannot declare Kan during Riichi: use the drawn tile for Ankan",
        );
      for (const tile of tilesFromHand)
        if (tile.kind !== drawnTile.kind)
          throw new Error(
            "Cannot declare Kan during Riichi: invalid Ankan tiles",
          );
      // An offline match already put the drawn tile in this hand. The pre-draw
      // 13-tile shape, not that 14-tile hand, determines the locked waits.
      const before = this.hand.clone().removeTile(drawnTile);
      const after = this.hand.clone();
      for (const tile of tilesFromHand) after.removeTile(tile);
      after.addMeld(new Meld("kan", tilesFromHand, false, "ankan"));
      if (
        !RankedKanRules.sameRiichiWaitKinds(
          handAnalyzer.checkTenpai(before).waits,
          handAnalyzer.checkTenpai(after).waits,
        )
      )
        throw new Error(
          "Cannot declare Kan during Riichi: wait tiles must remain unchanged",
        );
    }

    if (type === "minkan") {
      if (tilesFromHand.length !== 3)
        throw new Error("Minkan requires 3 tiles from hand");

      for (const tile of tilesFromHand) {
        this.hand.removeTile(tile);
      }

      const meld = new Meld(
        "kan",
        [...tilesFromHand, discardedTile],
        true,
        "minkan",
      );
      this.hand.addMeld(meld);
      this.state.clearIppatsuStatus();

      return this;
    }

    if (type === "ankan") {
      if (tilesFromHand.length !== 4)
        throw new Error("Ankan requires 4 tiles from hand");

      for (const tile of tilesFromHand) {
        this.hand.removeTile(tile);
      }

      const meld = new Meld("kan", tilesFromHand, false, "ankan");
      this.hand.addMeld(meld);
      this.state.clearIppatsuStatus();

      return this;
    }

    if (type === "kakan") {
      if (tilesFromHand.length !== 1)
        throw new Error("Kakan requires 1 tile from hand");

      // Find the existing Pon
      const tileToAdd = tilesFromHand[0];
      if (!tileToAdd) {
        throw new Error("Kakan requires 1 tile from hand");
      }
      let ponMeldIndex = -1;
      for (let i = 0; i < this.hand.melds.length; i += 1) {
        const meld = this.hand.melds[i];
        if (!meld) {
          continue;
        }
        if (
          meld.type === "pon" &&
          meld.tiles.length > 0 &&
          Tile.firstTile(meld.tiles).kind === tileToAdd.kind
        ) {
          ponMeldIndex = i;
          break;
        }
      }

      if (ponMeldIndex === -1) throw new Error("No matching Pon for Kakan");

      const ponMeld = this.hand.melds[ponMeldIndex];
      if (!ponMeld) throw new Error("No matching Pon for Kakan");
      const newMeld = new Meld(
        "kan",
        [...ponMeld.tiles, tileToAdd],
        true,
        "kakan",
      );

      // Remove tile from hand
      this.hand.removeTile(tileToAdd);

      // Replace Pon with Kan - need new Hand with replaced melds
      const newMelds: Meld[] = [];
      for (let i = 0; i < this.hand.melds.length; i += 1) {
        const existing = this.hand.melds[i];
        if (existing) {
          newMelds.push(i === ponMeldIndex ? newMeld : existing);
        }
      }

      this.hand = new Hand(this.hand.tiles, newMelds);
      this.state.clearIppatsuStatus();

      return this;
    }

    return this;
  }

  setTemporaryFuriten(value: boolean): Player {
    this.state.withTemporaryFuriten(value);
    return this;
  }

  setRiichiFuriten(value: boolean): Player {
    this.state.withRiichiFuriten(value);
    return this;
  }

  setIppatsuEligible(value: boolean): Player {
    this.state.withIppatsuEligible(value);
    return this;
  }

  setDoubleRiichi(value: boolean): Player {
    this.state.withDoubleRiichi(value);
    return this;
  }

  clone(): Player {
    return new Player(
      this.id,
      this.hand.clone(),
      this.discardPool.clone(),
      this.score.clone(),
      this.state.clone(),
    );
  }
}
