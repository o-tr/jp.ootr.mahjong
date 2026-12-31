export type RankedRuleIdentity = {
  readonly seats: 3 | 4;
  readonly id: number;
  readonly version: number;
};

// Specification-only profiles of common ranked rules. No table selects them.
export type RankedRuleProfile = RankedRuleIdentity & {
  readonly name: string;
  readonly playable: false;
  readonly startingPoints: number;
  readonly returnPoints: number;
  readonly terminationTargetPoints: number;
  readonly uma: readonly number[];
  readonly oka: number;
  readonly wallTiles: number;
  readonly redFives: number;
  readonly replacementTiles: number;
  readonly notenPool: number;
  readonly honbaRon: number;
  readonly honbaTsumoPerPayer: number;
  readonly chi: boolean;
  readonly northExtraction: boolean;
  readonly fourWindsAbort: boolean;
  readonly allRiichiAbort: boolean;
  readonly ronPolicy: "multiple";
  readonly kiriageMangan: false;
  readonly extensionWinds: 1;
  readonly tieBreak: "initial-seat-order";
  readonly finalDeposits: "first-place";
  readonly tsumoLoss: boolean;
  readonly bankruptcyEnds: true;
  readonly openTanyao: true;
  readonly dealerContinuesOnTenpai: true;
  readonly agariYame: true;
  readonly tenpaiYame: true;
  readonly multiRonHonbaAndDeposits: "nearest-winner";
  readonly fourKanAbort: true;
  readonly kyuushuAbort: true;
  readonly abortiveDrawSettlement: "none";
  readonly kanDoraTiming: "concealed-immediate-open-delayed";
  readonly concealedKanRobbery: "kokushi-only";
  readonly temporaryFuritenReset: "next-self-draw";
  readonly riichiMissedWin: "permanent";
  // Left open: common rule descriptions differ on the wait-count condition.
  readonly riichiAnkanWaitCondition: "unspecified";
  readonly northRobberyYaku: false;
  readonly northExtractionIsDiscard: false;
  readonly northReplacementWinRinshan: true;
  readonly nagashiDealerContinuation: "dealer-tenpai";
  readonly nagashiSettlement: "replaces-noten";
  readonly paoYakuman: readonly ["daisangen", "daisuushi"];
  readonly paoTsumo: "liable-component";
  readonly paoRon: "split-liable-component";
  readonly paoHonba: "liable";
  readonly tenhouInterpretation: "highest-score";
};

/** A stable normative target, not a partially functioning gameplay preset. */
export function rankedRuleProfile(seats: 3 | 4): RankedRuleProfile {
  const three = seats === 3;
  return {
    id: three ? 103 : 104,
    version: 1,
    name: three ? "ranked-sanma" : "ranked-yonma",
    playable: false,
    seats,
    startingPoints: three ? 35000 : 25000,
    returnPoints: three ? 35000 : 25000,
    terminationTargetPoints: three ? 40000 : 30000,
    uma: three ? [15, 0, -15] : [15, 5, -5, -15],
    oka: 0,
    wallTiles: three ? 108 : 136,
    redFives: three ? 2 : 3,
    replacementTiles: three ? 8 : 4,
    notenPool: three ? 2000 : 3000,
    honbaRon: three ? 200 : 300,
    honbaTsumoPerPayer: 100,
    chi: !three,
    northExtraction: three,
    fourWindsAbort: !three,
    allRiichiAbort: !three,
    ronPolicy: "multiple",
    kiriageMangan: false,
    extensionWinds: 1,
    tieBreak: "initial-seat-order",
    finalDeposits: "first-place",
    tsumoLoss: three,
    bankruptcyEnds: true,
    openTanyao: true,
    dealerContinuesOnTenpai: true,
    agariYame: true,
    tenpaiYame: true,
    multiRonHonbaAndDeposits: "nearest-winner",
    fourKanAbort: true,
    kyuushuAbort: true,
    abortiveDrawSettlement: "none",
    kanDoraTiming: "concealed-immediate-open-delayed",
    concealedKanRobbery: "kokushi-only",
    temporaryFuritenReset: "next-self-draw",
    riichiMissedWin: "permanent",
    riichiAnkanWaitCondition: "unspecified",
    northRobberyYaku: false,
    northExtractionIsDiscard: false,
    northReplacementWinRinshan: true,
    nagashiDealerContinuation: "dealer-tenpai",
    nagashiSettlement: "replaces-noten",
    paoYakuman: ["daisangen", "daisuushi"],
    paoTsumo: "liable-component",
    paoRon: "split-liable-component",
    paoHonba: "liable",
    tenhouInterpretation: "highest-score",
  };
}

/** Resolve only an explicit reserved identity; seat count alone is not selection. */
export function resolveRankedRuleProfile(
  identity: RankedRuleIdentity,
): RankedRuleProfile {
  if (identity.seats !== 3 && identity.seats !== 4)
    throw new Error("Unsupported ranked rule identity");
  const profile = rankedRuleProfile(identity.seats);
  if (identity.id !== profile.id || identity.version !== profile.version)
    throw new Error("Unsupported ranked rule identity");
  return profile;
}
