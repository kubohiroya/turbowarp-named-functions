import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {anonymousParameters} from '../src/anonymous-functions.js';
import {ANONYMOUS_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import {FUNCTION_CALLS_PORT, type FunctionCallsPort} from '../src/function-calls-port.js';
import type {RuntimeTarget, RuntimeThread, SerializedBlock} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
type Json = Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => vi.unstubAllGlobals());

const text = (id: string, value: string): SerializedBlock => ({id, opcode: 'text', shadow: true, topLevel: false, fields: {TEXT: {value}}});

/** The id that a block below keeps for its function. */
const functionId = (id: string) => Array.from(id, (letter) => letter.charCodeAt(0).toString(16)).join('').padStart(16, '0');

/** A sprite with anonymous functions, by block id and arguments. */
function sprite(name: string, functions: Record<string, string>): RuntimeTarget {
  const blocks: Record<string, SerializedBlock> = {};
  for (const [id, parameters] of Object.entries(functions)) {
    blocks[`${id}-p`] = text(`${id}-p`, parameters);
    blocks[`${id}-body`] = {id: `${id}-body`, opcode: 'motion_ifonedgebounce', topLevel: false};
    blocks[id] = {
      id, opcode: ANONYMOUS_FUNCTION_OPCODE, topLevel: false, mutation: {tagName: 'mutation', children: [], functionid: functionId(id)},
      inputs: {PARAMETERS: {block: `${id}-p`, shadow: `${id}-p`}, SUBSTACK: {block: `${id}-body`, shadow: null}}
    };
  }
  return {id: name, isOriginal: true, sprite: {name}, getName: () => name, blocks: {_blocks: blocks}};
}

