import { Meld } from "../../core/domain/value-objects/Meld";
import { Tile } from "../../core/domain/value-objects/Tile";
import type { SyncMeld } from "../../core/network/types/SyncState";

/** Local behaviour argument only: one shape tag, then the canonical tile codes. */
export function practiceMeldCodes(melds: readonly SyncMeld[]): string | null {
  let codes = "";
  for (const meld of melds) {
    let tag: string;
    if (meld.type === "CHI") tag = "C";
    else if (meld.type === "PON") tag = "P";
    else if (meld.type === "KAN") {
      if (meld.kanType === "ankan") tag = "A";
      else if (meld.kanType === "kakan") tag = "K";
      else if (meld.kanType === "minkan") tag = "M";
      else return null;
    } else return null;
    if (meld.tiles.length !== (meld.type === "KAN" ? 4 : 3)) return null;
    for (const tile of meld.tiles) {
      if (tile === undefined || tile.length !== 2) return null;
    }
    codes += `${tag}${meld.tiles.join("")}`;
  }
  return codes;
}

export function practiceTiles(codes: string): Tile[] | null {
  if (codes.length % 2 !== 0) return null;
  const tiles: Tile[] = [];
  for (let i = 0; i < codes.length; i += 2) {
    const rank = codes.charAt(i);
    const suit = codes.charAt(i + 1);
    if (suit === "z") {
      if ("1234567".indexOf(rank) < 0) return null;
    } else if ("mps".indexOf(suit) < 0 || "0123456789".indexOf(rank) < 0) {
      return null;
    }
    tiles.push(Tile.parse(codes.slice(i, i + 2)));
  }
  return tiles;
}

export function practiceMelds(codes: string): Meld[] | null {
  const melds: Meld[] = [];
  for (let i = 0; i < codes.length; ) {
    const tag = codes.charAt(i);
    const kan = tag === "A" || tag === "K" || tag === "M";
    const end = i + (kan ? 9 : 7);
    if (end > codes.length) return null;
    const tiles = practiceTiles(codes.slice(i + 1, end));
    if (tiles === null) return null;
    if (kan) {
      const kind = tag === "A" ? "ankan" : tag === "K" ? "kakan" : "minkan";
      melds.push(new Meld("kan", tiles, tag !== "A", kind));
    } else if (tag === "P" || tag === "C") {
      melds.push(new Meld(tag === "P" ? "pon" : "chi", tiles, true));
    } else {
      return null;
    }
    i = end;
  }
  return melds;
}
