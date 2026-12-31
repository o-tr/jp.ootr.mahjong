import type { UdonInt } from "@ootr/typeudon/stubs/UdonTypes";
import type { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { MatchRules } from "../../domain/services/MatchRules";
import { Hand } from "../../domain/value-objects/Hand";
import { Tile, type TileCode } from "../../domain/value-objects/Tile";
import { DiscardResponseWindow } from "../../network/logic/DiscardResponseWindow";
import { PlayerCount } from "../../network/types/PlayerCount";
import { type SyncGameState, SyncRules } from "../../network/types/SyncState";
import { calledDiscardCode } from "../../network/utils/CalledDiscard";
import { StateSerializer } from "../../network/utils/StateSerializer";
import {
  discardFuritenText,
  type VisibleWait,
  type VisibleWaitTiles,
  type WaitAdvice,
  WaitAdvicePresenter,
  type WaitFuritenInput,
  type WaitShapeText,
} from "../presenters/WaitAdvice";
import type { NetworkTurnContextHelper } from "./NetworkTurnContextHelper";

export class NetworkWaitAdvice {
  private readonly presenter: WaitAdvicePresenter;
  private lastKey = "";
  private lastSeat: UdonInt | null = null;
  private lastPlayer = "";
  private lastRound = "";
  private lastAnalysis: WaitAdvice | null = null;
  private englishText = "";
  private japaneseText = "";

  constructor(analyzer: HandAnalyzerDecompositionService) {
    this.presenter = new WaitAdvicePresenter(analyzer);
  }

  clear(): void {
    this.lastKey = "";
    this.lastSeat = null;
    this.lastPlayer = "";
    this.lastRound = "";
    this.lastAnalysis = null;
    this.englishText = "";
    this.japaneseText = "";
  }

  /** An accepted roster/hand transition can revoke the old view without a new click. */
  observeAcceptedState(state: SyncGameState): void {
    const seat = this.lastSeat;
    if (seat === null) return;
    const slot = state.slots[Number(seat)];
    if (
      state.phase !== "playing" ||
      slot === undefined ||
      slot.pid !== this.lastPlayer ||
      waitRoundKey(state) !== this.lastRound
    )
      this.clear();
  }

  describe(
    state: SyncGameState,
    seat: UdonInt,
    turn: NetworkTurnContextHelper,
    english: boolean,
  ): string {
    this.observeAcceptedState(state);
    if (state.phase !== "playing") return "";
    const slots = state.slots;
    const own = slots[Number(seat)];
    if (own === undefined || own.pid === null) return "";
    const player = own.pid;
    const concealed = StateSerializer.deserializeTiles(own.hand);
    const drawn = own.drawnTile === null ? null : Tile.parse(own.drawnTile);
    const melds = turn.convertSyncMelds(own.melds);
    const rivers: Tile[][] = [];
    const otherMelds: Tile[][] = [];
    const kita: Tile[] = [];
    const ownDiscards = StateSerializer.deserializeTiles(own.disc);
    let missingOwnDiscard = false;
    let closed = true;
    for (const meld of own.melds) if (!meld.concealed) closed = false;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot === undefined) continue;
      rivers.push(StateSerializer.deserializeTiles(slot.disc));
      for (const tile of StateSerializer.deserializeTiles(slot.kitas))
        kita.push(tile);
      if (i === Number(seat)) continue;
      for (const meld of slot.melds) {
        // The exposed faces of an ankan already identify all four tile kinds.
        // WaitAdvice counts kinds, never which concealed copy is a red five.
        otherMelds.push(StateSerializer.deserializeTiles(meld.tiles));
        if (meld.concealed) continue;
        // History restores the transferred discard; visibility still counts
        // it only in the meld. This is the same provenance used to reject ron.
        const called = calledDiscardCode(meld, seat);
        if (called !== undefined) ownDiscards.push(Tile.parse(called));
        else if (
          meld.source === seat ||
          meld.source === undefined ||
          meld.source < 0n ||
          Number(meld.source) >= slots.length ||
          Number(meld.source) === i
        ) {
          missingOwnDiscard = true;
        }
      }
    }

    // A normal pending discard is already in its river. The added/closed
    // kan tile is published for the response window before the meld commits.
    // Our own declared tile is already counted from the viewer's held tiles.
    const pending = state.pending;
    // During a North offer the publicly declared copy is still held by
    // its owner. Others see it neither in the river nor in committed kita.
    if (
      pending !== null &&
      pending.type === "ron" &&
      pending.tile === "4z" &&
      state.playerCount === PlayerCount.Three &&
      pending.fromPlayer !== seat &&
      pending.fromPlayer === state.current &&
      DiscardResponseWindow.active(state) !== null
    ) {
      const declaration = state.lastAction;
      if (
        declaration !== null &&
        declaration.type === "kita" &&
        declaration.playerIndex === pending.fromPlayer &&
        declaration.tile === pending.tile
      )
        kita.push(Tile.parse(pending.tile));
    }
    const pendingKanTile =
      pending !== null &&
      pending.type === "chankan" &&
      pending.fromPlayer !== seat
        ? Tile.parse(pending.tile)
        : null;

    const allowed: TileCode[] = [];
    if (
      Number(state.current) === Number(seat) &&
      state.pending === null &&
      drawn !== null &&
      MatchRules.canRiichi(
        SyncRules.resolve(state),
        own.score,
        own.riichi,
        closed,
        state.wallCount,
      )
    ) {
      const forbidden = turn.getForbiddenDiscards(state, seat);
      for (const tile of concealed) {
        if (!forbidden.includes(tile.code)) allowed.push(tile.code);
      }
      if (!forbidden.includes(drawn.code)) allowed.push(drawn.code);
    }

    const hand = new Hand(concealed, melds);
    const visible: VisibleWaitTiles = {
      rivers,
      opponentMelds: otherMelds,
      pendingKan:
        pendingKanTile === null || pending === null
          ? null
          : this.pendingKanVisibility(
              state,
              pending.fromPlayer,
              pendingKanTile,
            ),
      kita,
      doraIndicators: StateSerializer.deserializeTiles(state.doraIndicators),
    };
    const furiten: WaitFuritenInput = {
      ownDiscardHistory: ownDiscards,
      temporary: own.furiten,
      riichiPass: own.riichiFuriten,
    };
    // A committed chi/pon requires an own discard without a separate draw.
    // The resulting waits cannot be known until that discard is chosen.
    let awaitingPostCallDiscard = false;
    if (drawn === null && pending === null && state.current === seat) {
      const last = state.lastAction;
      awaitingPostCallDiscard =
        last !== null &&
        last.playerIndex === seat &&
        (last.type === "chi" || last.type === "pon");
    }
    // Cache the analyzed inputs, not opaque transport versions or foreign hands.
    // Pending offers and authorization are still interpreted before a hit.
    const key = waitInputKey(
      hand,
      visible,
      furiten,
      allowed,
      state.playerCount,
      seat,
      drawn,
      awaitingPostCallDiscard,
      missingOwnDiscard,
    );
    let advice = this.lastAnalysis;
    if (advice === null || key !== this.lastKey) {
      advice = this.presenter.analyze(
        hand,
        visible,
        furiten,
        allowed,
        state.playerCount,
        drawn,
      );
      this.lastAnalysis = advice;
      this.lastKey = key;
      this.lastSeat = seat;
      this.lastPlayer = player;
      this.lastRound = waitRoundKey(state);
      this.englishText = "";
      this.japaneseText = "";
    }
    const cached = english ? this.englishText : this.japaneseText;
    if (cached !== "") return cached;
    const text = describeWaitAdvice(
      this.presenter.shapeList(hand, advice.waits, drawn, english),
      advice,
      drawn !== null,
      awaitingPostCallDiscard,
      english,
      missingOwnDiscard,
    );
    if (english) this.englishText = text;
    else this.japaneseText = text;
    return text;
  }

  private pendingKanVisibility(
    state: SyncGameState,
    source: UdonInt,
    tile: Tile,
  ): VisibleWaitTiles["pendingKan"] {
    const offered = { tile, copies: 1 };
    const slots = state.slots;
    const declarer = slots[Number(source)];
    if (
      declarer === undefined ||
      source !== state.current ||
      source < 0n ||
      source >= state.playerCount ||
      slots.length !== Number(state.playerCount) ||
      state.lastActionSeq <= 0n ||
      !SyncRules.isValid(state) ||
      DiscardResponseWindow.active(state) === null ||
      declarer.melds.length > 4
    )
      return offered;

    // A current supported snapshot contains the full committed meld list.
    // Self-kan is either ankan or an upgrade of a still-public pon. Check
    // the declaration from the public groups only, never its held tiles.
    for (const meld of declarer.melds) {
      if (meld.tiles.length !== (meld.type === "KAN" ? 4 : 3)) return offered;
      if (meld.concealed) {
        if (meld.type !== "KAN" || meld.kanType !== "ankan") return offered;
        continue;
      }
      const from = meld.source;
      if (
        from === undefined ||
        from < 0n ||
        from >= state.playerCount ||
        from === source
      )
        return offered;
      if (meld.type === "PON") {
        const first = meld.tiles[0];
        if (first === undefined) return offered;
        const kind = Tile.parse(first).kind;
        if (kind === tile.kind) return offered;
        for (const member of meld.tiles) {
          if (member === undefined || Tile.parse(member).kind !== kind)
            return offered;
        }
      }
    }
    return { tile, copies: 4 };
  }
}

