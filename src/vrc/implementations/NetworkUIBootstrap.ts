/**
 * NetworkUIBootstrap
 *
 * VRChat上でNetworkGameOrchestratorとUI/入力を接続する初期化クラス。
 */

import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";
import {
  SerializeField,
  UdonBehaviour,
} from "@ootr/typeudon/stubs/UdonDecorators";
import {
  type UdonInt,
  UdonTypeConverters,
} from "@ootr/typeudon/stubs/UdonTypes";
import {
  type GameObject,
  Quaternion,
  type TextMeshPro,
  Time,
} from "@ootr/typeudon/stubs/UnityTypes";
import { Networking } from "@ootr/typeudon/stubs/VRChatTypes";
import {
  PublicTableV1,
  projectCommittedPublicTileInventory,
} from "../../core/application/integration/PublicTableV1";
import type { NetworkGameOrchestrator } from "../../core/application/orchestrators/NetworkGameOrchestrator";
import { NetworkTurnRules } from "../../core/application/orchestrators/NetworkTurnRules";
import { ActionCountdown } from "../../core/application/presenters/ActionCountdown";
import {
  type PlacementRound,
  PublicPlacement,
} from "../../core/application/presenters/PublicPlacement";
import { RuleSets } from "../../core/config/RuleSet";
import { GameLength } from "../../core/domain/value-objects/GameLength";
import { Tile } from "../../core/domain/value-objects/Tile";
import type { INetworkAdapter } from "../../core/network/adapters/INetworkAdapter";
import { lobbyViewOf } from "../../core/network/types/LobbyView";
import { NetworkGameStateListener } from "../../core/network/types/NetworkAdapterListeners";
import { PlayerCount } from "../../core/network/types/PlayerCount";
import { PlayerIndexHelpers } from "../../core/network/types/PlayerIndex";
import type { SyncGameState } from "../../core/network/types/SyncState";
import type { VRChatNetworkAdapterBridge } from "../adapters/VRChatNetworkAdapterBridge";
import {
  closingPlacementLabel,
  standingsSelfLabel,
} from "../localization/TableLabels";
import { practiceMeldCodes } from "./PracticeShantenMelds";
import type { VRChatGameRenderer } from "./VRChatGameRenderer";
import type { VRChatInputController } from "./VRChatInputController";
import type { VRChatLobbyUI } from "./VRChatLobbyUI";
import type { VRChatPracticeShanten } from "./VRChatPracticeShanten";
import type { VRChatResultDisplay } from "./VRChatResultDisplay";
import type { VRChatTileRenderer } from "./VRChatTileRenderer";

// The role is decided once `Networking.IsNetworkSettled` is true.
// It is polled with a delayed event, never per frame. If the signal never comes (an environment
// that does not report it), the game starts anyway after the cap: a table that never starts is
// worse than one that starts on what it has.
const SETTLE_POLL_SECONDS = 0.25;
const SETTLE_MAX_POLLS = 40;

class BootstrapStateListener extends NetworkGameStateListener {
  constructor(private readonly bootstrap: NetworkUIBootstrap) {
    super();
  }

  override onNetworkGameStateChanged(state: SyncGameState): void {
    this.bootstrap.handleSyncStateChanged(state);
  }

  override onNetworkSeatNamesChanged(state: SyncGameState): void {
    this.bootstrap.handleSeatNamesChanged(state);
  }
}

@UdonBehaviour()
export class NetworkUIBootstrap extends TypeUdonBehaviour {
  @SerializeField
  private bridge: VRChatNetworkAdapterBridge | null = null;

  @SerializeField
  private gameRenderer: VRChatGameRenderer | null = null;

  @SerializeField
  private tileRenderer: VRChatTileRenderer | null = null;

  @SerializeField
  private inputController: VRChatInputController | null = null;

  @SerializeField
  private seatControls: GameObject | null = null;

  @SerializeField
  private playSettings: GameObject | null = null;

  @SerializeField
  private resultControls: GameObject | null = null;

  /** Round, status and result displays: shown to everyone, turned to the local seat. */
  @SerializeField
  private seatDisplays: GameObject | null = null;

  private shownControlSeat = -2;
  private showPlaySettings = false;

