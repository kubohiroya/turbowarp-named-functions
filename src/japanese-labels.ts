/**
 * The Japanese labels, by opcode. They are chosen here rather than registered with
 * `Scratch.translate.setup`, which replaces every registered message: extensions bundled into one
 * share that function, and would erase each other's labels.
 */
export const japaneseLabels: Readonly<Record<string, string | string[]>> = {
  defineFunction: '関数 [NAME] を定義する 範囲 [SCOPE] 説明 [DESCRIPTION] 引数の Schema [SCHEMA] 戻り値の Schema [RETURNS] 公開 [EXPORT] 実行 [RUN]',
  defineSchema: 'Schema [NAME] 版 [VERSION] を定義する',
  schemaProperty: 'プロパティ [NAME] 型 [TYPE] [PRESENCE]',
  schemaPropertySchema: 'プロパティ [NAME] Schema [SCHEMA] [PRESENCE]',
  schemaPropertyArraySchema: 'プロパティ [NAME] Schema [SCHEMA] の配列 [PRESENCE]',
  schemaPropertyFunction: 'プロパティ [NAME] 関数 引数 [ARGS] 戻り値 [RETURNS] [PRESENCE]',
  schemaConstraint: '[KEYWORD] を [VALUE] に制限する',
  schemaAllowedValues: '許可する値 [VALUES]',
  schemaAdditionalProperties: '宣言していないプロパティを許可する [ALLOW]',
  schemaJson: 'Schema [NAME] の JSON',
  isSchemaDefined: 'Schema [NAME] が定義されている',
  functionArgument: '関数の引数 [PATH]',
  functionArgumentsJson: '関数の引数の JSON',
  returnValue: '[VALUE] を返す',
  breakLoop: '繰り返しを抜ける',
  continueLoop: '次の回へ進む',
  tryCatch: '試す\n失敗したら',
  throwError: 'エラー [VALUE] を投げる',
  caughtError: '受け取ったエラーの [PART]',
  callFunction: '関数 [NAME] を引数 [ARGS] で呼び出す',
  callFunctionFromMenu: '[FUNCTION] を引数 [ARGS] で呼び出す',
  mapList: '[LIST] の各項目を [FUNCTION] で変換する',
  filterList: '[LIST] から [FUNCTION] が真になる項目を選ぶ',
  reduceList: '[LIST] を [FUNCTION] で1つにまとめる 初期値 [INITIAL]',
  forEachItem: '[LIST] の各項目について繰り返す',
  currentItem: '現在の項目',
  currentItemNumber: '現在の番号',
  functionReference: '関数 [FUNCTION]',
  anonymousFunction: '無名関数 引数 [PARAMETERS]',
  arrayWithFunction: '[LIST] の [METHOD] 関数 [FUNCTION]',
  arrayTest: '[LIST] の [METHOD] 関数 [FUNCTION]',
  arrayReduce: '[LIST] の [METHOD] 関数 [FUNCTION] 初期値 [INITIAL]',
  arrayForEach: '[LIST] の各項目で [FUNCTION] を実行する（forEach）',
  arrayPlain: '[LIST] の [METHOD]',
  arrayWithValue: '[LIST] の [METHOD] 値 [VALUE]',
  arrayIncludes: '[LIST] に [VALUE] が含まれる（includes）',
  arraySlice: '[LIST] の [START] 番から [END] 番の手前まで（slice）',
  arraySplice: '[LIST] の [START] 番から [COUNT] 個を [ITEMS] で置き換える（splice）',
  arrayReplace: '[LIST] の [INDEX] 番を [VALUE] にする（with）',
  arraySearchFrom: '[LIST] の [METHOD] 値 [VALUE] を [START] 番から探す',
  arrayFill: '[LIST] の [START] 番から [END] 番の手前までを [VALUE] にする（fill）',
  arrayCopyWithin: '[LIST] の [TARGET] 番以降に [START] 番から [END] 番の手前までを写す（copyWithin）',
  arrayFromValue: '[VALUE] から配列を作る（Array.from）',
  arrayIsArray: '[VALUE] が配列である（isArray）',
  shallowEquals: '[A] と [B] が等しい（シャロー）',
  deepEquals: '[A] と [B] が等しい（ディープ）',
  equalsWithFunction: '[A] と [B] が等しい 判定 [FUNCTION]',
  listAsArray: 'リスト [NAME] の配列',
  startFunction: '関数 [NAME] を引数 [ARGS] で開始する',
  awaitResult: '[PROMISE] の結果を待つ',
  awaitBranches: '[PROMISE] の結果を待ち、届いたら\n失敗したら',
  awaitedResult: '待った結果',
  awaitedError: '失敗の理由',
  awaitAll: '[PROMISES] のすべての結果を待つ',
  isSettled: '[PROMISE] が終わった',
  isDefined: '関数 [NAME] が定義されている',
  lastError: '最後の関数のエラー'
};

/** Menu texts whose saved value is separate, by their English text. */
export const japaneseMenuTexts: Readonly<Record<string, string>> = {
  'all sprites': 'すべてのスプライト',
  'this sprite only': 'このスプライトのみ',
  'all at once': '一気に',
  'frame by frame': '画面を更新しながら',
  message: 'メッセージ',
  code: 'コード',
  value: '値',
  '(no functions)': '（関数がありません）',
  '(no lists)': '（リストがありません）'
};

/** The inputs of the definition form, named as in the label of `define function`. */
export const japaneseInputLabels: Readonly<Record<string, string>> = {
  NAME: '名前',
  SCOPE: '範囲',
  DESCRIPTION: '説明',
  SCHEMA: '引数の Schema',
  RETURNS: '戻り値の Schema',
  EXPORT: '公開',
  RUN: '実行'
};

/** The block shows the saved EXPORT values themselves, so the form keeps them next to the Japanese. */
export const japaneseExportLabels: Readonly<Record<string, string>> = {
  none: 'なし（none）',
  tool: 'ツール（tool）'
};
