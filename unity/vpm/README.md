# ootr式雀卓

VRChat のワールドに置ける雀卓です。三麻と四麻に対応しています。空いている席には CPU が入るので、一人でも遊べます。

## 必要なもの

- Unity 6000.0 系の VRChat ワールドプロジェクト(VRChat Worlds SDK 3.11.0-beta.1 以降の 3.x)。
  Unity 2022.3 と SDK 3.10.x の組み合わせでは使えません。
- TASM importer(`jp.ootr.tasm`)。VCC / ALCOM でこのパッケージを追加すると自動で入ります。

2026年12月の時点で SDK 3.11 はオープンベータです。VCC / ALCOM の設定でプレリリース版のパッケージを表示するようにしないと、
SDK 3.11 は選べません。既存のプロジェクトを Unity 6 に移行すると元には戻せないので、先にバックアップを取ってください。

UdonSharp や TypeScript のコードを書いたりビルドしたりする必要はありません。

## 置き方

1. VCC または ALCOM にリポジトリ `https://o-tr.github.io/vpm/vpm.json` を追加し、プロジェクトに **ootr式雀卓** を
   追加します。
2. Unity でプロジェクトを開きます。初回は TextMesh Pro の必須リソース(`Assets/TextMesh Pro`)が自動で取り込まれます。
   文字がピンク色になる場合は **Window > TextMeshPro > Import TMP Essential Resources** を実行してください。
3. Project ウィンドウの `Packages/ootr式雀卓/Runtime/Prefabs` から `ootr式雀卓` をシーンにドラッグします。
   ヒエラルキーの右クリックメニュー **ootr式雀卓 > Table** からも置けます。
4. 床の高さに合わせて位置と向き(Y 軸の回転)を決めます。Prefab の原点は卓の中心の床です。
   **大きさ(Scale)は 1 のまま**にしてください。牌の大きさが卓と合わなくなります。
5. VRChat SDK の **Build & Test** で動作を確認します。

1つの卓で三麻も四麻も遊べます。はじめは四麻で、対局前に卓のボタンで切り替えられます。1つのワールドに複数置いても、それぞれ独立して遊べます。

## 遊び方

1. 卓の手前のパネルで空いている席を選んで着席します。三麻・四麻はここで切り替えます。三麻にするときは北家の席を空けてください。
2. 着席している人が **開始** を押すと対局が始まります。空席には CPU が入ります。
3. 自分の番では牌を選んで切ります。鳴き、リーチ、和了などは、できるときだけボタンが出ます。
4. 局の結果が出たら **次の局へ** を押します。
5. 途中で抜けるときは **退席** を押します。抜けた席は CPU が引き継ぎます。

ボタンは VRChat の通常の Interact で押します。表示は卓の `EN / JP` ボタンで日本語と英語を切り替えられます(自分の表示だけが変わります)。

## 設定

Prefab を置いたあと、子オブジェクト **Bootstrap** の Udon Behaviour で変更できます。

| 項目 | 内容 | 初期値 |
| --- | --- | --- |
| `playerCount` | 始めの人数(3 または 4)。3 にすると三麻で始まります | `4` |
| `eastOnly` | オンにすると東風戦、オフは東南戦 | オフ |
| `timeoutSeconds` | 1手の制限時間(秒)。`0` は制限なし | `0` |

位置、色、マテリアル、文字のフォントなどの見た目も自由に変えられます。

## 既知の制限

- **改造クライアントには手牌が見えます。** 誰が抜けても対局を続けられるように、全員の手牌、山、乱数のシードを
  インスタンス内の全クライアントに同期しています。通常のクライアントでは、ほかの人の手牌は局が終わってから次の配牌まで
  しか見えませんが、改造クライアントを使えば対局中でも読み取れます。それが困る用途には使わないでください。
- CPU はリーチしません。
- まれに、局が終わった瞬間に進行役のプレイヤーが抜けると、手牌が一度公開された局がそのまま続くことがあります。
- 動作を確認したのは Windows の PC(デスクトップモード)だけです。VR と、Quest などの Android は未確認です。

## 権利表記

ワールドを公開するときは、雀卓の著作権表示、ライセンス、配布元を、ワールドの利用者が確認できるようにしてください。
`Runtime/Prefabs/ootr式雀卓 Credits` を置くか、ワールドの説明欄やクレジットに次のように書けば足ります。
Prefab の文字は表側からだけ見えます。黒い板だけが見えるときは Y 軸で 180 度回してください。

```text
ootr式雀卓 © ootr and contributors
GPL-3.0-only with VRChat World Integration Exception 1.0
https://github.com/o-tr/jp.ootr.mahjong
```

## ライセンス

GNU GPL version 3 only に、VRChat ワールドで使うための追加許諾(VRChat World Integration Exception 1.0)を加えたものです。

- 自分が作る・管理するワールドに置いて公開する場合、商用でも申請は不要です。ワールドのほかの部分やソースコードを公開する必要もありません。
- 見た目の変更や上記の設定の変更も同じ扱いです。
- 動作を改変した版を使う場合や、この雀卓を素材として再配布する場合は条件が変わります。

正式な条件は `LICENSE` と `LICENSE-EXCEPTION.md`(英語)です。フォントなど第三者の素材は `THIRD_PARTY_NOTICES.md` を参照してください。

## ソースコード

プログラム(`.tasm`)は、TypeScript から [TypeUdon](https://github.com/o-tr/typeudon) でコンパイルしたものです。

- この雀卓のソースコード: [配布元](https://github.com/o-tr/jp.ootr.mahjong)のタグ `v<バージョン>`。リリースのページの
  「Source code」からもダウンロードできます。
- 使ったコンパイラ: npm の [`@ootr/typeudon`](https://www.npmjs.com/package/@ootr/typeudon)。バージョンは雀卓のソースコードの `package.json` にあります。

作り直すには、Linux か WSL に Node.js と Python 3 を用意し、雀卓のソースコードのフォルダーで次を実行します。

```bash
npx pnpm@10 install --frozen-lockfile
python3 unity/scripts/vpm_package.py pack --output out
```

`out/release.zip` に同じ `.tasm` が入ります。
