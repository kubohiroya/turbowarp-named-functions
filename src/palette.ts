/** What the palette shows, in order. Every other block is declared hidden, so that saved projects keep working. */
export interface PaletteSection {
  label: string;
  labelJa: string;
  opcodes: readonly string[];
  /** Shown after the button for more blocks is pressed. */
  more?: boolean;
}

/** Blocks for arrays and comparing. They leave this palette once an extension of their own offers them. */
export const ITEM_BLOCKS = [
  'mapList', 'filterList', 'reduceList', 'forEachItem', 'currentItem', 'currentItemNumber', 'arrayWithFunction', 'arrayTest',
  'arrayReduce', 'arrayForEach', 'arrayPlain', 'arrayWithValue', 'arrayIncludes', 'arraySlice', 'arraySplice', 'arrayReplace',
  'arraySearchFrom', 'arrayFill', 'arrayCopyWithin', 'arrayFromValue', 'arrayIsArray', 'listAsArray', 'shallowEquals',
  'deepEquals', 'equalsWithFunction'
] as const;

export const PALETTE: readonly PaletteSection[] = [
  {label: 'Make', labelJa: '作る', opcodes: ['defineFunctionWithArguments', 'namedArgument', 'returnValue']},
  {label: 'Call', labelJa: '呼び出す', opcodes: ['callFunctionWithInputs', 'functionReference', 'anonymousFunction', 'lastError']},
  {label: 'Loops', labelJa: '繰り返し', opcodes: ['breakLoop', 'continueLoop']},
  {label: 'Errors', labelJa: 'エラー', opcodes: ['tryCatch', 'throwError', 'caughtError']},
  {label: 'Call and wait later', labelJa: '始めて、あとで待つ',
    opcodes: ['startFunctionWithInputs', 'awaitBranches', 'awaitedResult', 'awaitedError', 'awaitResult', 'awaitAll', 'isSettled']},
  {label: 'With JSON', labelJa: 'JSON で書く', more: true,
    opcodes: ['defineFunction', 'callFunction', 'callFunctionFromMenu', 'startFunction', 'functionArgument', 'functionArgumentsJson', 'isDefined']},
  {label: 'Declare a schema', labelJa: 'Schema を宣言する', more: true,
    opcodes: ['defineSchema', 'schemaProperty', 'schemaPropertySchema', 'schemaPropertyArraySchema', 'schemaPropertyFunction',
      'schemaConstraint', 'schemaAllowedValues', 'schemaAdditionalProperties', 'schemaJson', 'isSchemaDefined']}
];
