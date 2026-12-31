import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";

/**
 * 不変データクラス: 捨て牌状態DTO
 *
 * C#移植時は読み取り専用プロパティを持つクラスとして実装する。
 */
export class DiscardStateDTO {
  /** 牌コード（TileCode: 0-36） */
  public readonly tileCode: UdonInt;
  /** 河で横向きに表示する牌。宣言牌が鳴かれた場合は次の捨て牌 */
  public readonly isRiichi: boolean;
  /** ツモ切りかどうか */
  public readonly isTsumogiri: boolean;

  constructor(tileCode: UdonInt, isRiichi: boolean, isTsumogiri: boolean) {
    this.tileCode = tileCode;
    this.isRiichi = isRiichi;
    this.isTsumogiri = isTsumogiri;
  }

  /**
   * 指定したフィールドを更新した新しい DiscardStateDTO インスタンスを返す
   */
  with(
    tileCode?: UdonInt,
    isRiichi?: boolean,
    isTsumogiri?: boolean,
  ): DiscardStateDTO {
    return new DiscardStateDTO(
      tileCode ?? this.tileCode,
      isRiichi ?? this.isRiichi,
      isTsumogiri ?? this.isTsumogiri,
    );
  }
}
