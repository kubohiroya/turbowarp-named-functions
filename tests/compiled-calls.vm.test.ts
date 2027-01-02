// Calls compiled into the calling script give the same results as calls that run a script of their own.
// See vm-integration.test.ts for SCRATCH_VM_PATH. Needs the VM of TurboWarp Plus.
import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {RuntimeLike, RuntimeThread} from '../src/runtime-types.js';
import {WATCHED_BLOCKS_PORT, type WatchedBlocksPort} from '../src/watched-blocks-port.js';

const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';

interface Target {
  id: string;
  isOriginal: boolean;
  makeClone(): Target;
  blocks: {changeBlock(change: object): void; _blocks: Record<string, {inputs: Record<string, {block: string}>}>};
  lookupVariableByNameAndType(name: string, type: string): {value: unknown};
}
interface VM {
  runtime: RuntimeLike & {
    greenFlag(): void;
    startHats(opcode: string): unknown;
    stopAll(): void;
    _step(): void;
    addTarget(target: Target): void;
    getSpriteTargetByName(name: string): Target;
  };
  extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
  loadProject(project: unknown): Promise<void>;
  quit(): void;
}
const createVM = () => new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
const available = (() => {
  if (!vmPath) return false;
  const vm = createVM();
  const found = compilerOf(vm).compiler !== undefined;
  vm.quit();
  return found;
})();
const offersPort = (() => {
  if (!vmPath) return false;
  const vm = createVM();
  const found = typeof vm.runtime.getThreadExecutionPort === 'function';
  vm.quit();
  return found;
})();

interface Node {
  opcode: string;
  inputs?: Record<string, Node | string>;
  branches?: Record<string, Node[]>;
  fields?: Record<string, unknown>;
  mutation?: Record<string, unknown>;
}
type Part = Node | string;
interface Fn {
  /** Argument names and rules. */
  args?: Record<string, unknown>;
  returns?: string;
  scope?: 'sprite' | 'global';
  run?: 'instant' | 'frames';
  /** Instead of `args`, the name of a schema. */
  schema?: string;
  body: Node[];
}

const arg = (name: string): Node => ({opcode: `${ID}_functionArgument`, inputs: {PATH: name}});
const give = (value: Part): Node => ({opcode: `${ID}_returnValue`, inputs: {VALUE: value}});
const op = (name: string, a: Part, b: Part, [x, y] = ['NUM1', 'NUM2']): Node => ({opcode: `operator_${name}`, inputs: {[x!]: a, [y!]: b}});
const add = (a: Part, b: Part) => op('add', a, b);
const minus = (a: Part, b: Part) => op('subtract', a, b);
const divide = (a: Part, b: Part) => op('divide', a, b);
const less = (a: Part, b: Part) => op('lt', a, b, ['OPERAND1', 'OPERAND2']);
const join = (a: Part, b: Part) => op('join', a, b, ['STRING1', 'STRING2']);
const read = (name: string): Node => ({opcode: 'data_variable', fields: {VARIABLE: [name, `v-${name}`]}});
const set = (name: string, value: Part): Node => ({opcode: 'data_setvariableto', inputs: {VALUE: value}, fields: {VARIABLE: [name, `v-${name}`]}});
const when = (condition: Node, then: Node[]): Node => ({opcode: 'control_if', branches: {CONDITION: [condition], SUBSTACK: then}});
const repeat = (times: Part, body: Node[]): Node => ({opcode: 'control_repeat', inputs: {TIMES: times}, branches: {SUBSTACK: body}});
const call = (name: string, ...args: Array<[string, string, Part]>): Node => ({
  opcode: `${ID}_callFunctionWithInputs`,
  inputs: Object.fromEntries(args.map(([, , value], at) => [`ARG${at + 1}`, value])),
  mutation: {tagName: 'mutation', children: [], blockInfo: {
    isDynamic: true, blockType: 'reporter', text: name, arguments: {},
    namedFunction: {name, parameters: args.map(([key, type], at) => ({input: `ARG${at + 1}`, name: key, type}))}
  }}
});
const call1 = (name: string, value: Part) => call(name, ['n', 'number', value]);
const map = (name: string, list: Part): Node => ({opcode: `${ID}_mapList`, inputs: {LIST: list}, fields: {FUNCTION: [name, null]}});
const plain = (name: string): Node => ({opcode: `${ID}_menu_functionValues`, fields: {functionValues: [name, null]}});
const reference = (name: string): Node => ({opcode: `${ID}_functionReference`, fields: {FUNCTION: [name, null]}});
const anonymous = (parameters: string, body: Node[]): Node => ({opcode: `${ID}_anonymousFunction`, inputs: {PARAMETERS: parameters}, branches: {SUBSTACK: body}});
const each = (opcode: string, method: string, list: Part, fn: Node, more: Record<string, Part> = {}): Node =>
  ({opcode: `${ID}_${opcode}`, inputs: {LIST: list, FUNCTION: fn, ...more}, ...(method ? {fields: {METHOD: [method, null]}} : {})});