describe('the anonymous function block', () => {
  function make(...targets: RuntimeTarget[]) {
    const runtime = new FakeRuntime();
    runtime.targets = targets;
    const pushed: [string, RuntimeTarget][] = [];
    Object.assign(runtime, {
      getEditingTarget: () => targets[0],
      _pushThread: (id: string, target: RuntimeTarget) => {
        pushed.push([id, target]);
        return runtime.spawnThread(id, target);
      }
    });
    return {runtime, pushed, extension: new NamedFunctionsExtension({runtime})};
  }
  const at = (target: RuntimeTarget, block: string): RuntimeThread => ({target, peekStack: () => block});
  const valueOf = (id: string, name: string) => JSON.stringify({$function: `#${functionId(id)}`, sprite: name});

  it('is a square value block that holds a script', () => {
    const {blocks} = make().extension.getInfo() as {blocks: Json[]};
    expect(blocks.find(({opcode}) => opcode === 'anonymousFunction'))
      .toMatchObject({blockType: 'reporter', branchCount: 1, blockShape: 3, disableMonitor: true});
  });

  it('puts its arguments in the palette', () => {
    const {blocks} = make(sprite('Cat', {f: 'left, right'})).extension.getInfo() as {blocks: Json[]};
    const shown = blocks.filter(({opcode, hideFromPalette}) => opcode === 'namedArgument' && !hideFromPalette);
    expect(shown.map(({argumentName}) => argumentName)).toEqual(['left', 'right']);
  });

  it.each([['x, y', ['x', 'y']], ['値、番号', ['値', '番号']], [' ', []], ['x,,y,', ['x', 'y']]])('reads the arguments %j', (given, names) => {
    const {f, ...rest} = sprite('Cat', {f: given}).blocks._blocks;
    expect(anonymousParameters(f!, rest)).toEqual(names);
  });

  it('can be called by another extension when no script runs', () => {
    const cat = sprite('Cat', {f: 'result'});
    const {runtime, pushed} = make(cat);
    const port = (runtime as unknown as Record<symbol, FunctionCallsPort>)[FUNCTION_CALLS_PORT]!;
    expect(port.resolve(valueOf('f', 'Cat'), 'Cat')).toMatchObject({targetId: 'Cat', blockId: 'f', parameters: {properties: {result: {}}}});
    void port.callResult(valueOf('f', 'Cat'), {result: [1]}, 'Cat');
    expect(pushed).toEqual([['f-body', cat]]);
  });

  it('says what is wrong with its arguments', () => {
    const cat = sprite('Cat', {f: 'x, x'});
    const {extension} = make(cat);
    expect(extension.anonymousFunction({}, {thread: at(cat, 'f')})).toBe('');
    expect(extension.lastError()).toBe('An anonymous function has two arguments called x.');
  });

  it('tells two in one statement apart, by their arguments object', () => {
    const cat = sprite('Cat', {f: 'x', g: 'x'});
    const f = {};
    const g = {};
    Object.assign(cat.blocks, {_cache: {_executeCached: {f: {_argValues: f}, g: {_argValues: g}}}});
    cat.blocks._blocks.join = {id: 'join', opcode: 'operator_join', inputs: {STRING1: {block: 'f'}, STRING2: {block: 'g'}}};
    const {extension} = make(cat);
    const thread = at(cat, 'join');
    expect(extension.anonymousFunction(f, {thread})).toBe(valueOf('f', 'Cat'));
    expect(extension.anonymousFunction(g, {thread})).toBe(valueOf('g', 'Cat'));
    // Compiled code has the block itself on the stack.
    expect(extension.anonymousFunction({}, {thread: at(cat, 'g')})).toBe(valueOf('g', 'Cat'));
  });

  it('runs as the sprite that holds it, or as its clone that calls it', () => {
    const cat = sprite('Cat', {f: 'x'});
    const dog = sprite('Dog', {});
    const clone: RuntimeTarget = {...cat, id: 'clone', isOriginal: false};
    const {extension, pushed} = make(cat, dog, clone);
    for (const target of [cat, dog, clone]) {
      void extension.callFunction({NAME: valueOf('f', 'Cat'), ARGS: '[1]'}, {thread: at(target, 'call')});
    }
    expect(pushed.map(([id, target]) => [id, target.id])).toEqual([['f-body', 'Cat'], ['f-body', 'Cat'], ['f-body', 'clone']]);
  });

  it('is not offered where functions are chosen by name', () => {
    const cat = sprite('Cat', {f: 'x'});
    expect(make(cat).extension.functionMenu('Cat')).toEqual([{text: '(no functions)', value: ''}]);
  });

  it('is defined while its block is there and can be read', () => {
    const cat = sprite('Cat', {f: 'x', broken: 'x, x'});
    const {extension} = make(cat);
    const defined = (id: string) => extension.isDefined({NAME: valueOf(id, 'Cat')}, {thread: at(cat, 'call')});
    expect(['f', 'broken', 'gone'].map(defined)).toEqual([true, false, false]);
  });

  it('says so when its block is gone', () => {
    const cat = sprite('Cat', {});
    const {extension} = make(cat);
    expect(extension.callFunction({NAME: valueOf('f', 'Cat'), ARGS: ''}, {thread: at(cat, 'call')})).toBe('');
    expect(extension.lastError()).toMatch('The anonymous function is gone.');
  });
});