  @SerializeField
  private playerCount: PlayerCount = PlayerCount.Four;

  @SerializeField
  private timeoutSeconds: UdonInt = UdonTypeConverters.toUdonInt(0);

  @SerializeField
  private sharedDeadlines = false;

  @SerializeField
  private callSeconds: UdonInt = UdonTypeConverters.toUdonInt(0);

  @SerializeField
  private bankSeconds: UdonInt = UdonTypeConverters.toUdonInt(0);

  @SerializeField
  private initialScore: UdonInt = UdonTypeConverters.toUdonInt(-1);

  // A fresh authority chooses the length once; adopted tables keep the synced preset.
  @SerializeField
  private eastOnly = false;

  @SerializeField
  private orchestrator: NetworkGameOrchestrator | null = null;

  @SerializeField
  private liveStandingsText: TextMeshPro | null = null;

  @SerializeField
  private closingPlacementText: TextMeshPro | null = null;

  @SerializeField
  private lobbyUI: VRChatLobbyUI | null = null;

  @SerializeField
  private winDetailDisplay: VRChatResultDisplay | null = null;

  @SerializeField
  private actionCountdownText: TextMeshPro | null = null;

  @SerializeField
  private allowPracticeShanten = false;

  // Practice mode requires explicit opt-in and a separate local panel.
  @SerializeField
  private practiceShanten: VRChatPracticeShanten | null = null;

  private practiceDrawIndex: UdonInt | null = null;
  private practiceTurnRules: NetworkTurnRules | null = null;

  private readonly actionCountdown = new ActionCountdown();
  private liveStandingsJapanese = "";
  private liveStandingsEnglish = "";
  private closingPlacementKey = "";
  private closingPlacementJapanese = "";
  private closingPlacementEnglish = "";
  private shownWinDetailId: UdonInt | null = null;
  private adapter: INetworkAdapter | null = null;
  private roundStatusLanguageReady = false;
  private loggedSeat = -2;
  private settlePolls = 0;
  private readonly stateListener: NetworkGameStateListener;

  constructor() {
    super();
    this.stateListener = new BootstrapStateListener(this);
  }

  Start(): void {
    this.initialize();
  }

  override Update(): void {
    if (this.actionCountdown.version !== null) this.refreshCountdown();
  }

  private refreshCountdown(): void {
    const label = this.actionCountdownText;
    if (label === null) return;
    // `initialize` reports a missing reference; this runs every frame.
    const { orchestrator, inputController } = this;
    if (orchestrator === null || inputController === null) return;
    const version = this.actionCountdown.version;
    const remaining =
      version === null
        ? -1
        : orchestrator.getLocalActionRemainingMs(
            version,
            this.actionCountdown.startMs,
          );
    const text = this.actionCountdown.update(
      remaining,
      inputController.usesEnglishActionLabels(),
      remaining < 0 &&
        version !== null &&
        orchestrator.hasLocalActionClock(version, this.actionCountdown.startMs),
    );
    if (text !== null && label.text !== text) label.text = text;
  }

  private refreshLiveStandings(english: boolean): void {
    const label = this.liveStandingsText;
    if (label === null) return;
    const text = english
      ? this.liveStandingsEnglish
      : this.liveStandingsJapanese;
    if (label.text !== text) label.text = text;
  }

  private refreshClosingPlacement(english: boolean): void {
    const label = this.closingPlacementText;
    if (label === null) return;
    const text = english
      ? this.closingPlacementEnglish
      : this.closingPlacementJapanese;
    if (label.text !== text) label.text = text;
  }

  private clearClosingPlacement(): void {
    this.closingPlacementKey = "";
    this.closingPlacementJapanese = "";
    this.closingPlacementEnglish = "";
  }

