import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {readDefinitionValues, type DefinitionValues} from '../src/definition-block.js';
import {DEFINITION_BLOCKS_PORT, type DefinitionBlocksPort} from '../src/definition-block-port.js';
import {
  DEFINE_FUNCTION_OPCODE, DEFINE_WITH_ARGUMENTS_OPCODE, FUNCTION_HAT_OPCODES, NAMED_ARGUMENT_OPCODE, NamedFunctionsExtension
} from '../src/extension.js';
import {hasNameConflict, scanFunctionDefinitions} from '../src/function-registry.js';
import type {RuntimeTarget, SerializedBlock} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
type Json = Record<string, unknown>;

const stub = (language = 'en') =>
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {
      toString: (value: unknown) => String(value),
      toNumber: (value: unknown) => Number(value),
      toBoolean: (value: unknown) => (typeof value === 'string' ? !['', '0', 'false'].includes(value.toLowerCase()) : Boolean(value))
    },
    translate: Object.assign((message: string | {default: string}) => (typeof message === 'string' ? message : message.default), {language})
  });

beforeEach(() => stub());
afterEach(() => vi.unstubAllGlobals());

const schemaOf = (types: Record<string, string>) =>
  JSON.stringify({
    type: 'object',
    properties: Object.fromEntries(Object.entries(types).map(([name, type]) => [name, {type}])),
    required: Object.keys(types)
  });
const values = (over: Partial<DefinitionValues> = {}): DefinitionValues => ({
  name: 'add', scope: 'global', description: '', schema: schemaOf({a: 'number', ok: 'boolean'}), returns: '', exportAs: 'none', ...over
});

function setup() {
  const runtime = new FakeRuntime();
  const extension = new NamedFunctionsExtension({runtime});
  const port = () => (runtime as unknown as Record<symbol, DefinitionBlocksPort | undefined>)[DEFINITION_BLOCKS_PORT];
  return {runtime, extension, port};
}

