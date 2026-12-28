import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {argumentBlockText, argumentShapesOf, argumentValue, readArgumentShape} from '../src/argument-blocks.js';
import {DEFINE_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import type {RuntimeTarget} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const objectOf = (properties: Record<string, unknown>) => ({type: 'object', properties});

interface ArgumentBlock {
  opcode: string;
  blockType: string;
  text: string;
  hideFromPalette?: boolean;
  namedArgument: {name: string; boolean: boolean};
}

describe('the shape of an argument block', () => {
  it('lists each name and shape once, with optional arguments and any type', () => {
    const first = {parameters: objectOf({a: {type: 'number'}, ok: {type: 'boolean'}, list: {type: 'array'}, any: {}})};
    const second = {parameters: objectOf({a: {type: 'string'}, ok: {type: 'string'}, ' ': {type: 'string'}})};
    expect(argumentShapesOf([first, second])).toEqual([
      {name: 'a', boolean: false},
      {name: 'ok', boolean: true},
      {name: 'list', boolean: false},
      {name: 'any', boolean: false},
      {name: 'ok', boolean: false}
    ]);
    expect(argumentShapesOf([{parameters: {type: 'object'}}])).toEqual([]);
  });

  it('shows a name that block text would read as an input', () => {
    expect(argumentBlockText({name: '[x] %1', boolean: false})).toBe('［x］ ％1');
  });

  it('reads the name as a key, not as a path or an inherited property', () => {
    const plain = (name: string) => ({name, boolean: false});
    expect(argumentValue(plain('a.b'), {'a.b': 1, a: {b: 2}})).toBe(1);
    expect(argumentValue(plain('toString'), {})).toBe('');
    expect(argumentValue(plain('list'), {list: [1, 2]})).toBe('[1,2]');
    expect(argumentValue(plain('a'), null)).toBe('');
    expect(argumentValue({name: 'ok', boolean: true}, {ok: true})).toBe(true);
    expect(argumentValue({name: 'ok', boolean: true}, {})).toBe(false);
  });

  it('ignores a mutation that does not name an argument', () => {
    expect(readArgumentShape({}, undefined)).toBeNull();
    expect(readArgumentShape({mutation: {blockInfo: {namedArgument: {name: 1}}}}, undefined)).toBeNull();
  });
});

describe('the palette', () => {
  const schema = JSON.stringify(objectOf({a: {type: 'number'}, ok: {type: 'boolean'}}));
  function setup() {
    const runtime = new FakeRuntime() as FakeRuntime & {
      editing?: RuntimeTarget | undefined;
      getEditingTarget(): RuntimeTarget | undefined;
      extensionManager: {refreshBlocks: ReturnType<typeof vi.fn<(extensionId: string) => Promise<unknown>>>};
    };
    runtime.targets = [
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'add', schema}], 'A'),
      targetWithFunctions(DEFINE_FUNCTION_OPCODE, [], 'B')
    ];
    runtime.getEditingTarget = () => runtime.editing;
    const extension = new NamedFunctionsExtension({runtime});
    runtime.extensionManager = {refreshBlocks: vi.fn(async () => undefined)};
    const blocks = () => (extension.getInfo().blocks as ArgumentBlock[]).filter(({opcode}) => opcode === 'namedArgument');
    return {runtime, blocks};
  }

  it('has the arguments of the functions the edited sprite defines, not of those it can only call', () => {
    const {runtime, blocks} = setup();
    runtime.editing = runtime.targets[0];
    expect(blocks()).toMatchObject([
      {hideFromPalette: true},
      {text: 'a', blockType: 'reporter', namedArgument: {name: 'a', boolean: false}},
      {text: 'ok', blockType: 'Boolean', namedArgument: {name: 'ok', boolean: true}}
    ]);
    runtime.editing = runtime.targets[1];
    expect(blocks()).toMatchObject([{hideFromPalette: true}]);
  });

  it('is rebuilt when an argument that call blocks do not show changes', () => {
    vi.useFakeTimers();
    const {runtime, blocks} = setup();
    runtime.editing = runtime.targets[0];
    blocks();
    // No call block has an input for an object, so only the argument block changes here.
    const object = JSON.stringify(objectOf({point: {type: 'object'}}));
    runtime.targets = [targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'add', schema: object}], 'A')];
    runtime.editing = runtime.targets[0];
    runtime.emit('PROJECT_CHANGED');
    vi.runAllTimers();
    expect(runtime.extensionManager.refreshBlocks).toHaveBeenCalledExactlyOnceWith(ID);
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
    runtime: FakeRuntime & {
      greenFlag(): void;
      _step(): void;
      getSpriteTargetByName(name: string): {
        lookupVariableByNameAndType(name: string, type: string): {value: unknown};
      };
    };
    extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
    setCompilerOptions(options: {enabled: boolean}): void;
    loadProject(project: unknown): Promise<void>;
    toJSON(): string;
    quit(): void;
  }

  /** define f: if <loud> then return (join (name) (n)), return (n). Then set result to f with ARGS. */
  function project(args: string) {
    const blocks: Record<string, Record<string, unknown>> = {};
    const add = (id: string, parent: string | null, block: Record<string, unknown>) => {
      blocks[id] = {next: null, parent, inputs: {}, fields: {}, shadow: false, topLevel: parent === null, x: 0, y: 0, ...block};
    };
    const argument = (id: string, parent: string, name: string, boolean = false) => add(id, parent, {
      opcode: `${ID}_namedArgument`,
      mutation: {
        tagName: 'mutation',
        children: [],
        blockInfo: {
          opcode: 'namedArgument', blockType: boolean ? 'Boolean' : 'reporter', isDynamic: true, text: name, arguments: {},
          namedArgument: {name, boolean}
        }
      }
    });
    const schema = JSON.stringify(objectOf({n: {type: 'number'}, 'a.b': {type: 'string'}, loud: {type: 'boolean'}}));
    add('hat', null, {
      opcode: DEFINE_FUNCTION_OPCODE, next: 'if',
      inputs: {NAME: [1, [10, 'f']], DESCRIPTION: [1, [10, 'f']], SCHEMA: [1, [10, schema]]},
      fields: {SCOPE: ['sprite', null], EXPORT: ['none', null]}
    });
    add('if', 'hat', {opcode: 'control_if', next: 'short', inputs: {CONDITION: [2, 'loud'], SUBSTACK: [2, 'long']}});
    argument('loud', 'if', 'loud', true);
    add('long', 'if', {opcode: `${ID}_returnValue`, inputs: {VALUE: [3, 'join', [10, '']]}});
    add('join', 'long', {opcode: 'operator_join', inputs: {STRING1: [3, 'text', [10, '']], STRING2: [3, 'n1', [10, '']]}});
    argument('text', 'join', 'a.b');
    argument('n1', 'join', 'n');
    add('short', 'if', {opcode: `${ID}_returnValue`, inputs: {VALUE: [3, 'n2', [10, '']]}});
    argument('n2', 'short', 'n');
    add('flag', null, {opcode: 'event_whenflagclicked', next: 'set'});
    add('set', 'flag', {
      opcode: 'data_setvariableto', next: 'outside', inputs: {VALUE: [3, 'call', [10, '']]}, fields: {VARIABLE: ['result', 'v-result']}
    });
    add('call', 'set', {opcode: `${ID}_callFunction`, inputs: {NAME: [1, [10, 'f']], ARGS: [1, [10, args]]}});
    // An argument outside of a function has no value, and says why.
    add('outside', 'set', {
      opcode: 'data_setvariableto', next: 'setError', inputs: {VALUE: [3, 'lost', [10, '']]}, fields: {VARIABLE: ['lost', 'v-lost']}
    });
    argument('lost', 'outside', 'n');
    add('setError', 'outside', {
      opcode: 'data_setvariableto', inputs: {VALUE: [3, 'error', [10, '']]}, fields: {VARIABLE: ['error', 'v-error']}
    });
    add('error', 'setError', {opcode: `${ID}_lastError`});
    const asset = 'cd21514d0531fdffb22204e0ec5ed84a';
    const base = {
      variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
      costumes: [{name: 'c', assetId: asset, md5ext: `${asset}.svg`, dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
    };
    return {
      targets: [
        {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
        {
          ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
          draggable: false, rotationStyle: 'all around',
          variables: {'v-result': ['result', 'unset'], 'v-lost': ['lost', 'unset'], 'v-error': ['error', 'unset']}
        }
      ],
      monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
    };
  }

  async function run(source: unknown) {
    const vm = new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
    vm.setCompilerOptions({enabled: compiler});
    if (!port) (vm.runtime as {getThreadExecutionPort?: unknown}).getThreadExecutionPort = undefined;
    const extension = new NamedFunctionsExtension({runtime: vm.runtime});
    vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
    try {
      await vm.loadProject(source);
      const saved = JSON.parse(vm.toJSON()) as unknown;
      const sprite = vm.runtime.getSpriteTargetByName('S');
      const read = (name: string) => sprite.lookupVariableByNameAndType(name, '').value;
      vm.runtime.greenFlag();
      for (let step = 0; step < 50 && read('error') === 'unset'; step++) {
        vm.runtime._step();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return {saved, result: read('result'), lost: read('lost'), error: read('error')};
    } finally {
      extension.dispose();
      vm.quit();
    }
  }

  it('reports arguments in a function, also after saving and loading', async () => {
    const loud = await run(project('{"n":2,"a.b":"x","loud":true}'));
    expect(loud.result).toBe('x2');
    expect((await run(loud.saved)).result).toBe('x2');
    // `loud` is optional here, so leaving it out is not an error.
    expect(Number((await run(project('{"n":2}'))).result)).toBe(2);
  });

  it('is empty outside of a function, with an error', async () => {
    const {lost, error} = await run(project('{"n":2}'));
    expect(lost).toBe('');
    expect(error).toBe('This block can only be used inside a running function.');
  });
});