// See vm-integration.test.ts for SCRATCH_VM_PATH.
const vmPath = process.env.SCRATCH_VM_PATH;

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('anonymous functions on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  type Block = {op: string; inputs?: Record<string, string | Block>; fields?: Record<string, [string, string | null]>; body?: Block[]};
  const own = (opcode: string, inputs: Block['inputs'] = {}, fields: Block['fields'] = {}): Block => ({op: `${ID}_${opcode}`, inputs, fields});
  const lambda = (PARAMETERS: string, ...body: Block[]): Block => ({...own('anonymousFunction', {PARAMETERS}), body});
  const argument = (PATH: string) => own('functionArgument', {PATH});
  const giveBack = (VALUE: string | Block) => own('returnValue', {VALUE});
  const call = (NAME: Block | string, ARGS: string | Block) => own('callFunction', {NAME, ARGS});
  const array = (METHOD: string, LIST: string | Block, FUNCTION: Block): Block => own('arrayWithFunction', {LIST, FUNCTION}, {METHOD: [METHOD, null]});
  const log = (ITEM: string | Block): Block => ({op: 'data_addtolist', inputs: {ITEM}, fields: {LIST: ['log', 'l-log']}});
  const set = (VALUE: Block): Block => ({op: 'data_setvariableto', inputs: {VALUE}, fields: {VARIABLE: ['f', 'v-f']}});
  const variable: Block = {op: 'data_variable', fields: {VARIABLE: ['f', 'v-f']}};
  const wait: Block = {op: 'control_wait', inputs: {DURATION: '0'}};
  const math = (operator: 'multiply' | 'subtract' | 'add', NUM1: string | Block, NUM2: string | Block): Block =>
    ({op: `operator_${operator}`, inputs: {NUM1, NUM2}});
  const join = (STRING1: string | Block, STRING2: string | Block): Block => ({op: 'operator_join', inputs: {STRING1, STRING2}});
  const double = lambda('x', giveBack(math('multiply', argument('x'), '2')));

  /** Runs the statements and returns what they logged, then the last error. */
  async function run(...statements: Block[]): Promise<unknown[]> {
    const blocks: Record<string, Json> = {};
    let count = 0;
    const add = ({op, inputs = {}, fields = {}, body}: Block, parent: string | null): string => {
      const id = `b${count++}`;
      const saved: Json = {};
      blocks[id] = {opcode: op, next: null, parent, inputs: saved, fields, shadow: false, topLevel: parent === null, x: 0, y: 0};
      for (const [name, input] of Object.entries(inputs)) {
        saved[name] = typeof input === 'string' ? [1, [10, input]] : [3, add(input, id), [10, '']];
      }
      if (body && body.length > 0) saved.SUBSTACK = [2, stack(body, id)];
      return id;
    };
    const stack = (list: Block[], parent: string | null): string => {
      const ids: string[] = [];
      for (const block of list) {
        const id = add(block, ids.at(-1) ?? parent);
        if (ids.length > 0) blocks[ids.at(-1)!]!.next = id;
        ids.push(id);
      }
      return ids[0]!;
    };
    stack([{op: 'event_whenflagclicked'}, ...statements, log(own('lastError')), log('end')], null);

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
            draggable: false, rotationStyle: 'all around', lists: {'l-log': ['log', []]}, variables: {'v-f': ['f', '']}
          }
        ],
        monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
      });
      const logged = () => vm.runtime.getSpriteTargetByName('S').lookupVariableByNameAndType('log', 'list').value as unknown[];
      vm.runtime.greenFlag();
      for (let step = 0; step < 300 && logged().at(-1) !== 'end'; step++) {
        vm.runtime._step();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(logged().at(-1)).toBe('end');
      return logged().slice(0, -1);
    } finally {
      extension.dispose();
      vm.quit();
    }
  }

  it('is a callback of the array methods', async () => {
    const compare = lambda('a, b', giveBack(math('subtract', argument('b'), argument('a'))));
    expect(await run(log(array('map', '[1,2,3]', double)), log(array('toSorted', '[1,3,2]', compare)))).toEqual(['[2,4,6]', '[3,2,1]', '']);
  });

  it('is kept in a variable, does not run there, and is called later', async () => {
    const say = lambda('x', log(argument('x')), giveBack('done'));
    expect(await run(set(say), log('before'), log(call(variable, '[7]')), log(call(variable, '{"x":8}')))).toEqual(['before', 7, 'done', 8, 'done', '']);
  });

  it('keeps several in one statement apart', async () => {
    const f = (value: string) => lambda('', giveBack(value));
    expect(await run(log(join(call(f('one'), ''), call(f('two'), ''))))).toEqual(['onetwo', '']);
  });

  it('nests, and is called again while its result is awaited', async () => {
    const outer = lambda('list', log(array('map', argument('list'), double)), wait, giveBack(argument('list.0')));
    expect(await run(log(array('map', '[[1],[2,3]]', outer)))).toEqual(['[2]', '[4,6]', '[1,2]', '']);
  });

  it('may be empty, end without a result, or lack arguments', async () => {
    expect(await run(
      log(call(lambda('x'), '[1]')), log(call(lambda('x', wait), '[1]')), log(join('<', call(lambda('x', giveBack(argument('x'))), '')))
    )).toEqual(['', '', '<', '']);
  });

  it('calls itself through a variable', async () => {
    const less: Block = {op: 'operator_lt', inputs: {OPERAND1: argument('n'), OPERAND2: '1'}};
    const smaller = call(variable, join('[', join(math('subtract', argument('n'), '1'), ']')));
    const sum = lambda('n',
      {op: 'control_if', inputs: {CONDITION: less}, body: [giveBack('0')]},
      giveBack(math('add', argument('n'), smaller)));
    const result = await run(set(sum), log(call(variable, '[4]')));
    expect(result.map(String)).toEqual(['10', '']);
  });


  describe('what it keeps from around it', () => {
    const add = (x: string, y: string) => math('add', argument(x), argument(y));
    const listOf = (value: Block | string) => join('[', join(value, ']'));
    const adder = lambda('n', giveBack(lambda('x', giveBack(add('x', 'n')))));

    it('reads an argument of the function that made it, which has ended', async () => {
      expect(await run(set(call(adder, '[10]')), log(call(variable, '[5]')), log(call(variable, '[7]')))).toEqual([15, 17, '']);
    });

    it('keeps other values for each call that made it', async () => {
      expect(await run(set(adder), log(join(call(call(variable, '[1]'), '[1]'), call(call(variable, '[100]'), '[1]'))))).toEqual(['2101', '']);
    });

    it('is a callback that reads the arguments around it', async () => {
      const scale = lambda('n, list', giveBack(array('map', argument('list'), lambda('x', giveBack(math('multiply', argument('x'), argument('n')))))));
      expect(await run(log(call(scale, '[3,[1,2,3]]')))).toEqual(['[3,6,9]', '']);
    });

    it('hands values through a function that does not read them, and hides them behind its own arguments', async () => {
      const three = lambda('a', giveBack(lambda('b', giveBack(lambda('c', giveBack(join(argument('a'), join(argument('b'), argument('c')))))))));
      expect(await run(log(call(call(call(three, '["A"]'), '["B"]'), '["C"]')))).toEqual(['ABC', '']);
      const same = lambda('x', giveBack(lambda('x', giveBack(join('<', argument('x'))))));
      expect(await run(log(call(call(same, '[1]'), '[2]')), log(call(call(same, '[1]'), '')))).toEqual(['<2', '<', '']);
    });

    it('keeps functions, and parts of objects', async () => {
      const compose = lambda('f, g', giveBack(lambda('x', giveBack(call(argument('f'), listOf(call(argument('g'), listOf(argument('x')))))))));
      const next = lambda('x', giveBack(math('add', argument('x'), '1')));
      expect(await run(log(call(call(compose, join('[', join(join(double, ','), join(next, ']')))), '[5]')))).toEqual([12, '']);
      const part = lambda('o', giveBack(lambda('', giveBack(argument('o.at.x')))));
      expect(await run(log(call(call(part, '[{"at":{"x":3}}]'), '')))).toEqual([3, '']);
    });

    it('grows by the same size for each function around a function', async () => {
      const wrap = lambda('f', giveBack(lambda('', giveBack(argument('f')))));
      const lengths = async (times: number) => {
        let value: Block = lambda('', giveBack('1'));
        for (let i = 0; i < times; i++) value = call(wrap, listOf(value));
        return Number((await run(log({op: 'operator_length', inputs: {STRING: value}})))[0]);
      };
      const [two, four, six] = [await lengths(2), await lengths(4), await lengths(6)];
      expect(six! - four!).toBeLessThan((four! - two!) * 1.2);
    });

    it('takes an argument that another block chooses, and leaves all of them as its own', async () => {
      const chosen = lambda('ab', giveBack(lambda('x', giveBack(join(own('functionArgument', {PATH: join('a', 'b')}), own('functionArgumentsJson'))))));
      expect(await run(log(call(call(chosen, '["v"]'), '[1]')))).toEqual(['v{"x":1}', '']);
    });

    it('keeps the current item and its number, but not in place of its own', async () => {
      const item = own('currentItem');
      const number = own('currentItemNumber');
      const each = (LIST: string, ...body: Block[]): Block => ({...own('forEachItem', {LIST}), body});
      const show = lambda('', giveBack(join(item, join('/', number))));
      expect(await run(each('["a","b"]', log(call(show, '')), set(show)), log(call(variable, '')))).toEqual(['a/0', 'b/1', 'b/1', '']);
      const nested = lambda('', each('["c"]', log(item)), giveBack(lambda('', giveBack(item))));
      expect(await run(each('["a"]', log(call(call(nested, ''), ''))))).toEqual(['c', 'a', '']);
    });

    it('does not see a value it was not given', async () => {
      const f = lambda('', giveBack(join('<', argument('n'))));
      expect(await run(log(call(f, '')), log(own('isDefined', {NAME: f})))).toEqual(['<', true, '']);
    });
  });

  const equal = (kind: string, A: string | Block, B: string | Block, FUNCTION?: Block) => own(kind, {A, B, ...(FUNCTION && {FUNCTION})});
  const list = (name: string): Block => own('listAsArray', {}, {NAME: [name, null]});

  it('compares values, and Scratch lists as arrays', async () => {
    const items = await run(log('3'), log(math('add', '1', '2')), log('007'), log('[1,{"a":2}]'), log(list('log')));
    expect(items.at(-2)).toBe('[3,3,"007",[1,{"a":2}]]');
    expect(await run(
      log(equal('deepEquals', list('log'), '[]')),
      log(equal('deepEquals', 'Apple', 'apple')),
      log(equal('deepEquals', '3', math('add', '1', '2'))),
      log(equal('deepEquals', '[1,[2]]', '[1,[2]]')),
      log(equal('shallowEquals', '[1,[2]]', '[1,[2]]')),
      log(equal('shallowEquals', '["a",2]', '["a",2]'))
    )).toEqual([true, false, true, true, false, true, '']);
  });

  it('compares with an anonymous function', async () => {
    // The = of Scratch ignores the case.
    const loose = () => lambda('a,b', giveBack({op: 'operator_equals', inputs: {OPERAND1: argument('a'), OPERAND2: argument('b')}}));
    const nested = lambda('a,b', giveBack(equal('deepEquals', argument('a'), argument('b'))));
    expect(await run(
      log(equal('equalsWithFunction', '["Apple",1]', '["apple",1]', loose())),
      log(equal('equalsWithFunction', '["Apple",1]', '["apple",2]', loose())),
      log(equal('equalsWithFunction', 'Apple', 'apple', loose())),
      log(equal('equalsWithFunction', '[[1],{"a":[2]}]', '[[1],{"a":[2]}]', nested))
    )).toEqual([true, false, true, true, '']);
    expect(await run(log(equal('equalsWithFunction', '[1]', '[1]', lambda('a,b', giveBack('yes'))))))
      .toEqual([false, 'Item 0 (from 0): equals needs true or false from anonymous function, not "yes".']);
    expect(await run(log(equal('deepEquals', list('gone'), '[]')))).toEqual([false, 'There is no list called "gone".']);
  });
});
