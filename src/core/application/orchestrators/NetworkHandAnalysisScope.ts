import { HandAnalyzerDecompositionService } from "../../domain/services/HandAnalyzerDecompositionService";
import { MasterManagersFacade } from "../../network/managers/MasterManagersFacade";
import { NetworkRoundResult } from "./NetworkRoundResult";
import { NetworkTurnContextHelper } from "./NetworkTurnContextHelper";
import { NetworkTurnRules } from "./NetworkTurnRules";
import { NetworkWaitAdvice } from "./NetworkWaitAdvice";

/** One table's pure, bounded shape service. Scoring caches remain analyzer-local. */
export class NetworkHandAnalysisScope {
  private readonly shapes: HandAnalyzerDecompositionService;
  readonly masterManagers: MasterManagersFacade;
  readonly roundResult: NetworkRoundResult;
  readonly turnContextHelper: NetworkTurnContextHelper;
  readonly turnRules: NetworkTurnRules;
  readonly waitAdvice: NetworkWaitAdvice;

  constructor() {
    const shapes = new HandAnalyzerDecompositionService();
    this.shapes = shapes;
    this.masterManagers = new MasterManagersFacade(shapes);
    this.roundResult = new NetworkRoundResult(shapes);
    this.turnContextHelper = new NetworkTurnContextHelper(shapes);
    this.turnRules = new NetworkTurnRules(shapes);
    this.waitAdvice = new NetworkWaitAdvice(shapes);
  }

  clearShapeCaches(): void {
    this.shapes.clearCaches();
    this.waitAdvice.clear();
  }
}
