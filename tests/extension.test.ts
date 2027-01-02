import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {readFileSync} from 'node:fs';
import definitions from '../src/block-definitions.json';
import {DEFINE_FUNCTION_OPCODE, NamedFunctionsExtension, SCHEMA_BLOCK_OPCODES} from '../src/extension.js';
import {ITEM_BLOCKS_PORT, type ItemBlocksPort} from '../src/item-blocks-port.js';
import {FakeRuntime, targetWithFunctions, targetWithSchemas} from './helpers/fake-runtime.js';

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: (value: unknown) => String(value), toNumber: (value: unknown) => Number(value)},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const runtime = new FakeRuntime();
  runtime.targets = [
    targetWithFunctions(DEFINE_FUNCTION_OPCODE, [
      {name: 'add', schema: '{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}'}
    ])
  ];
  const extension = new NamedFunctionsExtension({runtime});
  const run = () => {
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'add');
    expect(extension.defineFunction({NAME: 'add'}, {thread})).toBe(true);
    return thread;
  };
  return {runtime, extension, run};
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('bundled with other extensions', () => {
  const bundled = (opcode: string) => opcode.replace('kubohiroyanamedfunctions_', 'bundle_kubohiroyanamedfunctions__');

  it('finds functions and schemas under the opcodes the bundle gave its blocks', () => {
    vi.stubGlobal('Scratch', {...Scratch, extensions: {projectOpcode: bundled}});
    const runtime = new FakeRuntime();
    const extension = new NamedFunctionsExtension({runtime});
    runtime.targets = [targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'add', schema: '{"type":"object"}'}])];
    expect(extension.isDefined({NAME: 'add'})).toBe(false);
    runtime.targets = [
      targetWithFunctions(bundled(DEFINE_FUNCTION_OPCODE), [{name: 'add', schema: '{"type":"object"}'}]),
      targetWithSchemas(
        [{name: 'Player'}],
        'Sprite2',
        Object.fromEntries(
          Object.entries(SCHEMA_BLOCK_OPCODES).map(([role, opcode]) => [role, bundled(opcode)])
        ) as unknown as typeof SCHEMA_BLOCK_OPCODES
      )
    ];
    expect(extension.isDefined({NAME: 'add'})).toBe(true);
    expect(extension.isSchemaDefined({NAME: 'Player'})).toBe(true);
  });
});

describe('Japanese labels', () => {
  type Info = {
    blocks: Array<{opcode: string; text: string | string[]; arguments: Record<string, unknown>; hideFromPalette?: boolean}>;
    menus: Record<string, {items: unknown}>;
  };
  const extensionIn = (language: string) => {
    const setup = vi.fn();
    vi.stubGlobal('Scratch', {...Scratch, translate: Object.assign((text: string) => text, {language, setup})});
    const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
    const info = extension.getInfo() as Info;
    // Bundled extensions share the registered messages, so this one must leave them alone.
    expect(setup).not.toHaveBeenCalled();
    return {extension, info};
  };

  it('labels every block, keeps each argument once and lists the labels in the README', () => {
    const readme = readFileSync(new URL('../README.ja.md', import.meta.url), 'utf8');
    // The hat that shows its arguments is XML in the palette; see definition-block.test.ts.
    for (const block of extensionIn('ja').info.blocks.filter(({hideFromPalette, text}) => !hideFromPalette && text)) {
      // A block with several branches has a text for each.
      const text = [block.text].flat().join(' / ');
      expect(text).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      expect([...text.matchAll(/\[(\w+)\]/gu)].map((match) => match[1]).sort())
        .toEqual(Object.keys(block.arguments).sort());
      expect(readme).toContain('`' + text + '`');
    }
  });

  it('translates only the menu texts whose saved value is separate', () => {
    const {extension, info} = extensionIn('ja');
    const english = extensionIn('en').info;
    expect(info.menus.functionScopes?.items).toEqual([
      {text: 'すべてのスプライト', value: 'global'}, {text: 'このスプライトのみ', value: 'sprite'}
    ]);
    expect(info.menus.runModes?.items).toEqual([
      {text: '一気に', value: 'instant'}, {text: '画面を更新しながら', value: 'frames'}
    ]);
    expect(info.menus.errorParts?.items).toEqual([
      {text: 'メッセージ', value: 'message'}, {text: 'コード', value: 'code'}, {text: '値', value: 'value'}
    ]);
    const separate = {functionScopes: null, runModes: null, errorParts: null};
    expect({...info.menus, ...separate}).toEqual({...english.menus, ...separate});
    expect(english.blocks.map((block) => block.text)).toContain('return [VALUE]');
    vi.stubGlobal('Scratch', {...Scratch, translate: Object.assign((text: string) => text, {language: 'ja'})});
    expect(extension.functionMenu()).toEqual([{text: '（関数がありません）', value: ''}]);
  });
});

