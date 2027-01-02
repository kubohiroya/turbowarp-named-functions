import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {applyToList, SLICE_MS, type ArrayFunctionRequest} from '../src/array-functions.js';
import type {CallOutcome} from '../src/function-dispatcher.js';
import {NamedFunctionsExtension} from '../src/extension.js';

const ID = 'kubohiroyanamedfunctions';
type Json = Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const schema = (names: string[], required = names) => ({
  type: 'object', properties: Object.fromEntries(names.map((name) => [name, {}])), required
});
const done = (value: unknown): CallOutcome => ({state: 'fulfilled', value});

function apply(
  operation: ArrayFunctionRequest['operation'],
  list: unknown,
  names: string[],
  body: (args: Json) => CallOutcome,
  more: Partial<ArrayFunctionRequest> = {}
) {
  const call = vi.fn(body);
  const outcome = () => applyToList({
    operation, list: typeof list === 'string' ? list : JSON.stringify(list),
    definition: {name: 'f', parameters: schema(names)}, call, nextFrame: () => Promise.resolve(), ...more
  });
  return {call, outcome};
}

describe('applying a function to a list', () => {
  const mixed = [1, 'a', true, null, {k: [1]}, [2]];

  it('maps items of every type, with their numbers when the function takes them', () => {
    expect(apply('map', mixed, ['x'], ({x}) => done(x)).outcome()).toEqual(done(mixed));
    const {call, outcome} = apply('map', ['a', 'b'], ['x', 'i'], ({x, i}) => done(`${String(x)}${String(i)}`));
    expect(outcome()).toEqual(done(['a0', 'b1']));
    expect(call.mock.calls).toEqual([[{x: 'a', i: 0}], [{x: 'b', i: 1}]]);
  });

  it('keeps the items for which the function is true', () => {
    expect(apply('filter', mixed, ['x'], ({x}) => done(typeof x === 'object')).outcome()).toEqual(done([null, {k: [1]}, [2]]));
  });

  it('reports a filter result that is not true or false', () => {
    const {outcome, call} = apply('filter', [1, 2, 3], ['x'], ({x}) => done(x === 2 ? 'true' : true));
    expect(outcome()).toMatchObject({state: 'rejected', error: {message: 'Item 1 (from 0): filter needs true or false from f, not "true".'}});
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('reduces in order', () => {
    expect(apply('reduce', ['a', 'b'], ['sum', 'x'], ({sum, x}) => done(`(${String(sum)}${String(x)})`), {initial: ''}).outcome())
      .toEqual(done('((a)b)'));
  });

  it('handles an empty list without calling the function', () => {
    for (const [operation, expected] of [['map', []], ['filter', []], ['reduce', 7]] as const) {
      const {call, outcome} = apply(operation, [], ['a', 'b'], () => done(1), {initial: 7});
      expect(outcome()).toEqual(done(expected));
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('passes an argument with a special name', () => {
    const definition = {name: 'f', parameters: schema(['__proto__'])};
    Object.defineProperty(definition.parameters.properties, '__proto__', {value: {}, enumerable: true});
    const {call, outcome} = apply('map', [5], [], () => done(1), {definition});
    outcome();
    expect(Object.keys(call.mock.calls[0]![0])).toEqual(['__proto__']);
  });

  it('stops at the first item that fails', () => {
    const {call, outcome} = apply('map', [1, 2, 3], ['x'], ({x}) =>
      x === 2 ? {state: 'rejected', error: new Error('bad')} : done(x));
    expect(outcome()).toMatchObject({state: 'rejected', error: {message: 'Item 1 (from 0): bad'}});
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('quotes the error before an empty list, once', () => {
    const message = (list: string, previousError?: string) => {
      try {
        apply('map', list, ['x'], () => done(1), previousError === undefined ? {} : {previousError}).outcome();
      } catch (error) {
        return (error as Error).message;
      }
      return undefined;
    };
    const quoted = 'The list is empty text. The function error before this was: bad';
    expect(message('', 'bad')).toBe(quoted);
    expect(message('', quoted)).toBe(quoted);
    for (const [list, previous] of [['', ''], ['', undefined], ['x', 'bad']] as const) {
      expect(message(list, previous)).toBe('The list must be a JSON array, such as [1,2,3].');
    }
    expect(message('[1]', 'bad')).toBeUndefined();
  });

  it('waits for each call before the next one', async () => {
    let running = 0;
    const {outcome} = apply('map', [1, 2, 3, 4], ['x'], ({x}) => {
      if (x === 3) return done(x);
      expect(running++).toBe(0);
      return {state: 'pending', promise: Promise.resolve().then(() => (running--, x))};
    });
    const pending = outcome();
    expect(pending.state).toBe('pending');
    expect(await (pending as {promise: Promise<unknown>}).promise).toEqual([1, 2, 3, 4]);
  });

  it('names the item once when a call fails later, and does not go on', async () => {
    const {call, outcome} = apply('map', [1, 2, 3], ['x'], ({x}) => ({
      state: 'pending', promise: x === 2 ? Promise.reject(new Error('late')) : Promise.resolve(x)
    }));
    await expect((outcome() as {promise: Promise<unknown>}).promise).rejects.toThrow(/^Item 1 \(from 0\): late$/);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('does not go on when the calling script is gone', async () => {
    const {call, outcome} = apply('map', [1, 2], ['x'], ({x}) => ({state: 'pending', promise: Promise.resolve(x)}), {
      isCallerRunning: () => false
    });
    await expect((outcome() as {promise: Promise<unknown>}).promise).rejects.toThrow('stopped');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('does not limit the number of items', () => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const long = Array.from({length: 100_000}, (_, index) => index);
    expect(apply('map', long, ['x'], ({x}) => done(x)).outcome()).toEqual(done(long));
    expect(apply('reduce', long, ['n', 'x'], ({n}) => done(Number(n) + 1), {initial: 0}).outcome()).toEqual(done(100_000));
  });

  it('flattens and sorts long lists, and stops a search early', () => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const long = Array.from({length: 200_000}, (_, index) => index);
    expect(apply('flatMap', [1], ['x'], () => done(long)).outcome()).toEqual(done(long));
    const shuffled = Array.from({length: 2000}, (_, index) => (index * 7) % 2000);
    expect(apply('toSorted', shuffled, ['a', 'b'], ({a, b}) => done(Number(a) - Number(b))).outcome()).toEqual(done(long.slice(0, 2000)));
    const {call, outcome} = apply('find', long, ['x'], ({x}) => done(x === 1500));
    expect(outcome()).toEqual(done(1500));
    expect(call).toHaveBeenCalledTimes(1501);
  });

  it('lets the project run a frame whenever the time is used up, and keeps the order', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const log: unknown[] = [];
    const {outcome} = apply('map', [0, 1, 2, 3, 4], ['x'], ({x}) => {
      log.push(x);
      now += SLICE_MS / 2 + 1;
      return done(x);
    }, {nextFrame: async () => void log.push('frame')});
    const pending = outcome();
    expect(log).toEqual([0, 1, 'frame']);
    expect(await (pending as {promise: Promise<unknown>}).promise).toEqual([0, 1, 2, 3, 4]);
    expect(log).toEqual([0, 1, 'frame', 2, 3, 'frame', 4]);
  });

  it('does not go on after a frame when the calling script is gone', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const {call, outcome} = apply('filter', [1, 2], ['x'], () => (now += SLICE_MS + 1, done(true)), {isCallerRunning: () => false});
    await expect((outcome() as {promise: Promise<unknown>}).promise).rejects.toThrow('stopped');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('refuses what is not a list, and a function that does not fit', () => {
    const make = (list: unknown, names = ['x'], operation: 'map' | 'reduce' = 'map') => apply(operation, list, names, () => done(1)).outcome;
    for (const text of ['', 'abc', '5', '{"0":1}', 'null']) expect(make(text)).toThrow('The list must be a JSON array');
    expect(make([1], [])).toThrow('f has no arguments.');
    expect(make([1], ['x'], 'reduce')).toThrow('f has 1 argument.');
    expect(make([1], ['a', 'b', 'c'])).toThrow('f also needs c.');
    const optional = {definition: {name: 'f', parameters: schema(['a', 'b', 'c'], ['a'])}};
    expect(apply('map', [1], [], () => done(1), optional).outcome()).toEqual(done([1]));
  });
});

// See vm-integration.test.ts for SCRATCH_VM_PATH.
const vmPath = process.env.SCRATCH_VM_PATH;

describe.skipIf(!vmPath).each([
  {compiler: true, port: true, mode: 'instant'},
  {compiler: false, port: true, mode: 'instant'},
  {compiler: true, port: true, mode: 'frames'},
  {compiler: false, port: true, mode: 'frames'},
  {compiler: true, port: false, mode: 'instant'},
  {compiler: false, port: false, mode: 'instant'}
])('on a real VM (compiler: $compiler, Plus port: $port, run: $mode)', ({compiler, port, mode}) => {
  type Expression = string | {op: string; inputs?: Record<string, Expression>; fields?: Record<string, string>};
  const own = (opcode: string, inputs: Record<string, Expression>, fields: Record<string, string> = {}): Expression =>
    ({op: `${ID}_${opcode}`, inputs, fields});
  const argument = (PATH: string) => own('functionArgument', {PATH});
  const op = (opcode: string, inputs: Record<string, Expression>): Expression => ({op: `operator_${opcode}`, inputs});
  const list = (kind: 'map' | 'filter' | 'reduce', LIST: Expression, FUNCTION: string, INITIAL?: string) =>
    own(`${kind}List`, {LIST, FUNCTION, ...(INITIAL === undefined ? {} : {INITIAL})});

  const functions: Array<[string, string[], Expression]> = [
    ['double', ['x'], op('multiply', {NUM1: argument('x'), NUM2: '2'})],
    ['big', ['x'], op('gt', {OPERAND1: argument('x'), OPERAND2: '3'})],
    ['add', ['a', 'b'], op('add', {NUM1: argument('a'), NUM2: argument('b')})],
    // Uses these blocks inside a function that `map` calls.
    ['total', ['row'], list('reduce', argument('row'), 'add', '0')],
    ['descending', ['a', 'b'], op('subtract', {NUM1: argument('b'), NUM2: argument('a')})],
    // Takes a function and calls it.
    ['twice', ['f', 'x'], own('callFunction', {NAME: argument('f'), ARGS: op('join', {
      STRING1: '[', STRING2: op('join', {STRING1: own('callFunction', {NAME: argument('f'), ARGS: op('join', {
        STRING1: '[', STRING2: op('join', {STRING1: argument('x'), STRING2: ']'})
      })}), STRING2: ']'})
    })})],
    ['label', ['x'], op('join', {STRING1: '#', STRING2: argument('x')})]
  ];

  async function evaluate(expression: Expression): Promise<{result: unknown; error: unknown}> {
    const blocks: Record<string, Json> = {};
    let count = 0;
    const add = (value: Exclude<Expression, string>, parent: string | null, extra: Json = {}): string => {
      const id = `b${count++}`;
      const inputs: Json = {};
      blocks[id] = {
        opcode: value.op, next: null, parent, inputs, shadow: false, topLevel: parent === null, x: 0, y: 0,
        fields: Object.fromEntries(Object.entries(value.fields ?? {}).map(([name, text]) => [name, [text, null]])), ...extra
      };
      for (const [name, input] of Object.entries(value.inputs ?? {})) {
        const menu = `${ID}_menu_functionValues`;
        if (name === 'FUNCTION' && value.op.includes('_array')) {
          const shadow = `b${count++}`;
          blocks[shadow] = {
            opcode: menu, next: null, parent: id, inputs: {}, shadow: true, topLevel: false,
            fields: {functionValues: [typeof input === 'string' ? input : '', null]}
          };
          inputs[name] = typeof input === 'string' ? [1, shadow] : [3, add(input, id), shadow];
        } else if (name === 'FUNCTION') (blocks[id]!.fields as Json).FUNCTION = [input, null];
        else inputs[name] = typeof input === 'string' ? [1, [10, input]] : [3, add(input, id), [10, '']];
      }
      return id;
    };
    const script = (statements: Array<Exclude<Expression, string>>, variables: Array<string | undefined> = []) => {
      let previous: string | null = null;
      statements.forEach((statement, index) => {
        const name = variables[index];
        const id: string = add(statement, previous, name ? {fields: {VARIABLE: [name, `v-${name}`]}} : {});
        if (previous) blocks[previous]!.next = id;
        previous = id;
      });
    };
    for (const [name, names, body] of functions) {
      script([
        own('defineFunction', {NAME: name, DESCRIPTION: name, SCHEMA: JSON.stringify(schema(names)), RETURNS: ''},
          {SCOPE: 'sprite', EXPORT: 'none', RUN: mode}) as Exclude<Expression, string>,
        own('returnValue', {VALUE: body}) as Exclude<Expression, string>
      ]);
    }
    script([
      {op: 'event_whenflagclicked'},
      {op: 'data_setvariableto', inputs: {VALUE: expression}},
      {op: 'data_setvariableto', inputs: {VALUE: own('lastError', {})}}
    ], [undefined, 'result', 'error']);
    const asset = 'cd21514d0531fdffb22204e0ec5ed84a';
    const base = {
      variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
      costumes: [{name: 'c', assetId: asset, md5ext: `${asset}.svg`, dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
    };
    const vm = new (createRequire(import.meta.url)(vmPath as string) as new () => any)(); // eslint-disable-line @typescript-eslint/no-explicit-any
    vm.setCompilerOptions({enabled: compiler});
    if (!port) vm.runtime.getThreadExecutionPort = undefined;
    const extension = new NamedFunctionsExtension({runtime: vm.runtime, ...compilerOf(vm)});
    vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
    try {
      await vm.loadProject({
        targets: [
          {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
          {
            ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
            draggable: false, rotationStyle: 'all around',
            variables: {'v-result': ['result', 'unset'], 'v-error': ['error', 'unset']}
          }
        ],
        monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
      });
      const read = (name: string) => vm.runtime.getSpriteTargetByName('S').lookupVariableByNameAndType(name, '').value;
      vm.runtime.greenFlag();
      for (let step = 0; step < 200 && read('error') === 'unset'; step++) {
        vm.runtime._step();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return {result: read('result'), error: read('error')};
    } finally {
      extension.dispose();
      vm.quit();
    }
  }

  it('chains the blocks', async () => {
    expect(await evaluate(list('map', list('filter', '[1,2,3,4,5]', 'big'), 'double'))).toEqual({result: '[8,10]', error: ''});
    expect(await evaluate(list('reduce', list('map', '[1,2,3]', 'double'), 'add', '100'))).toEqual({result: 112, error: ''});
  });

  it('gives the same result when it needs several frames', async () => {
    // Every reading of the clock is later than a slice, so each block waits for a frame after every item.
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += SLICE_MS + 1));
    try {
      expect(await evaluate(list('map', list('filter', '[1,2,3,4,5]', 'big'), 'double'))).toEqual({result: '[8,10]', error: ''});
      expect(await evaluate(list('map', '[[1,2],[],[3,4,5]]', 'total'))).toEqual({result: '[3,0,12]', error: ''});
    } finally {
      clock.mockRestore();
    }
  });

  const value = (FUNCTION: string) => own('functionReference', {FUNCTION});
  const method = (opcode: string, METHOD: string, LIST: Expression, FUNCTION: Expression) =>
    own(opcode, {LIST, FUNCTION}, {METHOD});

  it('sorts, finds, and groups with a function from the menu or as a value', async () => {
    for (const given of ['descending', value('descending')]) {
      expect(await evaluate(method('arrayWithFunction', 'toSorted', '[3,10,1,9]', given))).toEqual({result: '[10,9,3,1]', error: ''});
    }
    expect(await evaluate(method('arrayWithFunction', 'find', '[1,5,7]', value('big')))).toEqual({result: 5, error: ''});
    expect(await evaluate(method('arrayWithFunction', 'groupBy', '[1,5,7]', 'big'))).toEqual({result: '{"false":[1],"true":[5,7]}', error: ''});
  });

  it('has every method of a JavaScript array', async () => {
    const plain = (METHOD: string, LIST: Expression) => own('arrayPlain', {LIST}, {METHOD});
    const withValue = (METHOD: string, LIST: Expression, VALUE: Expression) => own('arrayWithValue', {LIST, VALUE}, {METHOD});
    const cases: Array<[Expression, unknown]> = [
      [method('arrayWithFunction', 'reduce', '[1,2,3]', 'add'), 6],
      [method('arrayWithFunction', 'map', plain('keys', own('arrayFromValue', {VALUE: '{"length":3}'})), 'double'), '[0,2,4]'],
      [withValue('push', plain('shift', plain('pop', '[1,2,3]')), '[9]'), '[2,[9]]'],
      [withValue('unshift', '[1]', 'x'), '["x",1]'],
      [plain('toString', '[1,2]'), '1,2'],
      [own('arrayFill', {LIST: '[1,2,3]', VALUE: '0', START: '1', END: ''}), '[1,0,0]'],
      [own('arrayCopyWithin', {LIST: '[1,2,3,4,5]', TARGET: '0', START: '3', END: ''}), '[4,5,3,4,5]'],
      [own('arraySearchFrom', {LIST: '[1,2,1]', VALUE: '1', START: '1'}, {METHOD: 'indexOf'}), 2],
      [op('not', {OPERAND: own('arrayIsArray', {VALUE: '[1]'})}), false]
    ];
    for (const [expression, result] of cases) expect(await evaluate(expression)).toEqual({result, error: ''});
    expect(await evaluate(method('arrayWithFunction', 'reduce', '[]', 'add')))
      .toEqual({result: '', error: 'reduce of an empty array needs an initial value.'});
  });

  it('reports a test as true or false that a condition can use', async () => {
    const not = (OPERAND: Expression) => op('not', {OPERAND});
    expect(await evaluate(not(method('arrayTest', 'some', '[1,5]', 'big')))).toEqual({result: false, error: ''});
    expect(await evaluate(not(method('arrayTest', 'every', '[1,5]', 'big')))).toEqual({result: true, error: ''});
  });

  it('passes a function to a function that calls it', async () => {
    const ARGS = op('join', {STRING1: '[', STRING2: op('join', {STRING1: value('double'), STRING2: ',5]'})});
    expect(await evaluate(own('callFunction', {NAME: 'twice', ARGS}))).toEqual({result: 20, error: ''});
  });

  it('can be used inside a function that map calls', async () => {
    expect(await evaluate(list('map', '[[1,2],[],[3,4,5]]', 'total'))).toEqual({result: '[3,0,12]', error: ''});
  });

  it('reports why it failed', async () => {
    expect(await evaluate(list('filter', '[4]', 'label'))).toEqual({
      result: '', error: 'Item 0 (from 0): filter needs true or false from label, not "#4".'
    });
    const nested = list('map', list('filter', '[4]', 'label'), 'double');
    const error = 'The list is empty text. The function error before this was: ' +
      'Item 0 (from 0): filter needs true or false from label, not "#4".';
    expect(await evaluate(nested)).toEqual({result: '', error});
    expect(await evaluate(list('reduce', nested, 'add', '0'))).toEqual({result: '', error});
    expect(await evaluate(list('map', 'x', 'double'))).toEqual({result: '', error: 'The list must be a JSON array, such as [1,2,3].'});
    expect(await evaluate(list('map', '[1]', 'nothing'))).toEqual({result: '', error: 'Unknown function: nothing'});
  });
});
