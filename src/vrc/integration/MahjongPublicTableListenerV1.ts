import { TypeUdonBehaviour } from "@ootr/typeudon/stubs/TypeUdonBehaviour";

/** World integrations may implement the public V1 local lifecycle hooks. */
export abstract class MahjongPublicTableListenerV1 extends TypeUdonBehaviour {
  OnMahjongV1MatchStarted(): void {}
  OnMahjongV1RoundStarted(): void {}
  OnMahjongV1RiichiDeclared(): void {}
  OnMahjongV1RoundEnded(): void {}
}