  private updateClosingPlacement(
    table: PlacementRound,
    scores: readonly number[],
    local: UdonInt,
    initialSeats?: readonly UdonInt[],
  ): void {
    // Ordinary draw/discard/response revisions cannot change the score forecast.
    let key = `${local}|${table.playerCount}|${table.ruleId}|${table.ruleVersion}|${table.matchLength}|${table.wind}|${table.round}|${table.honba}|${table.riichiSticks}|${table.dealer}`;
    for (const score of scores) key += `|${score}`;
    if (initialSeats !== undefined)
      for (const seat of initialSeats) key += `|${seat}`;
    if (key === this.closingPlacementKey) return;
    this.clearClosingPlacement();
    this.closingPlacementKey = key;
    const examples = PublicPlacement.closingExamples(
      table,
      scores,
      local,
      initialSeats,
    );
    if (examples === null) return;
    this.closingPlacementJapanese = closingPlacementLabel(examples, false);
    this.closingPlacementEnglish = closingPlacementLabel(examples, true);
  }

  initialize(): void {
    this.roundStatusLanguageReady = false;
    this.clearClosingPlacement();
    this.refreshClosingPlacement(false);
    this.liveStandingsJapanese = "";
    this.liveStandingsEnglish = "";
    this.refreshLiveStandings(false);
    const bridge = this.bridge;
    const { orchestrator, inputController, gameRenderer } = this;
    if (bridge === null) {
      console.warn("[NetworkUIBootstrap] bridge is not assigned");
      return;
    }
    if (!bridge.hasAdapter()) {
      console.warn("[NetworkUIBootstrap] bridge adapter is not assigned");
      return;
    }
    if (orchestrator === null) {
      console.warn("[NetworkUIBootstrap] orchestrator is not assigned");
      return;
    }
    if (inputController === null || gameRenderer === null) {
      console.warn(
        "[NetworkUIBootstrap] inputController or gameRenderer is not assigned",
      );
      return;
    }

    bridge.connect();

    this.adapter = bridge;
    orchestrator.initializeDependencies(
      bridge,
      gameRenderer,
      inputController,
      gameRenderer,
    );

    // 入力ハイライト用レンダラー設定
    if (this.tileRenderer) {
      inputController.setRenderer(this.tileRenderer);
    } else {
      const tileRenderer = gameRenderer.getTileRenderer();
      if (tileRenderer !== null) inputController.setRenderer(tileRenderer);
    }

    inputController.setWaitAdviceSource(orchestrator);
    orchestrator.onStateChanged(this.stateListener);
    orchestrator.setRoundStatusLanguage(
      inputController.usesEnglishActionLabels(),
    );
    this.roundStatusLanguageReady = true;

    // With other clients the role is decided after the network settled: this client may still be
    // handed the state object, or the table's state may be about to arrive. States that arrive in
    // the meantime are cached by the bridge and handed over when the game starts.
    if (bridge.waitsForNetwork()) {
      this.settlePolls = 0;
      this.WaitForSettle();
      return;
    }
    this.startGame();
  }

  /** Delayed event: starts the game once the network settled, else asks again shortly. */
  WaitForSettle(): void {
    if (Networking.IsNetworkSettled || this.settlePolls >= SETTLE_MAX_POLLS) {
      console.log(
        `[MJ365] SETTLED polls=${this.settlePolls} settled=${Networking.IsNetworkSettled} t=${Math.floor(Time.realtimeSinceStartup * 1000)}`,
      );
      this.startGame();
      return;
    }
    this.settlePolls += 1;
    this.SendCustomEventDelayedSeconds(
      "WaitForSettle",
      UdonTypeConverters.toUdonFloat(SETTLE_POLL_SECONDS),
    );
  }

  private startGame(): void {
    // Authority with no state published yet: a fresh table. Authority with a state: it was handed
    // over (or filled in) while starting, so it is adopted. Anyone else follows the state.
    const { bridge, orchestrator } = this;
    if (bridge === null || orchestrator === null) {
      console.warn(
        "[NetworkUIBootstrap] bridge or orchestrator was lost before the start",
      );
      return;
    }
    const authority = bridge.isMaster();
    const hasState = bridge.hasSyncState();
    const reason = !authority ? "follower" : hasState ? "adopted" : "fresh";
    console.log(
      `[MJ365] ROLE pid=${bridge.getLocalPlayerId()} role=${authority ? "authority" : "slave"} reason=${reason}`,
    );
    const score =
      this.initialScore === -1n
        ? RuleSets.forPlayerCount(this.playerCount).startingPoints
        : this.initialScore;
    const length = this.eastOnly ? GameLength.Tonpuusen : GameLength.Hanchan;
    if (this.sharedDeadlines)
      orchestrator.startTimedMatch(
        this.playerCount,
        this.timeoutSeconds,
        score,
        length,
        this.callSeconds,
        this.bankSeconds,
      );
    else
      orchestrator.startConfiguredMatch(
        this.playerCount,
        this.timeoutSeconds,
        score,
        length,
      );
  }

