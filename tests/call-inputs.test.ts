import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {CALL_BLOCKS_PORT, type CallBlocksPort} from '../src/call-block-port.js';
import {callBlockText, callShapeOf, collectArguments, readCallShape} from '../src/call-inputs.js';
import {DEFINE_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import type {FunctionRef} from '../src/function-reference.js';
import type {RuntimeTarget} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
const OPCODE = 'callFunctionWithInputs';
const toBoolean = (value: unknown) =>
  typeof value === 'string' ? !['', '0', 'false'].includes(value.toLowerCase()) : Boolean(value);

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: (value: unknown) => String(value), toNumber: (value: unknown) => Number(value), toBoolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const objectOf = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required
});

interface CallBlock {
  opcode: string;
  text: string;
  hideFromPalette?: boolean;
  isDynamic: boolean;
  disableMonitor: boolean;
  arguments: Record<string, {type: string; defaultValue?: unknown}>;
  namedFunction: {name: string};
}

const reference = (name: string): FunctionRef => ({$function: name});
const callBlocks = (extension: NamedFunctionsExtension) =>
  (extension.getInfo().blocks as CallBlock[]).filter((block) => block.opcode === OPCODE);

describe('the shape of a call block', () => {
  it('names inputs by position, so any JSON key can be an argument', () => {
    const parameters = objectOf({'a b': {type: 'number'}, '[x]%1': {type: 'string'}});
    const shape = callShapeOf({name: 'f [%2]', parameters})!;
    expect(shape.parameters).toEqual([
      {input: 'ARG1', name: 'a b', type: 'number'},
      {input: 'ARG2', name: '[x]%1', type: 'string'}
    ]);
    expect(callBlockText(shape, 'call')).toBe('call f ［％2］ a b [ARG1] ［x］％1 [ARG2]');
  });

  it('is limited to required arguments of one plain type', () => {
    const shape = (parameters: unknown) => callShapeOf({name: 'f', parameters: parameters as Record<string, unknown>});
    expect(shape(objectOf({}))?.parameters).toEqual([]);
    expect(shape(objectOf({a: {type: 'number'}}, []))).toBeNull();
    expect(shape(objectOf({a: {type: 'number'}}, ['a', 'b']))).toBeNull();
    expect(shape(objectOf({a: {type: 'array'}}))).toBeNull();
    expect(shape(objectOf({a: {type: ['number', 'string']}}))).toBeNull();
    expect(shape(objectOf({a: {}}))).toBeNull();
    expect(shape({})).toBeNull();
  });

  it('converts values by type and keeps the ones that do not fit', () => {
    const shape = callShapeOf({
      name: 'f',
      parameters: objectOf({
        n: {type: 'number'}, i: {type: 'integer'}, bad: {type: 'number'}, empty: {type: 'number'},
        s: {type: 'string'}, yes: {type: 'boolean'}, no: {type: 'boolean'}
      })
    })!;
    const args = {ARG1: '2', ARG2: '1e3', ARG3: 'abc', ARG4: '', ARG5: 5, ARG6: true};
    expect(collectArguments(shape, args, Scratch.Cast, reference)).toEqual({n: 2, i: 1000, bad: 'abc', empty: '', s: '5', yes: true, no: false});
  });

  it('keeps an argument named __proto__ as an ordinary one', () => {
    const shape = {name: 'f', parameters: [{input: 'ARG1', name: '__proto__', type: 'number' as const}]};
    expect(Object.keys(collectArguments(shape, {ARG1: 1}, Scratch.Cast, reference))).toEqual(['__proto__']);
  });

  it('takes a function by its value or its name', () => {
    const shape = callShapeOf({name: 'f', parameters: objectOf({f: {'x-function': {}}, g: {type: 'object', 'x-function': {}}})})!;
    expect(shape.parameters.map(({type}) => type)).toEqual(['function', 'function']);
    expect(collectArguments(shape, {ARG1: 'add', ARG2: '{"$function":"own","sprite":"A"}'}, Scratch.Cast, reference))
      .toEqual({f: {$function: 'add'}, g: {$function: 'own', sprite: 'A'}});
  });

  it('ignores a mutation that does not describe a call', () => {
    expect(readCallShape({}, undefined)).toBeNull();
    expect(readCallShape({mutation: {blockInfo: {}}}, undefined)).toBeNull();
    const parameters = [{input: 'ARG1', name: 'a', type: 'object'}];
    expect(readCallShape({mutation: {blockInfo: {namedFunction: {name: 'f', parameters}}}}, undefined)).toBeNull();
  });
});