describe('the hat that shows its arguments', () => {
  it('has a block for each argument, hexagonal when boolean, and offers it to editors', () => {
    const {extension, port} = setup();
    expect(port()).toMatchObject({hatOpcode: DEFINE_WITH_ARGUMENTS_OPCODE, argumentOpcode: NAMED_ARGUMENT_OPCODE});
    const made = port()!.definitionBlock(values({schema: schemaOf({a: 'number', ok: 'boolean', '[x]%1': 'array'})}));
    expect(made.info).toMatchObject({
      text: '[ICON] define add [ARG1] [ARG2] [ARG3]', blockType: 'hat', isDynamic: true, isEdgeActivated: false,
      arguments: {ICON: {type: 'image'}, ARG1: {type: 'string'}, ARG2: {type: 'Boolean'}, ARG3: {type: 'string'}}
    });
    expect(made.arguments).toMatchObject([
      {input: 'ARG1', name: 'a', info: {text: 'a', blockType: 'reporter', argumentName: 'a'}},
      {input: 'ARG2', name: 'ok', info: {text: 'ok', blockType: 'Boolean', argumentName: 'ok'}},
      {input: 'ARG3', name: '[x]%1', info: {text: '［x］％1', blockType: 'reporter', argumentName: '[x]%1'}}
    ]);
    // A schema that cannot be read leaves a hat to correct, not an error.
    expect(port()!.definitionBlock(values({schema: '{'})).arguments).toEqual([]);
    extension.dispose();
    expect(port()).toBeUndefined();
  });

  it('is made for an editor with a name and an id of its own', () => {
    const {port} = setup();
    const read = () => {
      const xml = port()!.newDefinition!('none', '足す & <引く>');
      expect(xml.startsWith(`<block type="${DEFINE_WITH_ARGUMENTS_OPCODE}">`)).toBe(true);
      const text = /blockInfo="([^"]*)"/u.exec(xml)![1]!.replace(/&#(\d+);/gu, (_match, code: string) => String.fromCharCode(Number(code)));
      return readDefinitionValues({blockInfo: JSON.parse(text) as unknown})!;
    };
    const [first, second] = [read(), read()];
    expect(first).toMatchObject({name: '足す & <引く>', scope: 'sprite', exportAs: 'none', runMode: 'instant'});
    expect(first.id).toMatch(/^[0-9a-f]{32}$/u);
    expect(second.id).not.toBe(first.id);
  });

  it('is in the palette with its argument blocks inside, and declared hidden for the VM when no sprite is edited', () => {
    const {extension} = setup();
    const blocks = extension.getInfo().blocks as Json[];
    const [xml] = blocks.filter((block) => block.blockType === 'xml').map((block) => String(block.xml));
    expect(xml!.match(/<shadow type="kubohiroyanamedfunctions_namedArgument">/gu)).toHaveLength(2);
    // The VM and Blockly both read attributes, so the JSON must survive being one.
    const text = /<mutation blockInfo="([^"]*)">/u.exec(xml!)![1]!.replace(/&#(\d+);/gu, (_match, code: string) => String.fromCharCode(Number(code)));
    expect(JSON.parse(text)).toMatchObject({namedDefinition: {name: 'my_function'}});
    for (const opcode of ['defineFunctionWithArguments', 'namedArgument']) {
      expect(blocks.filter((block) => block.opcode === opcode)).toMatchObject([{hideFromPalette: true, isDynamic: true}]);
    }
  });

  it('is Japanese in a Japanese editor, as listed in the README', () => {
    stub('ja');
    const text = String(setup().port()!.definitionBlock(values({name: 'my_function', schema: schemaOf({a: 'number', b: 'number'})})).info.text);
    expect(text).toBe('[ICON] 関数 my_function [ARG1] [ARG2] を定義する');
    expect(readFileSync(new URL('../README.ja.md', import.meta.url), 'utf8')).toContain('`' + text.replace('[ICON] ', '') + '`');
  });

  it('is a definition like any other, with the same rules', () => {
    const target = targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'old'}], 'A');
    const hat = (id: string, over: Partial<DefinitionValues>): SerializedBlock => ({
      id, opcode: DEFINE_WITH_ARGUMENTS_OPCODE, topLevel: true, mutation: {blockInfo: {namedDefinition: values(over)}}
    });
    const put = (...hats: SerializedBlock[]) => {
      for (const block of hats) target.blocks._blocks[block.id] = block;
    };
    put(hat('new', {name: ' add ', scope: 'sprite', description: 'Adds.', returns: '{"type":"number"}'}), hat('tool', {name: 'tool', exportAs: 'tool', description: 'T', runMode: 'frames'}));
    const scan = () => scanFunctionDefinitions([target], FUNCTION_HAT_OPCODES);
    expect(scan().errors).toEqual([]);
    // Values saved before run modes existed have none.
    expect(scan().functions.map(({runMode}) => runMode)).toEqual(['instant', 'instant', 'frames']);
    expect(scan().functions).toMatchObject([
      {name: 'add', scope: 'sprite', description: 'Adds.', returns: {type: 'number'}, exportAs: 'none', blockId: 'new'},
      {name: 'old'},
      {name: 'tool', scope: 'global', exportAs: 'tool'}
    ]);
    const conflict = (name: string, blockId = 'x') => hasNameConflict([target], FUNCTION_HAT_OPCODES, {target, blockId, name, scope: 'global'});
    expect([conflict('add'), conflict('add', 'new'), conflict('old', 'new'), conflict('other')]).toEqual([true, false, true, false]);
    put(hat('same', {name: 'old'}), hat('bad', {name: 'b d'}));
    expect(scan().errors).toHaveLength(2);
  });

  it('leaves an argument block empty, without an error, where no function runs', () => {
    const {extension} = setup();
    expect(extension.namedArgument({mutation: {blockInfo: {argumentName: 'a'}}})).toBe('');
    expect(extension.lastError()).toBe('');
    expect(extension.defineFunctionWithArguments({})).toBe(false);
  });
});

