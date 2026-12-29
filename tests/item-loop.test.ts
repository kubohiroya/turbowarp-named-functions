import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {BlockUtilityLike, RuntimeThread} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
type Json = Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', XML: 'xml'},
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

// See vm-integration.test.ts for SCRATCH_VM_PATH.
const vmPath = process.env.SCRATCH_VM_PATH;

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('for each item of, on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  type Block = {op: string; inputs?: Record<string, string | Block>; fields?: Record<string, [string, string | null]>; body?: Block[]};
  const own = (opcode: string, inputs: Block['inputs'] = {}, fields: Block['fields'] = {}): Block => ({op: `${ID}_${opcode}`, inputs, fields});
  const each = (LIST: string | Block, ...body: Block[]): Block => ({...own('forEachItem', {LIST}), body});
  const item = own('currentItem');
  const number = own('currentItemNumber');
  const log = (ITEM: string | Block): Block => ({op: 'data_addtolist', inputs: {ITEM}, fields: {LIST: ['log', 'l-log']}});
  const wait: Block = {op: 'control_wait', inputs: {DURATION: '0'}};
  const join = (STRING1: string | Block, STRING2: string | Block): Block => ({op: 'operator_join', inputs: {STRING1, STRING2}});

  /** Runs the statements and returns what they logged, then the last error. */
  async function run(statements: Block[], definition: Block[] = []): Promise<unknown[]> {
    const blocks: Record<string, Json> = {};
    let count = 0;
    const add = ({op, inputs = {}, fields = {}, body}: Block, parent: string | null): string => {
      const id = `b${count++}`;
      const saved: Json = {};
      blocks[id] = {opcode: op, next: null, parent, inputs: saved, fields, shadow: false, topLevel: parent === null, x: 0, y: 0};
      for (const [name, input] of Object.entries(inputs)) {
        saved[name] = typeof input === 'string' ? [1, [10, input]] : [3, add(input, id), [10, '']];
      }
      if (body) saved.SUBSTACK = [2, stack(body, id)];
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
    if (definition.length > 0) stack(definition, null);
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
            draggable: false, rotationStyle: 'all around', lists: {'l-log': ['log', []]}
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