// Only public round/rule metadata participates. Never key off the private wall seed.
function waitRoundKey(state: SyncGameState): string {
  return `${state.ruleId}:${state.ruleVersion}:${state.wind}:${state.round}:${state.honba}`;
}

/** Token sequences are unambiguous: tile codes are integers, not raw strings. */
function tileKey(tiles: readonly Tile[]): string {
  let key = "";
  for (const tile of tiles) key += `${tile.code},`;
  return key;
}

function waitInputKey(
  hand: Hand,
  visible: VisibleWaitTiles,
  furiten: WaitFuritenInput,
  allowed: readonly TileCode[],
  count: PlayerCount,
  seat: UdonInt,
  drawn: Tile | null,
  awaitingPostCallDiscard: boolean,
  missingOwnDiscard: boolean,
): string {
  let key = `${hand.getCacheKey()};${count};${seat};${drawn === null ? "" : String(drawn.code)};${awaitingPostCallDiscard};${missingOwnDiscard};${furiten.temporary};${furiten.riichiPass};`;
  for (const code of allowed) key += `${code},`;
  const history = furiten.ownDiscardHistory;
  key += history === null ? ";unknown" : `;${tileKey(history)}`;
  for (const river of visible.rivers) key += `;${tileKey(river)}`;
  for (const meld of visible.opponentMelds) key += `;${tileKey(meld)}`;
  const kan = visible.pendingKan;
  if (kan !== null) key += `;${kan.tile.code}:${kan.copies}`;
  return `${key};${tileKey(visible.kita)};${tileKey(visible.doraIndicators)}`;
}