describe('NamedFunctionsExtension', () => {
  it('describes every block and implements each opcode', () => {
    const {extension} = setup();
    const info = extension.getInfo() as {id: string; blocks: Array<{opcode: string; blockType: string; isEdgeActivated?: boolean}>};
    expect(info.id).toBe('kubohiroyanamedfunctions');
    // Headings and buttons are not blocks. Every block is declared, also those the palette does not show.
    const blocks = info.blocks.filter((block) => block.opcode !== undefined);
    expect(new Set(blocks.map((block) => block.opcode))).toEqual(new Set(definitions.blocks.map((block) => block.opcode)));
    for (const block of blocks) {
      expect(typeof (extension as unknown as Record<string, unknown>)[block.opcode]).toBe('function');
      if (block.blockType === 'hat') expect(block.isEdgeActivated).toBe(false);
    }
  });

  it('shows the blocks for arrays only until another extension offers them', () => {
    vi.stubGlobal('Scratch', {...Scratch, BlockType: {...Scratch.BlockType, LABEL: 'label', BUTTON: 'button'}});
    const {extension, runtime} = setup();
    const shown = () => (extension.getInfo() as {blocks: Array<{opcode?: string; hideFromPalette?: boolean}>}).blocks
      .flatMap(({opcode, hideFromPalette}) => (opcode && !hideFromPalette ? [opcode] : []));
    expect(shown()).toContain('returnValue');
    expect(shown()).not.toContain('defineSchema');
    expect(shown()).not.toContain('arraySlice');
    extension.toggleMoreBlocks();
    expect(shown()).toEqual(expect.arrayContaining(['defineSchema', 'callFunction', 'arraySlice']));

    const port = (runtime as unknown as Record<symbol, ItemBlocksPort>)[ITEM_BLOCKS_PORT]!;
    const withdraw = port.adopt((opcode) => `other_${opcode}`);
    expect(shown()).toContain('defineSchema');
    expect(shown()).not.toContain('arraySlice');
    expect(port.run('arraySlice', {LIST: '[1,2,3]', START: '1', END: ''})).toBe('[2,3]');
    expect(port.run('dispose', {})).toBe('');
    withdraw();
    expect(shown()).toContain('arraySlice');
  });

  it('calls a function through the blocks', async () => {
    const {extension, run} = setup();
    const result = extension.callFunction({NAME: 'add', ARGS: '{"a":1,"b":2}'});
    const thread = run();
    expect(extension.functionArgument({PATH: 'b'}, {thread})).toBe(2);
    expect(extension.functionArgumentsJson({}, {thread})).toBe('{"a":1,"b":2}');
    const stopThisScript = vi.fn();
    extension.returnValue({VALUE: '{"sum":3}'}, {thread, stopThisScript});
    expect(stopThisScript).toHaveBeenCalled();
    await expect(result).resolves.toBe('{"sum":3}');
    expect(extension.lastError()).toBe('');
  });

  it('starts and awaits through promise references', async () => {
    const {extension, run} = setup();
    const ref = extension.startFunction({NAME: 'add', ARGS: '{"a":2,"b":2}'});
    expect(ref).toBe('{"$promise":"p_1"}');
    await flush();
    expect(extension.isSettled({PROMISE: ref})).toBe(false);
    extension.returnValue({VALUE: '4'}, {thread: run()});
    await expect(extension.awaitResult({PROMISE: ref})).resolves.toBe(4);
    await expect(extension.awaitAll({PROMISES: `[${ref}]`})).resolves.toBe('[4]');
  });

  it('records errors for bad JSON, unknown names, and invalid arguments', async () => {
    const {extension} = setup();
    expect(extension.callFunction({NAME: 'add', ARGS: '{oops'})).toBe('');
    expect(extension.lastError()).toContain('ARGS must be JSON');
    expect(extension.callFunction({NAME: 'nope', ARGS: ''})).toBe('');
    expect(extension.lastError()).toContain('Unknown function: nope');
    expect(extension.callFunction({NAME: 'add', ARGS: '{"a":1}'})).toBe('');
    expect(extension.lastError()).toContain('$.b is required');
    expect(extension.isDefined({NAME: 'add'})).toBe(true);
  });
});

