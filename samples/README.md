# Named Functionsのデモ

## 関数を呼び出す

- 配布: [`call-greeting-function.sb3`](https://kubohiroya.github.io/turbowarp-named-functions/samples/call-greeting-function.sb3)
- 起動: [TurboWarp Plus Editor](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja&project_url=https%3A%2F%2Fkubohiroya.github.io%2Fturbowarp-named-functions%2Fsamples%2Fcall-greeting-function.sb3)
- 操作: 緑の旗を押します。
- 内容: `defineFunction`で引数を受け、`functionArgument`・`returnValue`・`callFunction`で挨拶を返す
- 期待結果: The named function returns Hello, TurboWarp!.

## filter・map・reduce

- 配布: [`map-filter-reduce.sb3`](https://kubohiroya.github.io/turbowarp-named-functions/samples/map-filter-reduce.sb3)
- 起動: [TurboWarp Plus Editor](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja&project_url=https%3A%2F%2Fkubohiroya.github.io%2Fturbowarp-named-functions%2Fsamples%2Fmap-filter-reduce.sb3)
- 操作: 緑の旗を押します。
- 内容: 引数をブロックとして並べる`defineFunctionWithArguments`で3つの関数を定義し、`filterList`・`mapList`・`reduceList`で配列`[1,2,3,4,5]`に順に使う
- 期待結果: `1 filter`が`[4,5]`、`2 map`が`[8,10]`、`3 reduce`が`18`

## 編集と生成

`manifest.json`に拡張ID・JSパス・sandbox条件・期待結果を記録しています。
各デモのフォルダにある`project.json`と自作SVGを編集し、次のコマンドで再生成します。

```bash
pnpm run samples:build
pnpm run samples:check
pnpm run pages:build
```

Node.jsは`.nvmrc`指定版を使います。サンプル生成に追加依存はありません。
生成したSB3もコミットし、`_site/`のdocs・dist・SB3をPagesへ公開します。
拡張は検証対象JSをSB3へ同梱し、配布JSをそのまま使うため、TurboWarp Plus Editorでは確認画面なしに開きます。
sandbox互換の拡張はPages上のJSを参照します。

緑の旗で毎回入力から結果を生成します。停止してから再実行できます。

切戻しはサンプル・READMEリンク・Pages配信設定の追加をrevertします。