// See vm-integration.test.ts for SCRATCH_VM_PATH.
const vmPath = process.env.SCRATCH_VM_PATH;

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  interface VM {
    runtime: FakeRuntime & {getSpriteTargetByName(name: string): RuntimeTarget & {lookupVariableByNameAndType(name: string, type: string): {value: unknown}}};
    extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
    setCompilerOptions(options: {enabled: boolean}): void;
    loadProject(project: unknown): Promise<void>;
    toJSON(): string;
    quit(): void;
  }

  async function createVM(): Promise<VM> {
    const vm = new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
    vm.setCompilerOptions({enabled: compiler});
    if (!port) (vm.runtime as {getThreadExecutionPort?: unknown}).getThreadExecutionPort = undefined;
    vm.extensionManager._loadedExtensions.set(
      ID, vm.extensionManager._registerInternalExtension(new NamedFunctionsExtension({runtime: vm.runtime, ...compilerOf(vm)}))
    );
    return vm;
  }

  /**
   * define show (n) <ok> ([x]. y): return (join (n + 1) (join <ok> ([x]. y))); define twice (n): return ((n) * 2)
   * when flag clicked: set result to (call show with {"n": (call twice 20), ...}), set error to (last function error)
   */
  function project(definitionPort: DefinitionBlocksPort, args: string) {
    const blocks: Record<string, Json> = {};
    const add = (id: string, block: Json) => {
      blocks[id] = {next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false, ...block};
    };
    const mutation = (blockInfo: unknown) => ({mutation: {tagName: 'mutation', children: [], blockInfo}});
    const define = (id: string, name: string, types: Record<string, string>, next: string) => {
      const made = definitionPort.definitionBlock(values({name, schema: schemaOf(types)}));
      add(id, {
        opcode: DEFINE_WITH_ARGUMENTS_OPCODE, topLevel: true, x: 0, y: 0, next, ...mutation(made.info),
        inputs: Object.fromEntries(made.arguments.map(({input}) => [input, [1, `${id}${input}`]]))
      });
      for (const {input, info} of made.arguments) add(`${id}${input}`, {opcode: NAMED_ARGUMENT_OPCODE, parent: id, shadow: true, ...mutation(info)});
      return (blockId: string, parent: string, argument: string) => add(blockId, {
        opcode: NAMED_ARGUMENT_OPCODE, parent, ...mutation(made.arguments.find((entry) => entry.name === argument)!.info)
      });
    };
    const show = define('show', 'show', {n: 'number', ok: 'boolean', '[x]. y': 'string'}, 'showReturn');
    add('showReturn', {opcode: `${ID}_returnValue`, parent: 'show', inputs: {VALUE: [3, 'join1', [10, '']]}});
    add('join1', {opcode: 'operator_join', parent: 'showReturn', inputs: {STRING1: [3, 'plus', [10, '']], STRING2: [3, 'join2', [10, '']]}});
    add('plus', {opcode: 'operator_add', parent: 'join1', inputs: {NUM1: [3, 'n', [4, '']], NUM2: [1, [4, '1']]}});
    show('n', 'plus', 'n');
    add('join2', {opcode: 'operator_join', parent: 'join1', inputs: {STRING1: [3, 'not', [10, '']], STRING2: [3, 'x', [10, '']]}});
    add('not', {opcode: 'operator_not', parent: 'join2', inputs: {OPERAND: [2, 'ok']}});
    show('ok', 'not', 'ok');
    show('x', 'join2', '[x]. y');
    const twice = define('twice', 'twice', {n: 'number'}, 'twiceReturn');
    add('twiceReturn', {opcode: `${ID}_returnValue`, parent: 'twice', inputs: {VALUE: [3, 'times', [10, '']]}});
    add('times', {opcode: 'operator_multiply', parent: 'twiceReturn', inputs: {NUM1: [3, 'm', [4, '']], NUM2: [1, [4, '2']]}});
    twice('m', 'times', 'n');

    add('flag', {opcode: 'event_whenflagclicked', topLevel: true, x: 0, y: 300, next: 'set'});
    add('set', {opcode: 'data_setvariableto', parent: 'flag', next: 'set2', inputs: {VALUE: [3, 'call', [10, '']]}, fields: {VARIABLE: ['result', 'v-result']}});
    add('call', {opcode: `${ID}_callFunction`, parent: 'set', inputs: {NAME: [1, [10, 'show']], ARGS: [1, [10, args]]}});
    add('set2', {opcode: 'data_setvariableto', parent: 'set', next: 'set3', inputs: {VALUE: [3, 'call2', [10, '']]}, fields: {VARIABLE: ['twice', 'v-twice']}});
    add('call2', {opcode: `${ID}_callFunction`, parent: 'set2', inputs: {NAME: [1, [10, 'twice']], ARGS: [1, [10, '{"n":21}']]}});
    add('set3', {opcode: 'data_setvariableto', parent: 'set2', inputs: {VALUE: [3, 'error', [10, '']]}, fields: {VARIABLE: ['error', 'v-error']}});
    add('error', {opcode: `${ID}_lastError`, parent: 'set3'});
    const base = {
      variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
      costumes: [{name: 'c', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
    };
    return {
      targets: [
        {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
        {
          ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
          draggable: false, rotationStyle: 'all around',
          variables: {'v-result': ['result', 'unset'], 'v-twice': ['twice', 'unset'], 'v-error': ['error', 'unset']}
        }
      ],
      monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
    };
  }

  async function run(vm: VM) {
    const runtime = vm.runtime as unknown as {greenFlag(): void; _step(): void};
    const variable = (name: string) => vm.runtime.getSpriteTargetByName('S').lookupVariableByNameAndType(name, '');
    for (const name of ['result', 'twice', 'error']) variable(name).value = 'unset';
    runtime.greenFlag();
    for (let step = 0; step < 50 && variable('error').value === 'unset'; step++) {
      runtime._step();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return ['result', 'twice', 'error'].map((name) => variable(name).value);
  }

  it('gives the script the value of each argument block, also after saving and loading', async () => {
    const vm = await createVM();
    const definitionPort = (vm.runtime as unknown as Record<symbol, DefinitionBlocksPort>)[DEFINITION_BLOCKS_PORT]!;
    await vm.loadProject(project(definitionPort, '{"n":40,"ok":false,"[x]. y":"!"}'));
    expect(await run(vm)).toEqual(['41true!', 42, '']);
    const saved = JSON.parse(vm.toJSON());
    vm.quit();
    const reopened = await createVM();
    await reopened.loadProject(structuredClone(saved));
    expect(JSON.parse(reopened.toJSON()).targets[1].blocks).toEqual(saved.targets[1].blocks);
    expect(await run(reopened)).toEqual(['41true!', 42, '']);
    reopened.quit();
  });
});