  /** Local only; never changes the active action, game state, or remote preferences. */
  setEnglishActionLabels(enabled: boolean): void {
    const inputController = this.inputController;
    if (inputController === null) {
      console.warn("[NetworkUIBootstrap] inputController is not assigned");
      return;
    }
    if (inputController.usesEnglishActionLabels() === enabled) return;
    inputController.setEnglishActionLabels(enabled);
    if (this.roundStatusLanguageReady) {
      this.orchestrator?.setRoundStatusLanguage(enabled);
    }
    this.refreshLiveStandings(enabled);
    this.refreshClosingPlacement(enabled);
    this.gameRenderer?.setRoundInfoLanguage(enabled);
    this.practiceShanten?.setPracticeLanguage(enabled);
    this.lobbyUI?.setLobbyLanguage(enabled);
    this.winDetailDisplay?.setResultLanguage(enabled);
    if (this.actionCountdown.version !== null) this.refreshCountdown();
    if (this.shownWinDetailId !== null) this.refreshWinDetail();
  }

  toggleLanguage(): void {
    const inputController = this.inputController;
    if (inputController === null) {
      console.warn("[NetworkUIBootstrap] inputController is not assigned");
      return;
    }
    this.setEnglishActionLabels(!inputController.usesEnglishActionLabels());
  }

  private refreshWinDetail(): void {
    const detailDisplay = this.winDetailDisplay;
    const { orchestrator, inputController } = this;
    if (orchestrator === null || inputController === null) return;
    if (detailDisplay?.hasWinDetail()) {
      detailDisplay.setWinDetail(
        orchestrator.getCompletedWinDetailText(
          inputController.usesEnglishActionLabels(),
        ),
      );
    }
  }

  private previousSeatCount = 0;

  /** 席名だけの更新。ロビーの席ラベルは名簿が追いついたときに引き直す */
  handleSeatNamesChanged(state: SyncGameState): void {
    if (this.lobbyUI && state.phase === "lobby") {
      this.lobbyUI.updateLobbyState(lobbyViewOf(state));
    }
  }

  /**
   * One line when the local seat changes, so a log can show which hands this client displays: its
   * own seat's, or none while it is a spectator.
   */
  private logSeat(localPlayerId: string, localIndex: UdonInt | null): void {
    const seat = localIndex === null ? -1 : Number(localIndex);
    if (seat === this.loggedSeat) return;
    this.loggedSeat = seat;
    const seatText = seat < 0 ? "none" : `${seat}`;
    const shown = seat < 0 ? "" : `${seat}`;
    console.log(
      `[MJ365] SEAT pid=${localPlayerId} seat=${seatText} shownHands=${shown}`,
    );
  }

