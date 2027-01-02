// What `callResult` of the function calls port gives on a real headless VM, for calls that end, fail or are stopped.
// See vm-integration.test.ts for SCRATCH_VM_PATH.
import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {CallFailure} from '../src/call-result.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import {FUNCTION_CALLS_PORT, type FunctionCallsPort} from '../src/function-calls-port.js';
import type {RuntimeLike, RuntimeTarget} from '../src/runtime-types.js';

const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';

interface Target extends RuntimeTarget {
  id: string;
  makeClone(): Target;
  lookupVariableByNameAndType(name: string, type: string): {value: unknown};
  blocks: RuntimeTarget['blocks'] & {deleteBlock(id: string): void; changeBlock(change: object): void};
}
interface VM {
  runtime: RuntimeLike & {
    _step(): void;
    stopAll(): void;
    addTarget(target: Target): void;
    disposeTarget(target: Target): void;
    stopForTarget(target: Target): void;
    getSpriteTargetByName(name: string): Target;
  };
  extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
  setCompilerOptions(options: {enabled: boolean}): void;
  loadProject(project: unknown): Promise<void>;
  quit(): void;
}

interface Node {opcode: string; inputs?: Record<string, Node | string>; fields?: Record<string, unknown>; mutation?: object}
const node = (opcode: string, inputs: Node['inputs'] = {}, fields: Node['fields'] = {}): Node => ({opcode, inputs, fields});
const own = (opcode: string, inputs: Node['inputs'] = {}) => node(`${ID}_${opcode}`, inputs);
/** Waits for a promise. `wait` of the VM would run to its end within one call when functions run inside it. */
const wait = node('testblocks_rest');
const stop = (option: string): Node => ({
  ...node('control_stop', {}, {STOP_OPTION: [option, null]}), mutation: {tagName: 'mutation', children: [], hasnext: 'false'}
});
const count = (name: string) => node('data_changevariableby', {VALUE: '1'}, {VARIABLE: [name, `v-${name}`]});
const note = (value: Node) => node('data_addtolist', {ITEM: value}, {LIST: ['notes', 'l-notes']});
const giveBack = (value: Node | string) => own('returnValue', {VALUE: value});
const call = (name: string) => own('callFunction', {NAME: name, ARGS: '{}'});

/** Scripts by sprite, then by function. The name of one for all sprites starts with `all`. */
const scripts: Record<string, Record<string, Node[]>> = {
  S: {
    now: [giveBack('1')],
    slow: [wait, giveBack(own('functionArgument', {PATH: 'n'}))],
    silent: [wait],
    killed: [node('testblocks_abort'), wait],
    stopsItself: [wait, stop('this script')],
    dies: [node('control_delete_this_clone')],
    diesLater: [wait, node('control_delete_this_clone')],
    throws: [node('testblocks_fail'), count('after')],
    throwsAsCall: [node('testblocks_failAsCall')],
    waitsForAborting: [wait, giveBack(call('allAborts'))],
    waitsForOther: [giveBack(call('allSlow'))],
    startsOther: [own('awaitResult', {PROMISE: own('startFunction', {NAME: 'allSlow', ARGS: '{}'})})]
  },
  T: {
    // Ends the scripts of T, the one that waits for it included.
    callsStopper: [giveBack(call('stopper')), count('after')], stopper: [stop('other scripts in sprite'), wait, count('done')],
    allSlow: [wait, count('done'), giveBack('2')], allAborts: [node('testblocks_abort'), wait, count('done'), giveBack('2')]
  }
};
/** Scripts of S by key. Each keeps what a call gave, and the last error, in a list. */
const keys: Record<string, Node[]> = {
  a: [note(call('allSlow')), note(own('lastError'))], b: [note(call('diesLater')), note(own('lastError'))],
  c: [note(call('silent')), note(own('lastError'))], d: [note(call('killed')), note(own('lastError'))]
};