const NUMBER = {n: {type: 'number'}};

function scripts(functions: Record<string, Fn>, main: Node[]) {
  const blocks: Record<string, Record<string, unknown>> = {};
  let count = 0;
  const place = (item: Node, parent: string | null, extra: object = {}): string => {
    const id = `b${count++}`;
    const inputs: Record<string, unknown> = {};
    blocks[id] = {opcode: item.opcode, next: null, parent, inputs, fields: item.fields ?? {}, shadow: false, topLevel: false,
      ...(item.mutation ? {mutation: item.mutation} : {}), ...extra};
    for (const [name, value] of Object.entries(item.inputs ?? {})) {
      inputs[name] = typeof value === 'string' ? [1, [10, value]] : [3, place(value, id), [10, '']];
    }
    for (const [name, stack] of Object.entries(item.branches ?? {})) inputs[name] = [2, line(stack, id)];
    return id;
  };
  const line = (stack: Node[], parent: string): string | null => {
    const ids = stack.map((item) => place(item, parent));
    ids.forEach((id, at) => {
      blocks[id]!.next = ids[at + 1] ?? null;
      if (at > 0) blocks[id]!.parent = ids[at - 1];
    });
    return ids[0] ?? null;
  };
  const hat = (item: Node, body: Node[]) => {
    const id = place(item, null, {topLevel: true, x: 0, y: 0});
    blocks[id]!.next = line(body, id);
  };
  for (const [name, {args = NUMBER, returns = '', scope = 'sprite', run = 'instant', schema, body}] of Object.entries(functions)) {
    hat({
      opcode: `${ID}_defineFunction`,
      inputs: {
        NAME: name, DESCRIPTION: name, RETURNS: returns,
        SCHEMA: schema ?? JSON.stringify({type: 'object', properties: args, required: Object.keys(args), additionalProperties: false})
      },
      fields: {EXPORT: ['none', null], RUN: [run, null], SCOPE: [scope, null]}
    }, body);
  }
  if (main.length > 0) {
    hat({opcode: 'event_whenflagclicked'}, [...main, set('error', {opcode: `${ID}_lastError`}), set('done', 'finished')]);
  }
  return blocks;
}