  handleSyncStateChanged(state: SyncGameState): void {
    if (!this.adapter) return;
    const { gameRenderer, inputController } = this;
    if (gameRenderer === null || inputController === null) {
      console.warn(
        "[NetworkUIBootstrap] inputController or gameRenderer is not assigned",
      );
      return;
    }

    const localPlayerId = this.adapter.getLocalPlayerId();
    // コンパイラは可変フィールド state.slots を添字の範囲の根拠にできないので、
    // 一度ローカルに取ってから走査する
    const slots = state.slots;
    let localIndex: UdonInt | null = null;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i]?.pid === localPlayerId) {
        localIndex = UdonTypeConverters.toUdonInt(i);
        break;
      }
    }

    // 自席のフラグを取る(setLocalPlayerIndex)より前に、フラグへ席の持ち主を
    // 教える。持ち主が分かるまでは所有権の移譲が拒否される
    for (let i = 0; i < slots.length; i++) {
      const pid = slots[i]?.pid ?? null;
      gameRenderer.setResultSeatPlayerId(
        UdonTypeConverters.toUdonInt(i),
        pid === null ? "" : pid,
      );
    }

    if (slots.length === 3 && this.previousSeatCount === 4) {
      gameRenderer.setResultSeatPlayerId(3n as UdonInt, "");
      gameRenderer.setResultSeatRequired(3n as UdonInt, false);
    }

    this.previousSeatCount = slots.length;
    const seat =
      localIndex === null ? null : PlayerIndexHelpers.toPlayerIndex(localIndex);
    this.logSeat(localPlayerId, localIndex);
    // Retain only the displayed public text so a locale change needs no new snapshot.
    this.liveStandingsJapanese = "";
    this.liveStandingsEnglish = "";
    if (
      (this.liveStandingsText !== null || this.closingPlacementText !== null) &&
      state.phase === "playing" &&
      localPlayerId !== "" &&
      localIndex !== null &&
      seat !== null &&
      slots[Number(localIndex)]?.conn
    ) {
      const table = PublicTableV1.project(state);
      if (this.liveStandingsText !== null) {
        this.liveStandingsJapanese = PublicPlacement.standings(
          table,
          localIndex,
          standingsSelfLabel(false),
        );
        this.liveStandingsEnglish = PublicPlacement.standings(
          table,
          localIndex,
          standingsSelfLabel(true),
        );
      }
      if (this.closingPlacementText !== null) {
        const scores: number[] = [];
        for (const rankedSeat of table.seats)
          scores.push(Number(rankedSeat.score));
        this.updateClosingPlacement(
          {
            playerCount: table.playerCount,
            ruleId: table.ruleId,
            ruleVersion: table.ruleVersion,
            matchLength: table.matchLength,
            wind: table.wind,
            round: table.round,
            honba: table.honba,
            riichiSticks: table.riichiSticks,
            dealer: table.dealer,
          },
          scores,
          localIndex,
          table.initialSeats,
        );
      } else this.clearClosingPlacement();
    } else {
      this.clearClosingPlacement();
    }
    if (this.liveStandingsText !== null || this.closingPlacementText !== null) {
      const english = inputController.usesEnglishActionLabels();
      this.refreshLiveStandings(english);
      this.refreshClosingPlacement(english);
    }
    const practice = this.practiceShanten;
    const previousPracticeDraw = this.practiceDrawIndex;
    this.practiceDrawIndex = null;
    if (practice !== null) {
      if (
        !this.allowPracticeShanten ||
        localIndex === null ||
        seat === null ||
        state.phase !== "playing"
      ) {
        practice.clearPracticeHand();
      } else {
        const own = slots[Number(localIndex)];
        if (own === undefined || !own.conn) practice.clearPracticeHand();
        else {
          const drawn = own.drawnTile;
          const count =
            own.hand.length + own.melds.length * 3 + (drawn === null ? 0 : 1);
          if (own.melds.length > 4 || (count !== 13 && count !== 14)) {
            practice.clearPracticeHand();
          } else {
            const melds = practiceMeldCodes(own.melds);
            if (melds === null) practice.clearPracticeHand();
            else {
              // Latest-only sync can skip the lobby and waiting phases of a
              // same-settings rematch. A draw count rewind invalidates the
              // open practice view even if its wind/round/honba are unchanged.
              if (
                previousPracticeDraw !== null &&
                state.drawIdx < previousPracticeDraw
              )
                practice.clearPracticeHand();
              this.practiceDrawIndex = state.drawIdx;
              const kinds = practice.showsImprovingKinds();
              let legalDiscards: string | null = null;
              if (
                kinds &&
                count === 14 &&
                state.current === localIndex &&
                state.pending === null &&
                !own.riichi
              ) {
                const rules = this.practiceTurnRules ?? new NetworkTurnRules();
                this.practiceTurnRules = rules;
                const forbidden = rules.forbiddenDiscards(state, localIndex);
                const codes: string[] = [];
                const held = drawn === null ? own.hand : [...own.hand, drawn];
                let complete = true;
                for (const code of held) {
                  if (code === undefined || code.length !== 2) {
                    complete = false;
                    break;
                  }
                  if (!forbidden.includes(Tile.parse(code).code))
                    codes.push(code);
                }
                if (complete && codes.length > 0)
                  legalDiscards = codes.join("");
              }
              let visibleCodes: string | null = null;
              if (kinds && (count === 13 || legalDiscards !== null)) {
                const inventory = projectCommittedPublicTileInventory(
                  state,
                  localIndex,
                ).visible;
                if (inventory.every((code) => code.length === 2))
                  visibleCodes = inventory.join("");
              }
              practice.setPracticeHand(
                `${state.wind}:${state.round}:${state.honba}`,
                localIndex,
                state.playerCount,
                `${own.hand.join("")}${drawn ?? ""}`,
                melds,
                visibleCodes,
                legalDiscards,
                state.lastActionSeq,
              );
            }
          }
        }
      }
    }
    if (this.actionCountdownText !== null) {
      this.actionCountdown.bind(state, localIndex);
      this.refreshCountdown();
    }
    this.updateSeatControls(
      seat === null || localIndex === null ? -1 : Number(localIndex),
      state.phase === "playing",
    );
    inputController.updateWaitAdviceView(
      seat !== null && state.phase === "playing",
    );
    if (localIndex === null || seat === null) {
      gameRenderer.setObserverMode(true);
      inputController.cancelPendingRequest();
    } else {
      gameRenderer.setLocalPlayerIndex(localIndex);
      inputController.setLocalPlayerIndex(seat);
    }

    // 局情報・席情報は配牌前には意味を持たず、手番の強調は対局中だけ正しい
    gameRenderer.setStatusDisplaysVisible(
      state.phase === "playing" || state.phase === "ended",
      UdonTypeConverters.toUdonInt(slots.length),
    );
    gameRenderer.setTurnActive(state.phase === "playing");

    // 結果の確認を求めるのは人が座っている席だけ。対局が始まる前の結果は残さない
    for (let i = 0; i < slots.length; i++) {
      gameRenderer.setResultSeatRequired(
        UdonTypeConverters.toUdonInt(i),
        (slots[i]?.pid ?? null) !== null,
      );
    }
    // 同期は最新の状態だけを運ぶので、次の局の配牌前の状態を受け取らずに
    // 対局中の状態が届くことがある。結果を出しておくのは結果の表示中だけ
    if (state.phase !== "ended") {
      gameRenderer.hideResultDisplay();
      this.shownWinDetailId = null;
    } else if (state.lastActionSeq !== this.shownWinDetailId) {
      this.shownWinDetailId = state.lastActionSeq;
      this.refreshWinDetail();
    }

    // lobby フェーズの間と、席のない人に空き席がある間だけロビー UI を表示する
    // 席のない人は、対局中や結果表示中でも CPU 席へ参加できる
    let canJoin = false;
    if (localIndex === null) {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i]?.pid === null) canJoin = true;
      }
    }
    const lobbyUI = this.lobbyUI;
    if (lobbyUI) {
      if (state.phase === "lobby" || canJoin) {
        lobbyUI.updateLobbyState(lobbyViewOf(state));
        lobbyUI.show();
      } else {
        lobbyUI.setLocalSeated(localIndex !== null);
        lobbyUI.hide();
      }
    }
  }

  /** Physical seat anchors advance by -90 degrees around the table. */
  private updateSeatControls(seat: number, playing: boolean): void {
    const controls = this.seatControls;
    if (controls === null) return;
    if (seat !== this.shownControlSeat) {
      this.shownControlSeat = seat;
      const seated = seat >= 0;
      const result = this.resultControls;
      // Without a seat the displays face the lobby panel, like those of seat 0.
      const rotation = Quaternion.Euler(
        UdonTypeConverters.toUdonFloat(0),
        UdonTypeConverters.toUdonFloat(seated ? -seat * 90 : 0),
        UdonTypeConverters.toUdonFloat(0),
      );
      controls.transform.localRotation = rotation;
      const displays = this.seatDisplays;
      if (displays !== null) displays.transform.localRotation = rotation;
      controls.SetActive(seated);
      if (result !== null) result.SetActive(seated);
    }
    const settings = this.playSettings;
    const showSettings = seat >= 0 && playing;
    if (settings !== null && this.showPlaySettings !== showSettings) {
      this.showPlaySettings = showSettings;
      settings.SetActive(showSettings);
    }
  }
}
