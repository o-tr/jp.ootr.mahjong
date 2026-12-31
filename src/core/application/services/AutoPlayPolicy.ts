import type {
  CallActionContext,
  TurnActionContext,
} from "../ports/IInputProvider";

/**
 * Local, per-player automation switches. They are independent of each other and
 * all off by default, so a table plays exactly as before until a player turns one on.
 */
export class AutoPlaySettings {
  /** Declare ron or tsumo as soon as it is legal. */
  autoWin = false;
  /** Pass on chi, pon and open kan when no win is available. */
  skipCalls = false;
  /** Discard the drawn tile on every turn that offers no other decision. */
  autoTsumogiri = false;
  /** Discard the drawn tile while in riichi when the turn offers no other decision. */
  riichiAutoDiscard = false;
}

/**
 * What the automation decided for one request.
 *
 * `act` is false when the player has to decide. `kind` names the answer to give: the caller
 * builds the action record itself, in the argument position of the callback, because the
 * receiver keeps it and a record held elsewhere cannot be handed over. `pass` answers a call
 * request with no action.
 */
export class AutoPlayDecision {
  act = false;
  kind: "tsumo" | "ron" | "discard" | "pass" = "pass";
}

/**
 * Chooses the answer a local player's automation gives to a turn or call request.
 *
 * The answer is only a suggestion: the caller hands it to the ordinary callback with the
 * request's own id, so the orchestrator validates it like a click. Rules, in order:
 *
 * 1. A legal win outranks everything. With auto-win off a legal win is never answered
 *    automatically, in particular a legal ron is never passed by the no-call switch.
 * 2. Optional decisions (concealed/added kan, kita, riichi, nine-terminals abort) are never
 *    taken automatically, and while one is available the discard automation waits for the
 *    player instead of discarding it away.
 * 3. Otherwise the drawn tile is discarded when the matching switch is on and the
 *    discard is allowed.
 */
export class AutoPlayPolicy {
  decideTurn(
    settings: AutoPlaySettings,
    context: TurnActionContext,
  ): AutoPlayDecision {
    const decision = new AutoPlayDecision();
    if (context.canTsumo) {
      if (settings.autoWin) {
        decision.act = true;
        decision.kind = "tsumo";
      }
      return decision;
    }
    if (context.canKan || context.canKita || context.canAbort === true) {
      return decision;
    }
    const wanted =
      settings.autoTsumogiri ||
      (settings.riichiAutoDiscard && context.isRiichi);
    if (!wanted) return decision;
    // Declaring riichi is a decision the player may want; only a riichi hand has none left.
    if (context.canRiichi) return decision;
    const drawn = context.drawnTile;
    if (drawn === null) return decision;
    for (const forbidden of context.forbiddenDiscards) {
      if (forbidden === drawn) return decision;
    }
    decision.act = true;
    decision.kind = "discard";
    return decision;
  }

  decideCall(
    settings: AutoPlaySettings,
    context: CallActionContext,
  ): AutoPlayDecision {
    const decision = new AutoPlayDecision();
    if (context.canRon) {
      if (settings.autoWin) {
        decision.act = true;
        decision.kind = "ron";
      }
      return decision;
    }
    if (
      settings.skipCalls &&
      (context.canPon || context.canChi || context.canKan)
    ) {
      decision.act = true;
      decision.kind = "pass";
    }
    return decision;
  }
}