function buildProject() {
  const base = {
    lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100,
    costumes: [{name: 'c', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
  };
  const spriteOf = (name: string, functions: Record<string, Node[]>, layerOrder: number) => {
    const blocks: Record<string, Record<string, unknown>> = {};
    let made = 0;
    const place = ({opcode, inputs = {}, fields = {}, mutation}: Node, parent: string | null, id = `${name}${made++}`): string => {
      const block = {opcode, next: null, parent, inputs: {} as Record<string, unknown>, fields, shadow: false, topLevel: parent === null, ...(mutation ? {mutation} : {})};
      blocks[id] = block;
      for (const [key, value] of Object.entries(inputs)) {
        block.inputs[key] = typeof value === 'string' ? [1, [10, value]] : [3, place(value, id), [10, '']];
      }
      return id;
    };
    for (const [title, body] of Object.entries(functions)) {
      let previous = place({
        opcode: `${ID}_defineFunction`, inputs: {NAME: title, DESCRIPTION: '', SCHEMA: '{"type":"object","properties":{"n":{"type":"number"}}}'},
        fields: {EXPORT: ['none', null], RUN: ['instant', null], SCOPE: [title.startsWith('all') ? 'global' : 'sprite', null]}
      }, null, `hat-${title}`);
      for (const item of body) {
        const id = place(item, previous);
        blocks[previous]!.next = id;
        previous = id;
      }
    }
    if (name === 'S') {
      for (const [key, body] of Object.entries(keys)) {
        let previous = place(node('event_whenkeypressed', {}, {KEY_OPTION: [key, null]}), null, `key-${key}`);
        for (const item of body) {
          const id = place(item, previous);
          blocks[previous]!.next = id;
          previous = id;
        }
      }
    }
    return {
      ...base, lists: {'l-notes': ['notes', []]}, isStage: false, name, blocks, layerOrder, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around',
      variables: Object.fromEntries(['after', 'done'].map((variable) => [`v-${variable}`, [variable, 0]]))
    };
  };
  return {
    targets: [
      {...base, isStage: true, name: 'Stage', blocks: {}, variables: {}, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
      ...Object.entries(scripts).map(([name, functions], index) => spriteOf(name, functions, index + 1))
    ],
    monitors: [], extensions: [ID, 'testblocks'], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
  };
}

const createVM = () => new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
const offersPort = vmPath ? typeof createVM().runtime.getThreadExecutionPort === 'function' : false;
const cases = (offersPort ? [true, false] : [false]).flatMap((port) => [true, false].map((compiler) => ({port, compiler})));

describe.skipIf(!vmPath).each(cases)('callResult on a real VM (execution port: $port, compiler: $compiler)', ({port, compiler}) => {
  let vm: VM;
  let extension: NamedFunctionsExtension;
  let sprite: Target;
  let calls: FunctionCallsPort;
  let thrown: unknown[];
  let onAbort: () => void;
  const failed = (code: string) => ({ok: false, code, message: expect.any(String) as unknown});
  const cancelled = failed('CANCELLED');

  beforeEach(async () => {
    vi.stubGlobal('Scratch', {
      BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional'},
      ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
      Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
      translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
    });
    thrown = [];
    vm = createVM();
    vm.setCompilerOptions({enabled: compiler});
    if (!port) (vm.runtime as {getThreadExecutionPort?: unknown}).getThreadExecutionPort = undefined;
    extension = new NamedFunctionsExtension({runtime: vm.runtime, ...(port ? compilerOf(vm) : {})});
    vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
    vm.extensionManager._loadedExtensions.set('testblocks', vm.extensionManager._registerInternalExtension({
      getInfo: () => ({id: 'testblocks', name: 'Test', blocks: ['fail', 'failAsCall', 'rest', 'abort'].map((opcode) => ({opcode, blockType: 'command', text: opcode, arguments: {}}))}),
      // As a block of a consumer that passes on what its own call gave.
      failAsCall: () => { throw new CallFailure('NOT_FOUND', 'inner'); },
      abort: () => onAbort(),
      rest: () => new Promise((resolve) => setTimeout(resolve, 30)),
      fail: () => { throw new Error('broken block'); }
    }));
    await vm.loadProject(buildProject());
    sprite = vm.runtime.getSpriteTargetByName('S');
    calls = (vm.runtime as unknown as Record<symbol, FunctionCallsPort>)[FUNCTION_CALLS_PORT]!;
  });
  afterEach(() => {
    vm.runtime.stopAll();
    extension.dispose();
    vm.quit();
    vi.unstubAllGlobals();
  });

  const clone = () => {
    const made = sprite.makeClone();
    vm.runtime.addTarget(made);
    return made;
  };
  const remove = (target: Target) => {
    vm.runtime.disposeTarget(target);
    vm.runtime.stopForTarget(target);
  };
  const steps = async (frames = 1) => {
    for (let frame = 0; frame < frames; frame++) {
      try { vm.runtime._step(); } catch (error) { thrown.push(error); }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  const value = (name: string, target = sprite) => Number(target.lookupVariableByNameAndType(name, '').value);
  /** Steps until the call settles. */
  const finish = async <T>(result: Promise<T>): Promise<T | 'still running'> => {
    let found: T | 'still running' = 'still running';
    void result.then((given) => { found = given; });
    for (let frame = 0; frame < 40 && found === 'still running'; frame++) await steps();
    return found;
  };
  /** Starts a script of the sprite or clone, as the key does. */
  const press = (key: string, target: Target) => vm.runtime._pushThread!(`key-${key}`, target);
  const ask = (name: string, target = sprite, args: unknown = {}, signal?: AbortSignal) =>
    calls.callResult(name, args, target.id, signal ? {signal} : {});

  it('gives the value of a call, also when several run at once, and nothing for a script that ends', async () => {
    const other = clone();
    const results = [ask('now'), ask('slow', sprite, {n: 1}), ask('slow', other, {n: 2}), ask('silent'), ask('stopsItself'), ask('allSlow', other)];
    expect(await finish(Promise.all(results))).toEqual([1, 1, 2, null, null, 2].map((given) => ({ok: true, value: given})));
  });

  it('tells a script that was stopped from one that ended', async () => {
    const [first, second, third] = [clone(), clone(), clone()];
    const results = [ask('slow', first, {n: 1}), ask('slow', second, {n: 2})];
    await steps();
    remove(first);
    expect(await finish(Promise.all(results))).toEqual([cancelled, {ok: true, value: 2}]);
    expect(await finish(Promise.all([ask('dies', second), ask('diesLater', third)]))).toEqual([cancelled, cancelled]);
    expect(vm.runtime.targets).toHaveLength(3);
  });

  it('stops a function of another sprite when the clone that asked for it is gone', async () => {
    const [gone, stays] = [clone(), clone()];
    const results = [ask('allSlow', gone), ask('allSlow', stays)];
    await steps();
    remove(gone);
    expect(await finish(Promise.all(results))).toEqual([cancelled, {ok: true, value: 2}]);
    await steps(12);
    expect(value('done', vm.runtime.getSpriteTargetByName('T'))).toBe(1);
  });

  it('stops by the signal what the function waits for, and not what it started', async () => {
    const done = () => value('done', vm.runtime.getSpriteTargetByName('T'));
    for (const [name, expected] of [['waitsForOther', 0], ['startsOther', 1]] as const) {
      const control = new AbortController();
      const result = ask(name, sprite, {}, control.signal);
      await steps(2);
      control.abort();
      await expect(result).resolves.toEqual(cancelled);
      await steps(14);
      expect([name, done(), vm.runtime.threads.length]).toEqual([name, expected, 0]);
    }
  });

  it('ends every call with the stop button', async () => {
    const results = [ask('slow'), ask('waitsForOther')];
    await steps();
    vm.runtime.stopAll();
    await expect(Promise.all(results)).resolves.toEqual([cancelled, cancelled]);
    expect(await finish(ask('now'))).toEqual({ok: true, value: 1});
  });

  it('keeps the definition of a running call, and looks for it again at the next one', async () => {
    const running = ask('slow', sprite, {n: 3});
    const waiting = ask('allSlow');
    await steps();
    sprite.blocks.changeBlock({id: 'hat-slow', element: 'field', name: 'SCOPE', value: 'global'});
    vm.runtime.getSpriteTargetByName('T').blocks.changeBlock({id: 'hat-allSlow', element: 'field', name: 'SCOPE', value: 'sprite'});
    expect(await finish(Promise.all([running, waiting]))).toEqual([{ok: true, value: 3}, {ok: true, value: 2}]);
    expect(await finish(ask('allSlow'))).toEqual(failed('OUT_OF_SCOPE'));
    sprite.blocks.deleteBlock('hat-slow');
    expect(await finish(ask('slow'))).toEqual(failed('NOT_FOUND'));
  });

  // Without the port, a block that throws stops the steps of the VM itself.
  it.skipIf(!port)('fails once for a block that throws, and does not run it again', async () => {
    expect(await finish(ask('throws'))).toEqual(failed('CALL_FAILED'));
    await steps(3);
    expect([thrown, value('after'), vm.runtime.threads.length]).toEqual([[], 0, 0]);
  });

  it.skipIf(!port)('does not take the code of an error inside the function for its own', async () => {
    expect(await finish(ask('throwsAsCall'))).toEqual(failed('CALL_FAILED'));
  });

  it('stops what the function waits for also when that stops the call', async () => {
    const control = new AbortController();
    onAbort = () => control.abort();
    expect(await finish(ask('waitsForAborting', sprite, {}, control.signal))).toEqual(cancelled);
    await steps(14);
    expect([value('done', vm.runtime.getSpriteTargetByName('T')), vm.runtime.threads.length]).toEqual([0, 0]);
  });

  it('does not take a deleted script for one that ended', async () => {
    const result = ask('slow', sprite, {n: 3});
    await steps();
    sprite.blocks.deleteBlock('hat-slow');
    const found = await finish(result);
    // Compiled code goes on to its end.
    expect([{ok: true, value: 3}, cancelled]).toContainEqual(found);
  });

  describe('of a block', () => {
    const notes = (target = sprite) => target.lookupVariableByNameAndType('notes', 'list').value as unknown[];

    it('gives nothing and says why when the function was stopped, not when it ended', async () => {
      press('c', sprite);
      await steps(14);
      expect(notes()).toEqual(['', '']);
      // Some other script stops the one of the function, and not the one that called it.
      onAbort = () => {
        for (const thread of vm.runtime.threads) if (thread.topBlock === 'hat-killed') vm.runtime._stopThread!(thread);
      };
      press('d', sprite);
      await steps(14);
      expect(notes()).toEqual(['', '', '', 'Function killed was stopped.']);
    });

    it('ends with its clone, which leaves the last error of the others alone', async () => {
      const [gone, stays] = [clone(), clone()];
      const gives = [press('a', gone), press('a', stays)];
      await steps();
      remove(gone);
      await steps(14);
      expect([notes(gone), notes(stays).map(String), value('done', vm.runtime.getSpriteTargetByName('T')), extension.lastError()]).toEqual([[], ['2', ''], 1, '']);
      expect(vm.runtime.threads.filter((thread) => gives.includes(thread))).toEqual([]);
    });

    it('lets a function go on that stops the other scripts of its sprite, its caller included', async () => {
      const other = vm.runtime.getSpriteTargetByName('T');
      expect(await finish(ask('callsStopper', other))).toEqual(cancelled);
      await steps(14);
      expect([value('done', other), value('after', other)]).toEqual([1, 0]);
    });
  });
});