describe('the palette', () => {
  const add = {name: 'add', schema: JSON.stringify(objectOf({a: {type: 'number'}, ok: {type: 'boolean'}}))};
  function setup() {
    const runtime = new FakeRuntime() as FakeRuntime & {
      editing?: RuntimeTarget | undefined;
      getEditingTarget(): RuntimeTarget | undefined;
      extensionManager: {refreshBlocks: ReturnType<typeof vi.fn<(extensionId: string) => Promise<unknown>>>};
    };
    runtime.targets = [
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [add, {name: 'own', scope: 'sprite', exportAs: 'none'}, {name: 'free', schema: '{"type":"object","properties":{"x":{}}}'}], 'A'),
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [], 'B')
    ];
    runtime.getEditingTarget = () => runtime.editing;
    const extension = new NamedFunctionsExtension({runtime});
    runtime.extensionManager = {
      refreshBlocks: vi.fn(async () => {
        extension.getInfo();
      })
    };
    const names = () => callBlocks(extension).filter((block) => !block.hideFromPalette).map((block) => block.namedFunction.name);
    return {runtime, extension, names};
  }

  it('has a block for each function the edited sprite can call', () => {
    const {runtime, extension, names} = setup();
    runtime.editing = runtime.targets[0];
    expect(names().sort()).toEqual(['add', 'own']);
    runtime.editing = runtime.targets[1];
    expect(names()).toEqual(['add']);
    expect(callBlocks(extension)[1]).toMatchObject({
      text: 'call add a [ARG1] ok [ARG2]',
      isDynamic: true,
      disableMonitor: true,
      arguments: {ARG1: {type: 'number', defaultValue: 0}, ARG2: {type: 'Boolean'}}
    });
  });

  it('has a block that starts each of these functions too', () => {
    const {runtime, extension} = setup();
    runtime.editing = runtime.targets[1];
    const starts = (extension.getInfo().blocks as CallBlock[]).filter(({opcode}) => opcode === 'startFunctionWithInputs');
    expect(starts.map(({text, hideFromPalette}) => [text, hideFromPalette])).toEqual([['start ', true], ['start add a [ARG1] ok [ARG2]', undefined]]);
    expect({...starts[1], opcode: OPCODE, text: ''}).toEqual({...callBlocks(extension)[1], text: ''});
  });

  it('tells an editor the blocks of every sprite, whichever is edited, until it is disposed', () => {
    const {runtime, extension} = setup();
    runtime.editing = runtime.targets[1];
    runtime.targets.forEach((target, index) => {
      target.id = `t${index}`;
    });
    const port = () => (runtime as unknown as Record<symbol, CallBlocksPort | undefined>)[CALL_BLOCKS_PORT];
    const names = (targetId: string) =>
      port()!.callBlocks(targetId).map((info) => (info as unknown as CallBlock).namedFunction.name).sort();
    expect(port()!.opcode).toBe(`${ID}_${OPCODE}`);
    expect(names('t0')).toEqual(['add', 'own']);
    expect(names('t1')).toEqual(['add']);
    expect(names('missing')).toEqual([]);
    expect(port()!.callBlocks('t1')[0]).toEqual(callBlocks(extension)[1]);
    const start = `${ID}_startFunctionWithInputs`;
    expect(port()!.opcodes).toEqual([`${ID}_${OPCODE}`, start]);
    const starts = (extension.getInfo().blocks as CallBlock[]).filter(({opcode}) => opcode === 'startFunctionWithInputs');
    expect(port()!.callBlocks('t1', start)).toEqual([starts[1]]);
    extension.dispose();
    expect(port()).toBeUndefined();
  });

  it('is Japanese in a Japanese editor, as listed in the README', () => {
    vi.stubGlobal('Scratch', {...Scratch, translate: Object.assign((text: string) => text, {language: 'ja'})});
    const {runtime} = setup();
    const add = callBlocks(new NamedFunctionsExtension({runtime})).find((block) => !block.hideFromPalette);
    expect(add?.text).toBe('関数 add を呼び出す a [ARG1] ok [ARG2]');
    const example = callShapeOf({name: 'add', parameters: objectOf({a: {type: 'number'}, b: {type: 'number'}})})!;
    const readme = readFileSync(new URL('../README.ja.md', import.meta.url), 'utf8');
    for (const word of ['を呼び出す', 'を開始する']) expect(readme).toContain('`' + callBlockText(example, '関数', word) + '`');
  });

  it('always declares the opcode, hidden, so saved blocks load without a matching function', () => {
    const {runtime, extension} = setup();
    runtime.targets = [];
    expect(callBlocks(extension)).toMatchObject([{hideFromPalette: true, isDynamic: true}]);
  });

  it('is rebuilt only when a definition changes, once per burst of changes', () => {
    vi.useFakeTimers();
    const {runtime, extension} = setup();
    extension.getInfo();
    runtime.emit('PROJECT_CHANGED');
    vi.runAllTimers();
    expect(runtime.extensionManager.refreshBlocks).not.toHaveBeenCalled();

    runtime.targets = [targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{...add, name: 'plus'}], 'A')];
    runtime.emit('PROJECT_CHANGED');
    runtime.emit('PROJECT_CHANGED');
    vi.runAllTimers();
    expect(runtime.extensionManager.refreshBlocks).toHaveBeenCalledExactlyOnceWith(ID);

    runtime.targets = [];
    runtime.emit('PROJECT_CHANGED');
    extension.dispose();
    vi.runAllTimers();
    expect(runtime.extensionManager.refreshBlocks).toHaveBeenCalledTimes(1);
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
  type Json = Record<string, unknown>;
  interface VM {
    runtime: FakeRuntime & {
      _editingTarget?: unknown;
      getSpriteTargetByName(name: string): {
        id: string;
        lookupVariableByNameAndType(name: string, type: string): {value: unknown};
      };
      _primitives: Record<string, unknown>;
      compilerOptions: {enabled: boolean};
    };
    extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
    setCompilerOptions(options: {enabled: boolean}): void;
    loadProject(project: unknown): Promise<void>;
    toJSON(): string;
    quit(): void;
  }

  const schema = JSON.stringify(objectOf({
    n: {type: 'number'}, i: {type: 'integer'}, s: {type: 'string'}, yes: {type: 'boolean'}, no: {type: 'boolean'}
  }));

  /** when flag clicked: set result to (call echo ...), set error to (last function error) */
  function project(info: CallBlock, number: string, integer: string) {
    const blocks: Record<string, Json> = {};
    const add = (id: string, block: Json) => {
      blocks[id] = {next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false, ...block};
    };
    add('hat', {
      opcode: `${ID}_defineFunction`, topLevel: true, x: 0, y: 0, next: 'return',
      inputs: {NAME: [1, [10, 'echo']], DESCRIPTION: [1, [10, 'echo']], SCHEMA: [1, [10, schema]]},
      fields: {SCOPE: ['sprite', null], EXPORT: ['none', null]}
    });
    add('return', {opcode: `${ID}_returnValue`, parent: 'hat', inputs: {VALUE: [3, 'json', [10, '']]}});
    add('json', {opcode: `${ID}_functionArgumentsJson`, parent: 'return'});
    add('flag', {opcode: 'event_whenflagclicked', topLevel: true, x: 0, y: 300, next: 'set'});
    add('set', {
      opcode: 'data_setvariableto', parent: 'flag', next: 'setError',
      inputs: {VALUE: [3, 'call', [10, '']]}, fields: {VARIABLE: ['result', 'v-result']}
    });
    add('call', {
      opcode: `${ID}_${OPCODE}`, parent: 'set',
      inputs: {
        ARG1: [3, [12, 'score', 'v-score'], [4, '0']],
        ARG2: [1, [4, integer]],
        ARG3: [1, [10, '007']],
        ARG4: [2, 'equals']
      },
      mutation: {tagName: 'mutation', children: [], blockInfo: JSON.parse(JSON.stringify(info)) as Json}
    });
    add('equals', {opcode: 'operator_equals', parent: 'call', inputs: {OPERAND1: [1, [10, '1']], OPERAND2: [1, [10, '1']]}});
    add('setError', {
      opcode: 'data_setvariableto', parent: 'set',
      inputs: {VALUE: [3, 'error', [10, '']]}, fields: {VARIABLE: ['error', 'v-error']}
    });
    add('error', {opcode: `${ID}_lastError`, parent: 'setError'});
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
          variables: {'v-score': ['score', number], 'v-result': ['result', 'unset'], 'v-error': ['error', 'unset']}
        }
      ],
      monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
    };
  }

  async function createVM(): Promise<VM> {
    const VirtualMachine = createRequire(import.meta.url)(vmPath as string) as new () => VM;
    const vm = new VirtualMachine();
    vm.setCompilerOptions({enabled: compiler});
    if (!port) (vm.runtime as {getThreadExecutionPort?: unknown}).getThreadExecutionPort = undefined;
    const service = vm.extensionManager._registerInternalExtension(new NamedFunctionsExtension({runtime: vm.runtime, ...compilerOf(vm)}));
    vm.extensionManager._loadedExtensions.set(ID, service);
    return vm;
  }

  async function run(vm: VM) {
    const runtime = vm.runtime as unknown as {greenFlag(): void; _step(): void; threads: unknown[]};
    const sprite = vm.runtime.getSpriteTargetByName('S');
    const read = (name: string) => sprite.lookupVariableByNameAndType(name, '').value;
    runtime.greenFlag();
    for (let step = 0; step < 50 && read('error') === 'unset'; step++) {
      runtime._step();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return {result: read('result') as string, error: read('error')};
  }

  const shape = {name: 'echo', parameters: callShapeOf({name: 'echo', parameters: JSON.parse(schema) as Json})!.parameters};
  const info = {opcode: OPCODE, blockType: 'reporter', isDynamic: true, text: callBlockText(shape, 'call'), arguments: {}, namedFunction: shape} as unknown as CallBlock;

  it('passes plugged-in blocks with the types of the schema, also after saving and loading', async () => {
    const vm = await createVM();
    await vm.loadProject(project(info, '40', '2'));
    const expected = {n: 40, i: 2, s: '007', yes: true, no: false};
    const first = await run(vm);
    expect(first.error).toBe('');
    expect(JSON.parse(first.result)).toEqual(expected);

    const saved = vm.toJSON();
    vm.quit();
    const reopened = await createVM();
    await reopened.loadProject(JSON.parse(saved));
    expect(JSON.parse(reopened.toJSON()).targets[1].blocks.call).toEqual(JSON.parse(saved).targets[1].blocks.call);
    const sprite = reopened.runtime.getSpriteTargetByName('S');
    sprite.lookupVariableByNameAndType('result', '').value = 'unset';
    sprite.lookupVariableByNameAndType('error', '').value = 'unset';
    const second = await run(reopened);
    expect(JSON.parse(second.result)).toEqual(expected);
    reopened.quit();
  });

  it('reports values that do not match the schema', async () => {
    const vm = await createVM();
    await vm.loadProject(project(info, 'abc', '2.5'));
    const {result, error} = await run(vm);
    expect(result).toBe('');
    expect(error).toBe('Invalid arguments for echo: $.n must be number; $.i must be integer');
    vm.quit();
  });
});
