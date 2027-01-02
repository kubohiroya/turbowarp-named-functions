import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {BlockUtilityLike, RuntimeThread} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import {each, item, join, log, number, own, runOnVm, vmPath, wait, type Block} from './helpers/run-on-vm.js';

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

describe('for each item of', () => {
  const make = () => new NamedFunctionsExtension({runtime: new FakeRuntime()});

  /** Runs the block as the VM does: again after each run of the blocks inside it. */
  function loop(extension: NamedFunctionsExtension, thread: RuntimeThread, LIST: unknown, body: () => void) {
    const startBranch = vi.fn();
    const util: BlockUtilityLike = {thread, stackFrame: {}, startBranch};
    for (let runs = 0; ; runs++) {
      extension.forEachItem({LIST}, util);
      if (startBranch.mock.calls.length === runs) return;
      expect(startBranch).toHaveBeenLastCalledWith(1, true);
      body();
    }
  }

  it('is a loop block, and its values have no monitor', () => {
    const {blocks} = make().getInfo() as {blocks: Json[]};
    const find = (opcode: string) => blocks.find((block) => block.opcode === opcode);
    expect(find('forEachItem')).toMatchObject({blockType: 'loop', text: 'for each item of [LIST]'});
    expect(find('currentItem')).toMatchObject({blockType: 'reporter', disableMonitor: true});
    expect(find('currentItemNumber')).toMatchObject({blockType: 'reporter', disableMonitor: true});
    expect(find('lastError')).not.toHaveProperty('disableMonitor');
  });

  it('gives each item and its number, and nothing outside the loop', () => {
    const extension = make();
    const thread: RuntimeThread = {};
    const now = () => [extension.currentItem({}, {thread}), extension.currentItemNumber({}, {thread})];
    const seen: unknown[] = [];
    expect(now()).toEqual(['', '']);
    loop(extension, thread, '["a",2,true,null,{"k":[1]},[2]]', () => seen.push(now()));
    expect(seen).toEqual([['a', 0], [2, 1], [true, 2], ['', 3], ['{"k":[1]}', 4], ['[2]', 5]]);
    expect(now()).toEqual(['', '']);
  });

  it('keeps nested loops and other scripts apart', () => {
    const extension = make();
    const thread: RuntimeThread = {};
    const other: RuntimeThread = {};
    const item = () => extension.currentItem({}, {thread});
    const seen: unknown[] = [];
    loop(extension, thread, '[1,2]', () => {
      loop(extension, thread, '["x","y"]', () => {
        loop(extension, other, '[9]', () => expect(item()).not.toBe(9));
        seen.push(item());
      });
      seen.push(item());
    });
    expect(seen).toEqual(['x', 'y', 1, 'x', 'y', 2]);
  });

  it('is right again at the next item after an inner loop was left', () => {
    const extension = make();
    const thread: RuntimeThread = {};
    const seen: unknown[] = [];
    loop(extension, thread, '[1,2,3]', () => {
      seen.push(extension.currentItem({}, {thread}));
      extension.forEachItem({LIST: '["left"]'}, {thread, stackFrame: {}, startBranch: () => undefined});
    });
    expect(seen).toEqual([1, 2, 3]);
    expect(extension.currentItem({}, {thread})).toBe('');
  });

  it('skips the blocks inside for an empty list, and says why for what is not a list', () => {
    const extension = make();
    const body = vi.fn();
    for (const [list, error] of [['x', 'The list must be a JSON array, such as [1,2,3].'], ['[]', '']] as const) {
      loop(extension, {}, list, body);
      expect(extension.lastError()).toBe(error);
    }
    expect(body).not.toHaveBeenCalled();
  });

  it('does not limit the number of items', () => {
    const body = vi.fn();
    loop(make(), {}, JSON.stringify(Array.from({length: 5000}, () => 0)), body);
    expect(body).toHaveBeenCalledTimes(5000);
  });
});

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('for each item of, on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  const run = (statements: Block[], definition: Block[] = []) => runOnVm(statements, {compiler, port, definitions: definition.length ? [definition] : []});

  it('runs the blocks for each item, also when they wait', async () => {
    expect(await run([each('["a",{"k":1}]', log(join(number, ':')), wait, log(item)), log(join('[', item))]))
      .toEqual(['0:', 'a', '1:', '{"k":1}', '[', '']);
  });

  it('nests, with a list from the outer item', async () => {
    expect(await run([each('[[1,2],[],[3]]', each(item, log(item)), log(number))])).toEqual([1, 2, 0, 1, 3, 2, '']);
  });

  it('runs nothing for a list that is not one', async () => {
    expect(await run([each('x', log('never'))])).toEqual(['The list must be a JSON array, such as [1,2,3].']);
  });

  it('works in a named function, called in a loop with the item as its argument', async () => {
    const schema = JSON.stringify({type: 'object', properties: {n: {type: 'number'}}, required: ['n']});
    const definition = [
      own('defineFunction', {NAME: 'show', DESCRIPTION: 'show', SCHEMA: schema, RETURNS: ''},
        {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}),
      log(join('outside ', item)),
      each('["x","y"]', log(join(own('functionArgument', {PATH: 'n'}), item))),
      own('returnValue', {VALUE: '7'})
    ];
    const call = own('callFunction', {NAME: 'show', ARGS: join('{"n":', join(item, '}'))});
    expect(await run([each('[1,2]', log(call), log(item))], definition))
      .toEqual(['outside ', '1x', '1y', 7, 1, 'outside ', '2x', '2y', 7, 2, '']);
  });

  it('handles more than 1000 items', async () => {
    const long = Array.from({length: 3000}, (_, index) => index);
    expect(await run([each(JSON.stringify(long), log(item))])).toEqual([...long, '']);
  });
});
