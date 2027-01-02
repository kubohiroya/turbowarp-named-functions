import {NamedFunctionsExtension} from '../src/extension.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import {describe, expect, it, vi} from 'vitest';
import {EditorRegistry, createFixedInputEditor} from '@kubohiroya/turbowarp-extension-data-editor';
import {createSchemaBundleEditor} from '@kubohiroya/turbowarp-extension-data-editor/rjsf';
import type {BlockSnapshot, JsonValue} from '@kubohiroya/turbowarp-extension-data-editor';
import {extensionConfig} from '../src/config.js';
import {createFixedInputEditorDefinitions} from '../src/fixed-input-editors.js';
import type {FunctionDefinition} from '../src/function-registry.js';
import {resolveSchemaReference, scanFunctionDefinitions} from '../src/composition.js';
import {
  formSchema,
  jsonInputEditorDefinitions,
  validateCallArguments,
  type FunctionLookup
} from '../src/json-input-editors.js';

const add: FunctionDefinition = {
  name: 'add',
  scope: 'global',
  description: '',
  parameters: {type: 'object', properties: {a: {type: 'number'}, b: {type: 'number'}}, required: ['a', 'b']},
  exportAs: 'none',
  runMode: 'instant',
  targetName: 'Sprite1',
  blockId: 'hat',
  target: {blocks: {_blocks: {}}}
};
const functions = () => [add];

type Slot = BlockSnapshot['arguments'][string];
const literal = (value: string): Slot => ({kind: 'literal', value});
/** What the GUI reports: `arguments` holds only the edited input, and `contextArguments` the function's name. */
const callBlock = (opcode: string, contextArguments: Record<string, Slot> | undefined, args = '{"a":1,"b":2}'): BlockSnapshot => ({
  targetId: 't', blockId: 'b', opcode: `${extensionConfig.id}_${opcode}`, revision: '1',
  arguments: {ARGS: literal(args)}, ...(contextArguments ? {contextArguments} : {})
});
const byName = (name: Slot) => callBlock('callFunction', {NAME: name});

/** Opens the block through the real registry and session, as the GUI does. */
function openCall(block: BlockSnapshot, lookup: FunctionLookup) {
  const registry = new EditorRegistry();
  for (const definition of jsonInputEditorDefinitions(lookup)) registry.register(createSchemaBundleEditor(definition));
  const written: unknown[] = [];
  const session = registry.open(block, {
    readBlock: () => block, commit: (request) => {written.push(...request.changes);}
  })!;
  const check = async (data: JsonValue) => {
    session.setDraft({data});
    const result = await session.save();
    return result.status === 'invalid' ? result.issues.map((issue) => issue.path ?? issue.message) : result.status;
  };
  return {session, written, check};
}
/** The properties of the schema the form shows; undefined when it is the general one. */
function fields(block: BlockSnapshot, lookup: FunctionLookup): unknown {
  const definition = jsonInputEditorDefinitions(lookup).find(({opcodes}) => opcodes.includes(block.opcode))!;
  const chosen = definition.resolveSchemaBundle!(block) ?? definition.schemaBundle;
  return (chosen.root.document as {properties?: unknown}).properties;
}

