/**
 * 同期可能型とビットパッキングユーティリティ（実ロジック）
 *
 * 互換スタブは @ootr/typeudon/stubs に隔離し、
 * こちらは実際のパッキング/変換ロジックを提供する。
 */

import {
  type UdonFloat,
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import { Tile } from "../../core/domain/value-objects/Tile";

export type TileId = UdonInt;
/** 符号なし32ビットの半語、低位が先 */
export type PackedSyncGameState = number[];
export type PackedSyncDelta = bigint[];

export class SyncableTypeTables {
  // =============================================================================
  // タイルID定義
  // =============================================================================

  static tileStringNone(): string {
    return "";
  }

  static tileIdNone(): TileId {
    return UdonTypeConverters.toUdonInt(63);
  }

  /**
   * 文字列表現からタイルIDへの変換
   * Tile.toString()形式（"1m", "0m", "1z"等）を使用
   */
  static tileStringToId(tileStr: string): TileId {
    if (!tileStr || tileStr.length === 0) {
      return SyncableTypeTables.tileIdNone();
    }

    const code = Tile.codeForString(tileStr);
    if (code === null) {
      throw new Error(`Unknown tile string: ${tileStr}`);
    }
    return UdonTypeConverters.toUdonInt(code);
  }

  /**
   * タイルIDから文字列表現への変換
   */
  static tileIdToString(tileId: TileId): string {
    const id = Number(tileId);

    if (id === Number(SyncableTypeTables.tileIdNone())) {
      return SyncableTypeTables.tileStringNone();
    }

    const name = Tile.stringForCode(id);
    if (name === null) {
      throw new Error(`Unmapped tile ID ${tileId} - data corruption detected`);
    }
    return name;
  }

  // =============================================================================
  // フォーマットバージョン定数
  // =============================================================================

  /** PackedSyncGameStateのフォーマットバージョン */
  static packedFormatVersion(): UdonInt {
    return UdonTypeConverters.toUdonInt(8);
  }

  /** NULL PIDの値（CPUプレイヤー） */
  static nullPid(): UdonInt {
    return UdonTypeConverters.toUdonInt(0xffff);
  }
}

// =============================================================================
// ビットストリームユーティリティ
// =============================================================================

/**
 * ビットストリームライター
 *
 * LSB-firstで符号なし32ビットの半語（低位が先）にビットを書き込むユーティリティ。
 * typeudon は bigint を十進文字列で持つので、シフトとマスクを bigint で行うと
 * 1回の書き込みが約1msかかる。半語は number のまま、2のべき乗の乗除算で扱う。
 */
/**
 * 2^n for 0 <= n <= 32. A table, not
 * `Math.pow`: the compiler refuses a host math call inside a `try`, and packing runs in one.
 */
function pow2(n: number): number {
  const table = POW2;
  const value = n >= 0 && n <= 32 ? table[n] : undefined;
  if (value === undefined) {
    throw new Error(`2^${n} is outside the bit stream table`);
  }
  return value;
}

const POW2: number[] = [
  1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768,
  65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216,
  33554432, 67108864, 134217728, 268435456, 536870912, 1073741824, 2147483648,
  4294967296,
];

export class BitStreamWriter {
  private halves: number[] = [];
  private bitOffset = 0;

  /**
   * 値を指定ビット幅で書き込む
   * @param value - 書き込む値（0以上の整数）
   * @param bitWidth - ビット幅（32まで）
   */
  writeBits(value: UdonInt, bitWidth: UdonInt): void {
    this.writeUnsigned(Number(value), Number(bitWidth));
  }

  /**
   * 53ビット未満の値を64ビット幅で書き込む（時刻のミリ秒）
   * @param value - 書き込む値（0以上 2^53 未満の整数）
   */
  writeBits64(value: number): void {
    if (value < 0 || value >= 9007199254740992) {
      throw new Error(`Value ${value} out of range for 64 bits`);
    }
    const high = Math.floor(value / 4294967296);
    this.writeUnsigned(value - high * 4294967296, 32);
    this.writeUnsigned(high, 32);
  }

  private writeUnsigned(value: number, bitWidth: number): void {
    const limit = pow2(bitWidth);
    if (bitWidth > 32 || value < 0 || value >= limit) {
      throw new Error(`Value ${value} out of range for ${bitWidth} bits`);
    }

    let remaining = bitWidth;
    let rest = value;
    let currentBitOffset = this.bitOffset;

    while (remaining > 0) {
      const halfIndexInt = UdonTypeConverters.toUdonInt(
        Math.floor(currentBitOffset / 32),
      );
      // The bounds are what lets the compiler prove the half write below stays inside the array
      // it just grew; 2^21 halves is far above any packed event.
      if (halfIndexInt < 0n || halfIndexInt > 2097152n) {
        throw new Error(`Bit offset ${currentBitOffset} out of range`);
      }
      const halfIndex = Number(halfIndexInt);
      const bitInHalf = currentBitOffset % 32;
      const bitsToWrite = Math.min(remaining, 32 - bitInHalf);

      const halves = this.halves;
      while (halves.length <= halfIndex) {
        halves.push(0);
      }

      const chunkLimit = pow2(bitsToWrite);
      const chunk = rest % chunkLimit;
      const half = halves[halfIndex];
      if (half === undefined) {
        throw new Error(`Missing half at index ${halfIndex}`);
      }
      halves[halfIndex] = half + chunk * pow2(bitInHalf);

      rest = Math.floor(rest / chunkLimit);
      remaining -= bitsToWrite;
      currentBitOffset += bitsToWrite;
    }

    this.bitOffset = currentBitOffset;
  }

  /**
   * 符号付き整数を書き込む（two's complement）
   * @param value - 書き込む値
   * @param bitWidth - ビット幅
   */
  writeSignedBits(value: UdonInt, bitWidth: UdonInt): void {
    const val = Number(value);
    const width = Number(bitWidth);
    const maxPositive = pow2(width - 1) - 1;
    const minNegative = -pow2(width - 1);

    if (val > maxPositive || val < minNegative) {
      throw new Error(
        `Signed value ${val} out of range for ${width} bits (${minNegative} to ${maxPositive})`,
      );
    }

    // Two's complementに変換
    this.writeUnsigned(val < 0 ? pow2(width) + val : val, width);
  }

  /**
   * タイルIDを書き込む（6ビット）
   * @param tileStr - タイル文字列（空文字の場合はNONE）
   */
  writeTileId(tileStr: string): void {
    const tileIdBits = 6n as UdonInt;
    if (tileStr.length === 0) {
      this.writeBits(SyncableTypeTables.tileIdNone(), tileIdBits);
      return;
    }

    const tileId = SyncableTypeTables.tileStringToId(tileStr);
    this.writeBits(tileId, tileIdBits);
  }

  /** 書き込んだ半語（末尾の未使用ビットは0）。同期変数が運ぶ形 */
  getHalves(): number[] {
    const result: number[] = [];
    for (const half of this.halves) {
      if (half === undefined) {
        throw new Error("Missing half in bit stream");
      }
      result.push(half);
    }
    return result;
  }

  /**
   * 64ビットのワード列で取得（末尾の未使用ビットは0）。イベントは2ワードに収まる
   * ので、ここで使う bigint の演算は少ない。
   */
  getResult(): bigint[] {
    const result: bigint[] = [];
    for (let i = 0; i < this.halves.length; i += 2) {
      const low = this.halves[i];
      const high = i + 1 < this.halves.length ? this.halves[i + 1] : 0;
      if (low === undefined || high === undefined) {
        throw new Error("Missing half in bit stream");
      }
      result.push(
        (BigInt(UdonTypeConverters.numberToUdonLong(high)) << 32n) |
          BigInt(UdonTypeConverters.numberToUdonLong(low)),
      );
    }
    return result;
  }

  /** 現在のビットオフセットを取得 */
  getBitOffset(): UdonInt {
    return UdonTypeConverters.toUdonInt(this.bitOffset);
  }
}

/**
 * ビットストリームリーダー
 *
 * LSB-firstで半語（符号なし32ビット、低位が先）からビットを読み取るユーティリティ。
 */
export class BitStreamReader {
  private readonly halves: number[];
  private bitOffset = 0;

  constructor(packed: number[]) {
    const normalized: number[] = [];
    for (const half of packed) {
      // The packed array arrives through an exported variable whose elements the caller marks
      // present one by one, so the compiler cannot assume a hole-free array.
      if (half === undefined) {
        throw new Error("Packed data has a missing half");
      }
      normalized.push(half);
    }
    this.halves = normalized;
  }

  /** 64ビットのワード列（イベント）から作る */
  static fromWords(words: bigint[]): BitStreamReader {
    const halves: number[] = [];
    for (const word of words) {
      if (word === undefined) {
        throw new Error("Packed data has a missing word");
      }
      const unsigned = BigInt.asUintN(64, word);
      halves.push(Number(unsigned & 0xffffffffn));
      halves.push(Number(unsigned >> 32n));
    }
    return new BitStreamReader(halves);
  }

  /**
   * 指定ビット幅で値を読み取る。64ビットまで読めるが、2^53 以上の値は丸められる
   * （時刻のミリ秒だけが32ビットを超える）。
   * @param bitWidth - ビット幅
   * @returns 読み取った値
   */
  readBits(bitWidth: UdonInt): number {
    const width = Number(bitWidth);
    if (width > 32) {
      const low = this.readUnsigned(32);
      return low + this.readUnsigned(width - 32) * 4294967296;
    }
    return this.readUnsigned(width);
  }

  private readUnsigned(bitWidth: number): number {
    let result = 0;
    let remaining = bitWidth;
    let resultBitOffset = 0;
    let currentBitOffset = this.bitOffset;

    while (remaining > 0) {
      const halfIndex = Math.floor(currentBitOffset / 32);
      const bitInHalf = currentBitOffset % 32;
      const bitsToRead = Math.min(remaining, 32 - bitInHalf);

      if (halfIndex >= this.halves.length) {
        throw new Error(
          `Attempted to read past end of packed data at bit ${currentBitOffset}`,
        );
      }

      const half = this.halves[halfIndex];
      if (half === undefined) {
        throw new Error(
          `Attempted to read a missing half at bit ${currentBitOffset}`,
        );
      }
      const chunk = Math.floor(half / pow2(bitInHalf)) % pow2(bitsToRead);

      result += chunk * pow2(resultBitOffset);

      remaining -= bitsToRead;
      resultBitOffset += bitsToRead;
      currentBitOffset += bitsToRead;
    }

    this.bitOffset = currentBitOffset;
    return result;
  }

  /**
   * 符号付き整数を読み取る（two's complement）
   * @param bitWidth - ビット幅
   * @returns 読み取った値
   */
  readSignedBits(bitWidth: UdonInt): number {
    const unsigned = this.readBits(bitWidth);
    const width = Number(bitWidth);
    if (unsigned >= pow2(width - 1)) {
      // 負の値：two's complementから復元
      return unsigned - pow2(width);
    }
    return unsigned;
  }

  /**
   * タイルIDを読み取る（6ビット）
   * @returns タイル文字列（NONEの場合は空文字）
   */
  readTileId(): string {
    const tileIdBits = 6n as UdonInt;
    const tileId = UdonTypeConverters.toUdonInt(this.readBits(tileIdBits));

    // Reserved range check
    if (tileId >= 37n && tileId <= 62n) {
      throw new Error(
        `Reserved tile ID ${tileId} encountered - full sync required`,
      );
    }

    return SyncableTypeTables.tileIdToString(tileId);
  }

  /** 現在のビットオフセットを取得 */
  getBitOffset(): UdonInt {
    return UdonTypeConverters.toUdonInt(this.bitOffset);
  }

  /** 残りビット数を取得 */
  getRemainingBits(): UdonInt {
    return UdonTypeConverters.toUdonInt(
      this.halves.length * 32 - this.bitOffset,
    );
  }
}

// =============================================================================
// 手牌ソート用ユーティリティ
// =============================================================================

export class SyncableTypeHelpers {
  // =============================================================================
  // 手牌ソート用ユーティリティ
  // =============================================================================
  /**
   * 手牌ソート用のタイルID順序
   *
   * mpsz順、数牌は 1,2,3,4,5,0,6,7,8,9（0は赤5）
   */
  static getTileSortOrder(tileStr: string): UdonFloat {
    const tileId = SyncableTypeTables.tileStringToId(tileStr);

    // 赤ドラは対応する5と6の間に配置
    if (tileStr === "0m") return UdonTypeConverters.toUdonFloat(4.5); // M5とM6の間
    if (tileStr === "0p") return UdonTypeConverters.toUdonFloat(13.5); // P5とP6の間
    if (tileStr === "0s") return UdonTypeConverters.toUdonFloat(22.5); // S5とS6の間

    return UdonTypeConverters.toUdonFloat(Number(tileId));
  }

  /**
   * 手牌をソートする
   * @param tiles - タイル文字列配列
   * @returns ソートされた配列（新しい配列を返す）
   */
  static sortHandTiles(tiles: string[]): string[] {
    const sorted = [...tiles];
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = 0; j < sorted.length - 1; j += 1) {
        const left = sorted[j];
        const right = sorted[j + 1];
        if (left === undefined || right === undefined) continue;
        if (SyncableTypeHelpers.compareTileSortOrder(left, right) > 0) {
          sorted[j] = right;
          sorted[j + 1] = left;
        }
      }
    }
    return sorted;
  }

  private static compareTileSortOrder(a: string, b: string): UdonFloat {
    return UdonTypeConverters.toUdonFloat(
      SyncableTypeHelpers.getTileSortOrder(a) -
        SyncableTypeHelpers.getTileSortOrder(b),
    );
  }
}