const costume = {name: 'c', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0};
const names = ['r', 's', 'own', 'error', 'done'];
function project(functions: Record<string, Fn>, main: Node[], stageFunctions: Record<string, Fn> = {}) {
  const base = {variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, costumes: [costume], sounds: [], volume: 100};
  return {
    targets: [
      {...base, isStage: true, name: 'Stage', blocks: scripts(stageFunctions, []), layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
      {...base, isStage: false, name: 'S', blocks: scripts(functions, main), layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
        draggable: false, rotationStyle: 'all around', variables: Object.fromEntries(names.map((name) => [`v-${name}`, [name, '0']]))}
    ],
    monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
  };
}

const opened: Array<() => void> = [];
afterEach(() => {
  for (const close of opened.splice(0)) close();
  vi.unstubAllGlobals();
});

async function open(compiled: boolean, ...content: Parameters<typeof project>) {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
    Cast: createRequire(vmPath as string)('./util/cast') as unknown,
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
  const vm = createVM();
  const problems: unknown[] = [];
  vm.runtime.on('COMPILE_ERROR', (_target, error) => problems.push(error));
  const extension = new NamedFunctionsExtension({runtime: vm.runtime, ...(compiled ? compilerOf(vm) : {})});
  vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
  await vm.loadProject(project(...content));
  opened.push(() => {
    extension.dispose();
    vm.quit();
  });
  const sprite = vm.runtime.getSpriteTargetByName('S');
  const value = (name: string, target = sprite) => target.lookupVariableByNameAndType(name, '').value;
  const started = vi.fn();
  const push = vm.runtime._pushThread!.bind(vm.runtime);
  vm.runtime._pushThread = (...args) => {
    started();
    return push(...args);
  };
  const step = async () => {
    vm.runtime._step();
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  /** The green flag deletes the clones, so a test that needs them starts the scripts without it. */
  const run = async (start = () => vm.runtime.greenFlag()) => {
    sprite.lookupVariableByNameAndType('done', '').value = '0';
    start();
    let frames = 0;
    // The reference implementation yields when entering and unwinding each of 3000 recursive calls.
    for (; value('done') !== 'finished' && frames < 10000; frames++) await step();
    return {r: value('r'), s: value('s'), own: value('own'), error: value('error'), done: value('done'), frames, problems};
  };
  return {vm, sprite, value, run, step, started, extension};
}

const same = ({r, s, own, error, done, problems}: Awaited<ReturnType<Awaited<ReturnType<typeof open>>['run']>>) => ({r, s, own, error, done, problems});

const identity: Fn = {body: [give(arg('n'))]};
const fib: Fn = {body: [when(less(arg('n'), '2'), [give(arg('n'))]), give(add(call1('fib', minus(arg('n'), '1')), call1('fib', minus(arg('n'), '2'))))]};
const sum: Fn = {body: [when(less(arg('n'), '1'), [give('0')]), give(add(arg('n'), call1('sum', minus(arg('n'), '1'))))]};

describe.runIf(available)('compiled calls on a real VM', () => {
  const cases: Record<string, [Record<string, Fn>, Node[], boolean?, Record<string, Fn>?]> = {
    'a value': [{f: identity}, [set('r', call1('f', '3'))]],
    'a number as text': [{f: identity}, [set('r', call1('f', ' 007 '))]],
    'an argument that does not fit': [{f: identity}, [set('r', '9'), set('r', call1('f', 'five'))]],
    'an error is over after the next call': [{f: identity}, [set('s', call1('f', 'five')), set('r', call1('f', '5'))]],
    'limits of an argument': [{f: {args: {n: {type: 'integer', minimum: 1, maximum: 3}}, body: [give(arg('n'))]}},
      [set('r', call('f', ['n', 'integer', '3'])), set('s', call('f', ['n', 'integer', '4.5']))]],
    'arguments of every type': [
      {f: {args: {a: {type: 'string'}, b: {type: 'boolean'}, c: {type: 'integer'}, d: {type: 'string', enum: ['x', 'y']}},
        body: [give(join(arg('a'), join(arg('b'), join(arg('c'), arg('d')))))]}},
      [set('r', call('f', ['a', 'string', '1.0'], ['b', 'boolean', less('1', '2')], ['c', 'integer', '7'], ['d', 'string', 'x'])),
        set('s', call('f', ['a', 'string', ''], ['b', 'boolean', ''], ['c', 'integer', '7'], ['d', 'string', 'z']))]],
    'no arguments': [{f: {args: {}, body: [give('ok')]}}, [set('r', call('f'))]],
    'an empty function': [{f: {body: []}}, [set('r', call1('f', '1'))]],
    'a function without return': [{f: {body: [set('own', add(read('own'), arg('n')))]}}, [set('r', call1('f', '2')), set('s', call1('f', '3'))]],
    'return leaves loops': [{f: {body: [repeat('10', [set('own', add(read('own'), '1')), when(less('3', read('own')), [give(read('own'))])]), give('late')]}}, [set('r', call1('f', '1'))]],
    'the schema of the result': [{f: {returns: '{"type":"number","maximum":5}', body: [give(arg('n'))]}}, [set('r', call1('f', '5')), set('s', call1('f', '6'))]],
    'a missing result': [{f: {returns: '{"type":"number"}', body: [set('own', '1')]}}, [set('r', call1('f', '5'))]],
    'a failed call inside a function': [{g: identity, f: {body: [set('own', call1('g', 'no')), give(join('after', read('own')))]}}, [set('r', call1('f', '5'))]],
    // The optimizer must not think that the variable holds a number after a call that did not happen.
    'a variable after a call that failed': [{f: {body: [set('own', '1')]}}, [set('own', 'text'), set('r', call1('f', 'no')), set('s', join(read('own'), '!'))]],
    'recursion': [{fib}, [set('r', call1('fib', '15'))]],
    'recursion through others': [
      {even: {body: [when(less(arg('n'), '1'), [give('yes')]), give(call1('odd', minus(arg('n'), '1')))]},
        odd: {body: [when(less(arg('n'), '1'), [give('no')]), give(call1('step', minus(arg('n'), '1')))]},
        step: {body: [give(call1('even', arg('n')))]}},
      [set('r', call1('even', '300')), set('s', call1('even', '301'))]],
    'recursion with an error at the bottom': [
      {f: {body: [when(less(arg('n'), '1'), [give(call1('f', 'bottom'))]), give(join(arg('n'), call1('f', minus(arg('n'), '1'))))]}}, [set('r', call1('f', '3'))]],
    'map': [{f: {body: [give(add(arg('n'), '1'))]}}, [set('r', map('f', '[1,2.5,-3]'))]],
    'map with the number of the item': [{f: {args: {x: {type: 'number'}, i: {type: 'integer'}}, body: [give(join(arg('i'), join(':', arg('x'))))]}}, [set('r', map('f', '[5,6]'))]],
    'map with an item that does not fit': [{f: identity}, [set('r', map('f', '[1,"2",3]'))]],
    'map of something else': [{f: identity}, [set('r', map('f', 'text')), set('s', map('f', '{}'))]],
    'map after a failed block': [{f: identity}, [set('r', map('f', map('f', '["x"]')))]],
    'map of nothing': [{f: identity}, [set('r', map('f', '[]'))]],
    'map of a function that calls itself': [{fib}, [set('r', map('fib', '[1,5,10]'))]],
    'map inside recursion': [
      {tree: {body: [when(less(arg('n'), '1'), [give('1')]), set('own', add(read('own'), '1')),
        give(join('', map('tree', join('[', join(minus(arg('n'), '1'), join(',', join(minus(arg('n'), '2'), ']')))))))]}},
      [set('r', call1('tree', '4'))]],
    'a function that waits': [{f: {body: [{opcode: 'control_wait', inputs: {DURATION: '0.01'}}, give(arg('n'))]}, g: {body: [give(call1('f', arg('n')))]}}, [set('r', call1('g', '4'))], false],
    'a function that runs frame by frame': [{f: {run: 'frames', body: [give(arg('n'))]}}, [set('r', call1('f', '4'))], false],
    'an unknown function': [{}, [set('r', call1('f', '4'))], false],
    'a block with old arguments': [{f: identity}, [set('r', call('f', ['old', 'number', '4']))], false],
    'an argument the function does not have': [{f: {body: [give(join(arg('m'), '!'))]}}, [set('r', call1('f', '4'))], false]
  };
  const twoArgs = {args: {a: {type: 'number'}, b: {type: 'number'}}};
  const more: typeof cases = {
    'a function of the stage': [{}, [set('r', call1('f', '4'))], true, {f: {scope: 'global', body: [give(add(arg('n'), '1'))]}}],
    'an error in a function of the stage': [{}, [set('r', call1('f', 'x')), set('s', call1('f', '1'))], true, {f: {scope: 'global', returns: '{"type":"string"}', body: [give(arg('n'))]}}],
    'recursion between sprites': [
      {odd: {scope: 'global', body: [when(less(arg('n'), '1'), [give('0')]), give(add('1', call1('even', minus(arg('n'), '1'))))]}},
      [set('r', call1('odd', '3000'))], true,
      {even: {scope: 'global', body: [when(less(arg('n'), '1'), [give('0')]), give(add('1', call1('odd', minus(arg('n'), '1'))))]}}],
    'a function of the stage that calls one only the stage has': [{help: {body: [give('sprite')]}}, [set('r', call1('f', '1')), set('s', call1('help', '1'))], true,
      {f: {scope: 'global', body: [give(call1('assist', arg('n')))]}, assist: {body: [give('stage')]}}],
    'a function another sprite keeps for itself': [{}, [set('r', call1('f', '1'))], false, {f: {body: [give('no')]}}],
    'filter': [{f: {returns: '{"type":"boolean"}', body: [give(less(arg('n'), '3'))]}}, [set('r', {opcode: `${ID}_filterList`, inputs: {LIST: '[1,5,2]'}, fields: {FUNCTION: ['f', null]}})]],
    'filter with a number for an answer': [{f: identity}, [set('r', {opcode: `${ID}_filterList`, inputs: {LIST: '[1,5,2]'}, fields: {FUNCTION: ['f', null]}})]],
    'reduce': [{f: {...twoArgs, body: [give(minus(arg('a'), arg('b')))]}}, [
      set('r', {opcode: `${ID}_reduceList`, inputs: {LIST: '[1,2,3]', INITIAL: '100'}, fields: {FUNCTION: ['f', null]}}),
      set('s', each('arrayWithFunction', 'reduce', '[1,2,3]', plain('f')))]],
    'reduce of nothing': [{f: {...twoArgs, body: [give(arg('a'))]}}, [set('r', each('arrayWithFunction', 'reduce', '[]', plain('f'))), set('s', each('arrayReduce', 'reduceRight', '[]', plain('f'), {INITIAL: 'start'}))], ],
    'reduce with a start that does not fit': [{f: {...twoArgs, body: [give(arg('a'))]}}, [set('r', each('arrayReduce', 'reduce', '[1]', plain('f'), {INITIAL: 'text'}))]],
    'reduce with a function of one argument': [{f: identity}, [set('r', each('arrayWithFunction', 'reduce', '[1,2]', plain('f')))], false],
    'sorting': [{}, [set('r', each('arrayWithFunction', 'toSorted', '[3,1,2,10]', anonymous('a, b', [give(minus(arg('a'), arg('b')))])))]],
    'groups': [{}, [set('r', each('arrayWithFunction', 'groupBy', '[1,2,3,4]', anonymous('n', [give(op('mod', arg('n'), '2'))])))]],
    'tests': [{f: {body: [give(less(arg('n'), '3'))]}}, [
      set('r', each('arrayTest', 'some', '[5,1]', plain('f'))), set('s', each('arrayTest', 'every', '[1,5]', reference('f')))]],
    'a test that fails': [{f: identity}, [set('r', each('arrayTest', 'some', '[5,1]', plain('f')))]],
    'forEach': [{f: {body: [set('own', add(read('own'), arg('n')))]}}, [each('arrayForEach', '', '[1,2,3]', plain('f'))]],
    'an anonymous function': [{}, [set('r', each('arrayWithFunction', 'map', '[1,2,3]', anonymous('x', [give(op('multiply', arg('x'), '2'))])))]],
    'an anonymous function with more and fewer arguments': [{}, [
      set('r', each('arrayWithFunction', 'map', '["a","b"]', anonymous('x, i, z', [give(join(arg('x'), join(arg('i'), arg('z'))))]))),
      set('s', each('arrayWithFunction', 'map', '[7]', anonymous('', [give('none')])))]],
    'an empty anonymous function': [{}, [set('r', each('arrayWithFunction', 'map', '[1,2]', anonymous('x', [])))]],
    'an anonymous function in another': [{}, [
      set('r', each('arrayWithFunction', 'map', '[[1,2],[3]]', anonymous('row', [give(each('arrayWithFunction', 'map', arg('row'), anonymous('x', [give(add(arg('x'), '1'))])))])))]],
    'an anonymous function in a function': [{f: {args: {list: {type: 'string'}}, body: [give(each('arrayWithFunction', 'map', arg('list'), anonymous('x', [give(add(arg('x'), '1'))])))]}},
      [set('r', call('f', ['list', 'string', '[1,2]']))]],
    'an anonymous function that reads the arguments around it': [{f: {body: [give(each('arrayWithFunction', 'map', '[1]', anonymous('x', [give(join(arg('n'), arg('x')))])))]}}, [set('r', call1('f', '5'))], false],
    'an anonymous function that reads the arguments around it, for items': [
      {f: {body: [give(each('arrayWithFunction', 'map', '[1,2,3]', anonymous('x', [give(add(arg('x'), arg('n')))])))]}},
      [set('r', call1('f', '5')), set('s', map('f', '[10,20]'))], false],
    'an anonymous function with an argument twice': [{}, [set('r', each('arrayWithFunction', 'map', '[1]', anonymous('x, x', [give('1')])))], false],
    'parts of an object': [{}, [
      set('r', each('arrayWithFunction', 'map', '[{"hp":10,"at":{"x":1}},{"hp":20}]', anonymous('enemy', [give(join(arg('enemy.hp'), join('/', arg('enemy.at.x'))))]))),
      set('s', each('arrayWithFunction', 'map', '[{"a":1},[2],null,"text",true]', anonymous('v', [give(arg('v'))])))]],
    'objects and lists as arguments': [
      {f: {args: {o: {type: 'object', properties: {hp: {type: 'number'}}, required: ['hp']}}, body: [give(arg('o.hp'))]}},
      [set('r', map('f', '[{"hp":3}]')), set('s', map('f', '[{"hp":"3"}]'))]],
    'an argument that may be left out': [
      {f: {schema: '{"type":"object","properties":{"x":{"type":"number"},"i":{"type":"integer","minimum":1}},"required":["x"]}', body: [give(join(arg('x'), arg('i')))]}},
      [set('r', map('f', '[5]'))]],
    'a function in a variable': [{f: identity}, [set('own', reference('f')), set('r', each('arrayWithFunction', 'map', '[1]', read('own')))], false]
  };
  Object.assign(cases, more);
  for (const [text, value] of Object.entries({
    'text': 'abc', 'a number': '1e3', 'an object': '{"a": [1, 2]}', 'nothing': '', 'null': 'null', 'true': 'true', 'spaces': '  x '
  })) cases[`returns ${text}`] = [{f: {body: [give(value)]}}, [set('r', call1('f', '1')), set('s', map('f', '[1]'))]];
  cases['returns numbers that JSON lacks'] = [
    {inf: {body: [give(divide(arg('n'), '0'))]}, zero: {body: [give(op('multiply', arg('n'), '0'))]}},
    [set('r', join(call1('inf', '1'), join(',', call1('inf', '0')))), set('s', divide('1', call1('zero', '-1')))]
  ];

  it.each(Object.entries(cases))('gives the same: %s', async (_name, [functions, main, compiled = true, stage = {}]) => {
    const plain = await (await open(false, functions, main, stage)).run();
    const fast = await open(true, functions, main, stage);
    const result = await fast.run();
    // Without the compiler hook the VM tries to use the first body command as a reporter, then
    // falls back to the interpreter. Only the unextended compiler may report this specific error.
    for (const problem of plain.problems) {
      expect(problem).toMatchObject({message: 'IR: Unknown input: ' + ID + '_returnValue'});
    }
    expect(same(result)).toEqual({...same(plain), problems: []});
    expect(result.done).toBe('finished');
    // Only the script of the green flag, and none for the calls.
    if (compiled) expect(fast.started).toHaveBeenCalledTimes(1);
    else if (functions.f) expect(result.problems).toEqual([]);
  });

  it('stores an anonymous function without compiling its body as a reporter input', async () => {
    const {run} = await open(true, {}, [set('r', anonymous('x', [set('s', 'called'), give(arg('x'))]))]);
    const {r, s, problems} = await run();
    expect(problems).toEqual([]);
    expect(s).not.toBe('called');
    expect(JSON.parse(String(r))).toMatchObject({$function: expect.stringMatching(/^#/), sprite: 'S'});
  });

  it('nests deeper than the JavaScript stack', async () => {
    const {run} = await open(true, {sum}, [set('r', call1('sum', '20000')), set('s', call1('sum', '150000'))]);
    expect(await run()).toMatchObject({r: 200010000, s: 11250075000, error: ''});
  });

  it('keeps drawing and stops while a function calls itself without end', async () => {
    const {vm, step, value} = await open(true, {f: {body: [give(call1('f', add(arg('n'), '1')))]}}, [set('r', call1('f', '1'))]);
    vm.runtime.greenFlag();
    let longest = 0;
    for (let frame = 0; frame < 150; frame++) {
      const start = performance.now();
      await step();
      if (frame > 0) longest = Math.max(longest, performance.now() - start);
    }
    expect(longest).toBeLessThan(200);
    expect(value('done')).toBe('0');
    vm.runtime.stopAll();
    await step();
    expect(vm.runtime.threads).toHaveLength(0);
  });

  it('lets a long loop in a function give way', async () => {
    const {vm, step} = await open(true, {f: {body: [{opcode: 'control_forever', branches: {SUBSTACK: [set('own', '1')]}}]}}, [set('r', call1('f', '1'))]);
    vm.runtime.greenFlag();
    await step();
    await step();
    expect(vm.runtime.threads).toHaveLength(1);
    vm.runtime.stopAll();
    await step();
    expect(vm.runtime.threads).toHaveLength(0);
  });

  it.each(['sprite', 'global'] as const)('runs a function of a %s as the same sprite for a clone', async (scope) => {
    const results = [];
    for (const compiled of [false, true]) {
      const inner: Fn = {body: [set('own', add(read('own'), arg('n')))]};
      const {vm, sprite, run, value} = await open(compiled, {inner, f: {scope, body: [give(call1('inner', arg('n')))]}}, [set('r', call1('f', '2'))]);
      const clone = sprite.makeClone();
      vm.runtime.addTarget(clone);
      await run(() => vm.runtime.startHats('event_whenflagclicked'));
      results.push([value('own'), value('own', clone)].map(Number));
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[1]).toEqual(scope === 'global' ? [4, 0] : [2, 2]);
  });

  it('follows a change of the function', async () => {
    const {sprite, run} = await open(true, {f: {body: [give('before')]}}, [set('r', call1('f', '1'))]);
    expect((await run()).r).toBe('before');
    const [, block] = Object.entries(sprite.blocks._blocks).find(([, {inputs}]) => inputs.VALUE && (sprite.blocks._blocks[inputs.VALUE.block] as unknown as {fields: {TEXT?: {value: string}}}).fields.TEXT?.value === 'before')!;
    sprite.blocks.changeBlock({element: 'field', id: block.inputs.VALUE!.block, name: 'TEXT', value: 'after'});
    expect((await run()).r).toBe('after');
  });

  it('follows a change of a function in another sprite', async () => {
    const {vm, sprite, run} = await open(true, {g: {scope: 'global', body: [give(call1('f', arg('n')))]}}, [set('r', call1('g', '1'))], {f: {scope: 'global', body: [give('before')]}});
    expect((await run()).r).toBe('before');
    const {blocks} = vm.runtime.targets[0] as unknown as Target;
    const text = Object.keys(blocks._blocks).find((id) => (blocks._blocks[id] as unknown as {fields: {TEXT?: {value: string}}}).fields.TEXT?.value === 'before')!;
    // At once, without waiting for the report of the change.
    blocks.changeBlock({element: 'field', id: text, name: 'TEXT', value: 'after'});
    expect((await run()).r).toBe('after');
    // And when it can no longer be called this way.
    blocks.changeBlock({element: 'field', id: text, name: 'TEXT', value: 'again'});
    expect((await run()).r).toBe('again');
    expect(sprite.blocks).not.toBe(blocks);
  });

  it('follows a function for all sprites that another sprite adds under the same name', async () => {
    const results = [];
    for (const compiled of [false, true]) {
      const {vm, sprite, run, step} = await open(compiled, {f: identity}, [set('r', call1('f', '1'))], {g: {scope: 'global', body: []}});
      await run();
      const stage = vm.runtime.targets[0] as unknown as Target;
      const id = Object.keys(stage.blocks._blocks).find((key) => 'NAME' in stage.blocks._blocks[key]!.inputs)!;
      stage.blocks.changeBlock({element: 'field', id: stage.blocks._blocks[id]!.inputs.NAME!.block, name: 'TEXT', value: 'f'});
      await step();
      sprite.lookupVariableByNameAndType('r', '').value = 'unset';
      results.push(same(await run()));
    }
    expect(results[1]).toEqual(results[0]);
  });

  describe('while a debugger watches', () => {
    const caller = [set('r', call1('f', '4'))];
    const onStage: Record<string, Fn> = {f: {scope: 'global', body: [give(add(arg('n'), '1'))]}};
    /** Whether each thread of a function that ran was compiled, in the order they started. */
    const threadsOf = (vm: VM) => {
      const threads: RuntimeThread[] = [];
      const push = vm.runtime._pushThread!;
      vm.runtime._pushThread = (...args) => {
        const thread = push.call(vm.runtime, ...args);
        if (args[1].blocks._blocks[args[0]]?.opcode === `${ID}_defineFunction`) threads.push(thread);
        return thread;
      };
      return () => threads.splice(0).map((thread) => thread.isCompiled === true);
    };
    /** The VM starts a thread with the compiler off, as the debuggers of Plus Editor do. */
    const startUncompiled = ({runtime}: VM, when: (blocks: object) => boolean) => {
      const push = runtime._pushThread!;
      runtime._pushThread = (...args) => {
        const options = runtime.compilerOptions!;
        if (when(args[1].blocks)) runtime.compilerOptions = {...options, enabled: false};
        try {
          return push(...args);
        } finally {
          runtime.compilerOptions = options;
        }
      };
    };
    const watch = (vm: VM, watched: Set<object>) => {
      const watches = (blocks: object) => watched.has(blocks);
      (vm.runtime as unknown as Record<symbol, WatchedBlocksPort>)[WATCHED_BLOCKS_PORT] = {watches};
      startUncompiled(vm, watches);
    };
    const clearCaches = (vm: VM) => (vm.runtime as unknown as {resetAllCaches(): void}).resetAllCaches();

    it.each([['the same sprite', {f: onStage.f!}, {}], ['another sprite', {}, onStage]])('interprets a function of %s', async (_where, own, stage) => {
      const {vm, run, started, sprite} = await open(true, own, caller, stage);
      const ran = threadsOf(vm);
      await run();
      expect(started).toHaveBeenCalledTimes(1);

      const blocks = Object.hasOwn(own, 'f') ? sprite.blocks : vm.runtime.targets.find(({isStage}) => isStage)!.blocks;
      const watched = new Set<object>([blocks]);
      watch(vm, watched);
      clearCaches(vm);
      expect(await run()).toMatchObject({r: 5, error: '', done: 'finished', problems: []});
      expect(ran()).toEqual([false]);

      // The fast way is back once nothing is watched.
      watched.clear();
      clearCaches(vm);
      started.mockClear();
      expect(await run()).toMatchObject({r: 5, done: 'finished'});
      expect(started).toHaveBeenCalledTimes(1);
    });

    it('compiles a function that calls one of a watched sprite without it', async () => {
      const {vm, run} = await open(true, {g: {body: [give(call1('f', arg('n')))]}}, [set('r', call1('g', '4'))], onStage);
      const ran = threadsOf(vm);
      watch(vm, new Set([vm.runtime.targets.find(({isStage}) => isStage)!.blocks]));
      expect(await run()).toMatchObject({r: 5, error: '', done: 'finished'});
      expect(ran()).toEqual([true, false]);
    });

    it('interprets functions when the host turns the compiler off for each new thread', async () => {
      const {vm, run} = await open(true, {f: onStage.f!, g: {body: [give(call1('f', arg('n')))]}}, [set('r', call1('g', '4'))]);
      const ran = threadsOf(vm);
      startUncompiled(vm, () => true);
      expect(await run()).toMatchObject({r: 5, error: '', done: 'finished'});
      expect(ran()).toEqual([false, false]);
    });

    // Only a function that runs inside the calling block is compiled on demand, which needs the port.
    it.runIf(offersPort)('compiles functions of a project that does not use the compiler, unless they are watched', async () => {
      const {vm, run, sprite} = await open(true, {f: onStage.f!}, caller);
      const ran = threadsOf(vm);
      vm.runtime.compilerOptions!.enabled = false;
      await run();
      watch(vm, new Set([sprite.blocks]));
      expect(await run()).toMatchObject({r: 5, done: 'finished'});
      expect(ran()).toEqual([true, false]);
    });
  });

  it('leaves no trace when the extension goes away', async () => {
    const {vm, extension, run} = await open(true, {f: identity}, [set('r', call1('f', '1'))]);
    await run();
    extension.dispose();
    expect(Object.keys((vm.runtime as unknown as {namedFunctionLinks2: object}).namedFunctionLinks2)).toEqual([]);
  });
});