function waitList(waits: readonly VisibleWait[]): string {
  let result = "";
  for (const wait of waits) {
    if (result !== "") result += "  ";
    result += `${Tile.fromKind(wait.kind).toString()}×${wait.remaining}`;
  }
  return result;
}

function describeWaitAdvice(
  shapes: WaitShapeText,
  advice: WaitAdvice,
  beforeDraw: boolean,
  awaitingPostCallDiscard: boolean,
  english: boolean,
  missingOwnDiscard: boolean,
): string {
  const title = english
    ? beforeDraw
      ? "Waits before draw"
      : "Waits"
    : beforeDraw
      ? "ツモ前の待ち"
      : "待ち牌";
  const waits = waitList(advice.waits);
  let result = awaitingPostCallDiscard
    ? english
      ? "Waits will be shown after your discard"
      : "待ち牌は打牌後に表示します"
    : `${title}: ${waits || (english ? "none" : "なし")}`;
  if (shapes.waits !== "")
    result += `\n${english ? "Shapes" : "待ち形"}: ${shapes.waits}`;
  if (shapes.drawn !== "")
    result += `\n${english ? "Drawn-tile shape" : "ツモ牌の待ち形"}: ${shapes.drawn}`;
  result += english
    ? "\nShape only • counts are visible-copy limits"
    : "\n形のみ・枚数は見えている牌からの上限";
  const history = advice.furiten.matchingDiscards;
  if (missingOwnDiscard || history === null) {
    result += english
      ? "\nDiscard history incomplete"
      : "\n捨て牌振聴は一部未確認";
  }
  const discardReason = discardFuritenText(
    advice.waits,
    history,
    english,
    "current",
  );
  if (discardReason !== "") result += `\n${discardReason}`;
  if (advice.furiten.temporary)
    result += english ? "\nTemporary furiten" : "\n同巡振聴";
  if (advice.furiten.riichiPass)
    result += english ? "\nRiichi-pass furiten" : "\n立直後振聴";
  if (advice.riichiDiscards.length > 0) {
    result += english ? "\nRiichi discards:" : "\n立直できる打牌:";
    for (const entry of advice.riichiDiscards) {
      result += `\n${Tile.fromCode(entry.discard).toString()} → ${waitList(entry.waits)}`;
      result += discardFuritenText(
        entry.waits,
        entry.matchingDiscards,
        english,
        "candidate",
      );
    }
  }
  return result;
}