describe('NamedFunctionsExtension schema blocks', () => {
  function setupSchemas(functionSchema = 'Scored') {
    const runtime = new FakeRuntime();
    runtime.targets = [
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'scored', schema: functionSchema}]),
      targetWithSchemas(
        [
          {
            name: 'Scored',
            body: [
              {kind: 'property', name: 'points', type: 'number'},
              {kind: 'limit', keyword: 'minimum', value: '0'}
            ]
          }
        ],
        'Stage',
        SCHEMA_BLOCK_OPCODES
      )
    ];
    return {runtime, extension: new NamedFunctionsExtension({runtime})};
  }

  it('never activates the define schema hat', () => {
    const {extension} = setupSchemas();
    expect(extension.defineSchema()).toBe(false);
  });

  it('reports the canonical JSON Schema a stack lowers to', () => {
    const {extension} = setupSchemas();
    expect(JSON.parse(extension.schemaJson({NAME: 'Scored'}))).toEqual({
      type: 'object',
      properties: {points: {type: 'number', minimum: 0}},
      required: ['points']
    });
    expect(extension.lastError()).toBe('');
  });

  it('reports an unknown schema as an empty string and an error', () => {
    const {extension} = setupSchemas();
    expect(extension.schemaJson({NAME: 'Missing'})).toBe('');
    expect(extension.lastError()).toContain('unknown schema "Missing"');
  });

  it('keeps valid schemas usable when another schema is broken', () => {
    const runtime = new FakeRuntime();
    runtime.targets = [
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'noop', schema: '{"type":"object","properties":{}}'}]),
      targetWithSchemas(
        [{name: 'Good', body: [{kind: 'property', name: 'a', type: 'string'}]}, {name: 'bad name'}],
        'Stage',
        SCHEMA_BLOCK_OPCODES
      )
    ];
    const extension = new NamedFunctionsExtension({runtime});

    expect(extension.isSchemaDefined({NAME: 'Good'})).toBe(true);
    expect(JSON.parse(extension.schemaJson({NAME: 'Good'}))).toEqual({
      type: 'object',
      properties: {a: {type: 'string'}},
      required: ['a']
    });
    expect(extension.lastError()).toBe('');

    expect(extension.schemaJson({NAME: 'Nope'})).toBe('');
    expect(extension.lastError()).toContain('unknown schema "Nope"');
    expect(extension.lastError()).toContain('invalid schema definitions: Stage (block schemaHat1)');
  });

  it('answers whether a schema is defined', () => {
    const {extension} = setupSchemas();
    expect(extension.isSchemaDefined({NAME: 'Scored'})).toBe(true);
    expect(extension.isSchemaDefined({NAME: 'Scored@1.0.0'})).toBe(true);
    expect(extension.isSchemaDefined({NAME: 'Scored@9.0.0'})).toBe(false);
    expect(extension.isSchemaDefined({NAME: 'Missing'})).toBe(false);
  });

  it('validates call arguments against a schema named by the function', async () => {
    const {runtime, extension} = setupSchemas();
    expect(extension.callFunction({NAME: 'scored', ARGS: '{"points":-1}'})).toBe('');
    expect(extension.lastError()).toContain('Invalid arguments for scored: $.points must be >= 0');
    expect(runtime.startedScripts).toEqual([]);

    const result = extension.callFunction({NAME: 'scored', ARGS: '{"points":7}'});
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'scored');
    expect(extension.defineFunction({NAME: 'scored'}, {thread})).toBe(true);
    extension.returnValue({VALUE: '7'}, {thread});
    await expect(result).resolves.toBe(7);
  });

  it('leaves the declarative body blocks as no-ops', () => {
    const {extension} = setupSchemas();
    expect(extension.schemaProperty()).toBeUndefined();
    expect(extension.schemaPropertySchema()).toBeUndefined();
    expect(extension.schemaPropertyArraySchema()).toBeUndefined();
    expect(extension.schemaConstraint()).toBeUndefined();
    expect(extension.schemaAllowedValues()).toBeUndefined();
    expect(extension.schemaAdditionalProperties()).toBeUndefined();
  });
});
