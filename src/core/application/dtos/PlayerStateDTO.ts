import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { DiscardStateDTO } from "./DiscardStateDTO";

/**
 * 不変データクラス: 副露状態DTO
 *
 * C#移植時は読み取り専用プロパティを持つクラスとして実装する。
 */
export class MeldStateDTO {
  public readonly type: "chi" | "pon" | "kan" | "pair";
  public readonly tiles: readonly UdonInt[];
  public readonly isOpen: boolean;
  public readonly kanType?: "ankan" | "minkan" | "kakan";
  /** 鳴き元プレイヤーインデックス（暗槓などの非公開は null） */
  public readonly sourcePlayerIndex: UdonInt | null;

  constructor(
    type: "chi" | "pon" | "kan" | "pair",
    tiles: readonly UdonInt[],
    isOpen: boolean,
    kanType?: "ankan" | "minkan" | "kakan",
    sourcePlayerIndex: UdonInt | null = null,
  ) {
    this.type = type;
    this.tiles = tiles;
    this.isOpen = isOpen;
    this.kanType = kanType;
    this.sourcePlayerIndex = sourcePlayerIndex;
  }

  /**
   * 指定したフィールドを更新した新しい MeldStateDTO インスタンスを返す
   */
  with(
    type?: "chi" | "pon" | "kan" | "pair",
    tiles?: readonly UdonInt[],
    isOpen?: boolean,
    kanType?: "ankan" | "minkan" | "kakan",
    sourcePlayerIndex?: UdonInt | null,
  ): MeldStateDTO {
    return new MeldStateDTO(
      type ?? this.type,
      tiles ?? this.tiles,
      isOpen ?? this.isOpen,
      kanType ?? this.kanType,
      sourcePlayerIndex ?? this.sourcePlayerIndex,
    );
  }
}

/**
 * 不変データクラス: プレイヤー状態DTO
 *
 * C#移植時は読み取り専用プロパティを持つクラスとして実装する。
 */
export class PlayerStateDTO {
  public readonly index: UdonInt;
  public readonly name: string;
  public readonly score: UdonInt;
  public readonly hand: readonly UdonInt[]; // Hidden if not current player or revealed
  public readonly discards: readonly DiscardStateDTO[];
  public readonly melds: readonly MeldStateDTO[];
  public readonly kitas: readonly UdonInt[];
  public readonly isRiichi: boolean;
  public readonly wind: string;
  public readonly isTemporaryFuriten: boolean;
  public readonly isRiichiFuriten: boolean;
  public readonly isIppatsuEligible: boolean;

  constructor(
    index: UdonInt,
    name: string,
    score: UdonInt,
    hand: readonly UdonInt[],
    discards: readonly DiscardStateDTO[],
    melds: readonly MeldStateDTO[],
    kitas: readonly UdonInt[],
    isRiichi: boolean,
    wind: string,
    isTemporaryFuriten: boolean,
    isRiichiFuriten: boolean,
    isIppatsuEligible: boolean,
  ) {
    this.index = index;
    this.name = name;
    this.score = score;
    this.hand = hand;
    this.discards = discards;
    this.melds = melds;
    this.kitas = kitas;
    this.isRiichi = isRiichi;
    this.wind = wind;
    this.isTemporaryFuriten = isTemporaryFuriten;
    this.isRiichiFuriten = isRiichiFuriten;
    this.isIppatsuEligible = isIppatsuEligible;
  }

  /**
   * 指定したフィールドを更新した新しい PlayerStateDTO インスタンスを返す
   */
  with(
    index?: UdonInt,
    name?: string,
    score?: UdonInt,
    hand?: readonly UdonInt[],
    discards?: readonly DiscardStateDTO[],
    melds?: readonly MeldStateDTO[],
    kitas?: readonly UdonInt[],
    isRiichi?: boolean,
    wind?: string,
    isTemporaryFuriten?: boolean,
    isRiichiFuriten?: boolean,
    isIppatsuEligible?: boolean,
  ): PlayerStateDTO {
    return new PlayerStateDTO(
      index ?? this.index,
      name ?? this.name,
      score ?? this.score,
      hand ?? this.hand,
      discards ?? this.discards,
      melds ?? this.melds,
      kitas ?? this.kitas,
      isRiichi ?? this.isRiichi,
      wind ?? this.wind,
      isTemporaryFuriten ?? this.isTemporaryFuriten,
      isRiichiFuriten ?? this.isRiichiFuriten,
      isIppatsuEligible ?? this.isIppatsuEligible,
    );
  }
}