describe('JSON input editors', () => {
  it('covers every JSON input except define function', () => {
    const covered = jsonInputEditorDefinitions(functions).flatMap((definition) =>
      definition.opcodes.map((opcode) => `${opcode.slice(extensionConfig.id.length + 1)}.${definition.argument}`)
    );
    expect(covered.sort()).toEqual([
      'awaitAll.PROMISES', 'awaitBranches.PROMISE', 'awaitResult.PROMISE', 'callFunction.ARGS', 'callFunctionFromMenu.ARGS', 'isSettled.PROMISE', 'startFunction.ARGS'
    ]);
  });

  it('registers next to the fixed-input editor in a real registry', () => {
    const registry = new EditorRegistry();
    registry.registerFixed(createFixedInputEditor(createFixedInputEditorDefinitions(() => false, {list: () => [], resolve: () => ({})}, () => ({info: {}, arguments: []}))[0]!));
    for (const definition of jsonInputEditorDefinitions(functions)) {
      registry.register(createSchemaBundleEditor(definition));
    }
    expect(registry.resolve(`${extensionConfig.id}_callFunction`)).toBeDefined();
    expect(registry.resolve(`${extensionConfig.id}_awaitAll`)).toBeDefined();
  });

  it('checks call arguments against the named function', () => {
    expect(validateCallArguments({a: 1, b: 2}, byName(literal('add')), 'NAME', functions)).toEqual([]);
    expect(validateCallArguments({a: 1}, byName(literal('add')), 'NAME', functions)).toEqual([
      {message: expect.stringContaining('b')}
    ]);
    expect(validateCallArguments({}, byName(literal('nope')), 'NAME', functions)).toEqual([
      {message: 'Unknown function: nope'}
    ]);
    expect(validateCallArguments({}, byName({kind: 'reporter'}), 'NAME', functions)).toEqual([]);
  });

  it('shows the arguments of the function each call block names', () => {
    const greet = {...add, name: 'greet', parameters: {type: 'object', properties: {name: {type: 'string'}}}};
    const lookup = vi.fn(() => [add, greet]);
    for (const [opcode, input] of [['callFunction', 'NAME'], ['startFunction', 'NAME'], ['callFunctionFromMenu', 'FUNCTION']] as const) {
      expect(fields(callBlock(opcode, {[input]: literal('add')}), lookup)).toEqual(add.parameters.properties);
      // The same block, opened again after its function name changed.
      expect(fields(callBlock(opcode, {[input]: literal(' greet ')}), lookup)).toEqual({name: {type: 'string'}});
    }
    expect(lookup).toHaveBeenCalledWith('t');
  });

  it('checks types, required arguments, ranges, and choices before saving', async () => {
    const parameters = {
      type: 'object',
      properties: {
        n: {type: 'number', minimum: 1, maximum: 5}, text: {type: 'string', minLength: 2}, on: {type: 'boolean'},
        color: {type: 'string', enum: ['red', 'blue']}
      },
      required: ['n'], additionalProperties: false
    };
    const {check, written} = openCall(callBlock('callFunction', {NAME: literal('add')}, '{"n":2}'), () => [{...add, parameters}]);
    expect(await check({})).toEqual(['/n']);
    expect(await check({n: 6, text: 'x', on: 'yes', color: 'green', extra: 1}))
      .toEqual(expect.arrayContaining(['/n', '/text', '/on', '/color', '/extra']));
    expect(written).toEqual([]);
    expect(await check({n: 3, text: 'ok', on: true, color: 'blue'})).toBe('saved');
    expect(written).toEqual([{argument: 'ARGS', value: '{"n":3,"text":"ok","on":true,"color":"blue"}'}]);
  });

  it('shows the arguments of a function whose args schema is a schema name', () => {
    const text = (id: string, value: string) => ({id, opcode: 'text', fields: {TEXT: {name: 'TEXT', value}}});
    const input = (name: string) => ({name, block: name, shadow: name});
    const blocks = {
      hat: {id: 'hat', opcode: 'hat', topLevel: true, fields: {},
        inputs: {NAME: input('NAME'), DESCRIPTION: input('DESCRIPTION'), SCHEMA: input('SCHEMA')}},
      NAME: text('NAME', 'score'), DESCRIPTION: text('DESCRIPTION', ''), SCHEMA: text('SCHEMA', 'Player')
    };
    const player = {type: 'object', properties: {points: {type: 'number', minimum: 0}}, required: ['points']};
    const target = {blocks: {_blocks: blocks}} as unknown as FunctionDefinition['target'];
    const scan = scanFunctionDefinitions([target], 'hat', {resolveSchema: (reference, label) => resolveSchemaReference(
      [{name: 'Player', version: '1.0.0', schema: player, targetName: 'S', blockId: 's'}], reference, label)});
    expect(scan.errors).toEqual([]);
    expect(fields(byName(literal('score')), () => scan.functions)).toEqual(player.properties);
  });

  it('keeps the stored value when the function is unknown, plugged in, or not reported by an older GUI', async () => {
    for (const context of [{NAME: literal('nope')}, {NAME: {kind: 'reporter'} as const}, undefined]) {
      const block = callBlock('callFunction', context, '{"kept": true}');
      expect(fields(block, functions)).toBeUndefined();
      const {session, written} = openCall(block, functions);
      expect(session.getDraft()).toEqual({data: {kept: true}});
      const result = await session.save();
      expect(result.status).toBe(context?.NAME.kind === 'literal' ? 'invalid' : 'saved');
      expect(written).toEqual([]);
    }
  });

  it('opens a form for schemas with keywords that calls ignore', async () => {
    const parameters = {
      type: 'object', title: 5, $ref: 'https://example.invalid/none', required: ['a', 'a'],
      properties: {
        a: {type: ['string', 'string'], format: 'no-such-format', pattern: '(', title: 'A'},
        list: {type: 'array', items: {type: 'integer', multipleOf: 0}},
        pair: {const: [1, 1]}
      }
    };
    expect(formSchema(parameters)).toEqual({
      type: 'object', required: ['a'],
      properties: {a: {type: ['string'], title: 'A'}, list: {type: 'array', items: {type: 'integer'}}, pair: {const: [1, 1]}}
    });
    const {check} = openCall(byName(literal('add')), () => [{...add, parameters}]);
    expect(await check({a: 1})).toEqual(['/a']);
    expect(await check({a: 'x', list: [1]})).toBe('saved');
  });

  it('registers beside the forms through the GUI API, and unregisters on dispose', () => {
    const live = new Set<string>();
    const register = (kind: string) => vi.fn(({editorId}: {editorId: string}) => {
      live.add(`${kind} ${editorId}`);
      return () => {live.delete(`${kind} ${editorId}`);};
    });
    const registerSchemaBundle = register('json');
    vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerSchemaBundle, registerFixedInputEditor: register('form')}}});
    try {
      const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
      expect(registerSchemaBundle).toHaveBeenCalledTimes(4);
      expect(live.size).toBe(6);
      extension.dispose();
      expect([...live]).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
