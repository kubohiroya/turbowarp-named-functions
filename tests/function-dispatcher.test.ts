import {describe, expect, it} from 'vitest';
import {
  FunctionDispatcher,
  MAX_DEPTH_PER_FRAME,
  MAX_SYNC_DEPTH,
  type CallOutcome,
  parseJsonOrText,
  readArgumentPath,
  toScratchValue
} from '../src/function-dispatcher.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import type {RuntimeTarget, RuntimeThread} from '../src/runtime-types.js';

const target = {blocks: {_blocks: {}}} as RuntimeTarget;
const script = (blockId: string) => ({target, blockId});

function setup(timeoutMs?: number, runtime = new FakeRuntime()) {
  const timers: Array<{callback: () => void; ms: number; cleared: boolean}> = [];
  const dispatcher = new FunctionDispatcher(runtime, {
    ...(timeoutMs === undefined ? {} : {timeoutMs}),
    setTimer: (callback, ms) => {
      const timer = {callback, ms, cleared: false};
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as {cleared: boolean}).cleared = true;
    }
  });
  /** Starts a call that settles later, and returns the thread that runs it. */
  const start = (name: string, args: unknown = {}, caller?: RuntimeThread) => {
    const outcome = dispatcher.invokeNow({name, args, caller, script: script(`${name}Hat`)});
    if (outcome.state !== 'pending') throw new Error(`${name} settled at once`);
    return {result: outcome.promise, thread: runtime.threads.at(-1) as RuntimeThread};
  };
  return {runtime, dispatcher, timers, start};
}

describe('FunctionDispatcher without the thread execution port', () => {
  it('starts the script as a thread of its own and resolves on return', async () => {
    const {runtime, dispatcher, start} = setup();
    const {result, thread} = start('f', {x: 1});
    expect(runtime.startedScripts).toEqual(['fHat']);
    expect(dispatcher.matchHat('g', thread)).toBe(false);
    expect(dispatcher.matchHat('f', thread)).toBe(true);
    // A hat that no call started does not run.
    expect(dispatcher.matchHat('f', runtime.spawnThread())).toBe(false);
    expect(dispatcher.argumentsFor(thread)).toEqual({x: 1});
    dispatcher.returnFrom(thread, {ok: true});
    await expect(result).resolves.toEqual({ok: true});
    expect(dispatcher.pendingCount).toBe(0);
  });

  it('resolves null when the script ends without return', async () => {
    const {runtime, start} = setup();
    const {result, thread} = start('f');
    runtime.endThread(thread);
    runtime.step();
    await expect(result).resolves.toBeNull();
  });

  it('runs several calls of the same function at once', async () => {
    const {dispatcher, start} = setup();
    const first = start('f', 1);
    const second = start('f', 2);
    expect([first, second].map(({thread}) => dispatcher.argumentsFor(thread))).toEqual([1, 2]);
    dispatcher.returnFrom(second.thread, 'two');
    dispatcher.returnFrom(first.thread, 'one');
    await expect(Promise.all([first.result, second.result])).resolves.toEqual(['one', 'two']);
  });

  it('lets a function call itself, directly and through another one', async () => {
    const {dispatcher, start} = setup();
    const outer = start('f', 'outer');
    const middle = start('g', 'middle', outer.thread);
    const inner = start('f', 'inner', middle.thread);
    expect(dispatcher.argumentsFor(outer.thread)).toBe('outer');
    expect(dispatcher.argumentsFor(inner.thread)).toBe('inner');
    for (const {thread} of [inner, middle, outer]) dispatcher.returnFrom(thread, dispatcher.argumentsFor(thread));
    await expect(Promise.all([inner.result, middle.result, outer.result])).resolves.toEqual(['inner', 'middle', 'outer']);
  });

  it('leaves a call that nests too deep within a frame to the next one', async () => {
    const {runtime, dispatcher, start} = setup();
    let caller: RuntimeThread | undefined;
    for (let depth = 1; depth <= MAX_DEPTH_PER_FRAME; depth++) caller = start('f', depth, caller).thread;
    const deep = dispatcher.invokeNow({name: 'f', args: 'deep', caller, script: script('fHat')});
    expect(deep.state).toBe('pending');
    expect(runtime.threads).toHaveLength(MAX_DEPTH_PER_FRAME);
    runtime.step();
    expect(runtime.threads).toHaveLength(MAX_DEPTH_PER_FRAME + 1);
    const thread = runtime.threads.at(-1) as RuntimeThread;
    expect(dispatcher.argumentsFor(thread)).toBe('deep');
    // The count starts again, and calls that do not nest are not held back.
    for (let index = 0; index < 2 * MAX_DEPTH_PER_FRAME; index++) start('f', index, thread);
    dispatcher.returnFrom(thread, 'done');
    await expect((deep as {promise: Promise<unknown>}).promise).resolves.toBe('done');
  });

  it('does not start a waiting call once the project has stopped', async () => {
    const {runtime, dispatcher, start} = setup();
    let caller: RuntimeThread | undefined;
    for (let depth = 1; depth <= MAX_DEPTH_PER_FRAME; depth++) caller = start('f', depth, caller).thread;
    const deep = dispatcher.invokeNow({name: 'f', args: {}, caller, script: script('fHat')}) as {promise: Promise<unknown>};
    runtime.emit('PROJECT_STOP_ALL');
    runtime.step();
    await expect(deep.promise).rejects.toThrow('stopped');
    expect(runtime.threads).toHaveLength(MAX_DEPTH_PER_FRAME);
  });

  it('knows which threads run a function', () => {
    const {runtime, dispatcher, start} = setup();
    const {thread} = start('f');
    expect(dispatcher.runsFunction(thread)).toBe(true);
    expect(dispatcher.runsFunction(runtime.spawnThread())).toBe(false);
    expect(dispatcher.runsFunction(undefined)).toBe(false);
    dispatcher.returnFrom(thread, 1);
    expect(dispatcher.runsFunction(thread)).toBe(false);
  });

  it('has no time limit unless the host sets one', async () => {
    const unlimited = setup();
    unlimited.start('f');
    expect(unlimited.timers).toEqual([]);
    unlimited.dispatcher.cancelAll('done');

    const {dispatcher, timers, start} = setup(5);
    const first = start('f');
    expect(timers[0]?.ms).toBe(5);
    timers[0]?.callback();
    await expect(first.result).rejects.toThrow('timed out');
    const second = start('f');
    dispatcher.returnFrom(second.thread, 1);
    await second.result;
    expect(timers[1]?.cleared).toBe(true);
  });

  it('cancels everything when the project stops', async () => {
    const {runtime, dispatcher, start} = setup();
    const first = start('f');
    const second = start('f');
    runtime.emit('PROJECT_STOP_ALL');
    await expect(first.result).rejects.toThrow('stopped');
    await expect(second.result).rejects.toThrow('stopped');
    expect(dispatcher.pendingCount).toBe(0);
  });

  it('releases runtime listeners', async () => {
    const {dispatcher, start} = setup();
    const {result} = start('f');
    dispatcher.release();
    await expect(result).rejects.toThrow('released');
  });

  it('throws when argument blocks are used outside a function', () => {
    const {runtime, dispatcher} = setup();
    expect(() => dispatcher.argumentsFor(runtime.spawnThread())).toThrow('inside a running function');
    expect(() => dispatcher.returnFrom(undefined, 1)).toThrow('inside a running function');
  });
});

type Body = (thread: RuntimeThread) => 'done' | 'waiting';

/**
 * Gives the fake runtime a thread execution port. `bodies` stands in for the function scripts: runNow
 * calls the body of the script the thread was started at.
 */
function setupWithPort(bodies: Record<string, Body>, timeoutMs?: number) {
  const runtime = new FakeRuntime();
  const scripts = new Map<RuntimeThread, string>();
  const ran: string[] = [];
  const port = {
    version: 1,
    startScript: (blockId: string) => {
      if (!bodies[blockId]) throw new Error('Block is not the top of a script');
      const thread = runtime.spawnThread();
      scripts.set(thread, blockId);
      return thread;
    },
    runNow: (thread: RuntimeThread) => {
      const blockId = scripts.get(thread) as string;
      ran.push(blockId);
      const status = (bodies[blockId] as Body)(thread);
      if (status === 'done') runtime.endThread(thread);
      return status;
    }
  };
  Object.assign(runtime, {getThreadExecutionPort: () => port});
  return {...setup(timeoutMs, runtime), ran};
}

describe('FunctionDispatcher with the thread execution port', () => {
  it('runs the script inside the call and settles before returning', () => {
    let seenArgs: unknown;
    const {runtime, dispatcher, timers} = setupWithPort({
      fHat: (thread) => {
        expect(dispatcher.matchHat('f', thread)).toBe(true);
        expect(dispatcher.matchHat('g', thread)).toBe(false);
        seenArgs = dispatcher.argumentsFor(thread);
        dispatcher.returnFrom(thread, 42);
        return 'done';
      }
    });
    expect(dispatcher.runsSynchronously).toBe(true);
    expect(dispatcher.invokeNow({name: 'f', args: {x: 1}, script: script('fHat')})).toEqual({state: 'fulfilled', value: 42});
    expect(seenArgs).toEqual({x: 1});
    expect(runtime.startedScripts).toEqual([]);
    expect(timers).toEqual([]);
    expect(dispatcher.pendingCount).toBe(0);
  });

  it('settles with null when the script ends without return', () => {
    const {dispatcher} = setupWithPort({fHat: () => 'done'});
    expect(dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat')})).toEqual({state: 'fulfilled', value: null});
  });

  it('checks the return schema of a call that settles at once', () => {
    const {dispatcher} = setupWithPort({
      fHat: (thread) => {
        dispatcher.returnFrom(thread, 'text');
        return 'done';
      }
    });
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, returnSchema: {type: 'number'}, script: script('fHat')});
    expect(outcome.state).toBe('rejected');
    expect((outcome as {error: Error}).error.message).toContain('Invalid return value for f');
  });

  it('lets a function call itself', () => {
    const depths: number[] = [];
    const {dispatcher} = setupWithPort({
      fHat: (thread) => {
        const n = (dispatcher.argumentsFor(thread) as {n: number}).n;
        depths.push(n);
        if (n === 0) {
          dispatcher.returnFrom(thread, 0);
          return 'done';
        }
        const inner = dispatcher.invokeNow({name: 'f', args: {n: n - 1}, caller: thread, script: script('fHat')});
        dispatcher.returnFrom(thread, n + (inner as {value: number}).value);
        return 'done';
      }
    });
    expect(dispatcher.invokeNow({name: 'f', args: {n: 3}, script: script('fHat')})).toEqual({state: 'fulfilled', value: 6});
    expect(depths).toEqual([3, 2, 1, 0]);
  });

  it('does not run a function inside a caller that the interpreter runs', async () => {
    const {runtime, dispatcher, ran} = setupWithPort({
      fHat: (thread) => {
        dispatcher.returnFrom(thread, 1);
        return 'done';
      }
    });
    const caller = {...runtime.spawnThread('caller'), isCompiled: false};
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, caller, script: script('fHat')});
    expect(outcome.state).toBe('pending');
    expect(ran).toEqual([]);
    // The sequencer runs the script it was given.
    dispatcher.returnFrom(runtime.threads.at(-1), 1);
    await expect((outcome as {promise: Promise<unknown>}).promise).resolves.toBe(1);

    const compiled = {...caller, isCompiled: true};
    expect(dispatcher.invokeNow({name: 'f', args: {}, caller: compiled, script: script('fHat')}))
      .toEqual({state: 'fulfilled', value: 1});
  });

  it('leaves a function that runs frame by frame to the sequencer, whoever calls it', async () => {
    const {runtime, dispatcher, ran} = setupWithPort({fHat: () => 'done'});
    const caller = {...runtime.spawnThread('caller'), isCompiled: true};
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, caller, script: script('fHat'), runMode: 'frames'});
    expect(outcome.state).toBe('pending');
    expect(ran).toEqual([]);
    dispatcher.returnFrom(runtime.threads.at(-1), 1);
    await expect((outcome as {promise: Promise<unknown>}).promise).resolves.toBe(1);
  });

  it('hands a waiting script to the sequencer and settles when it returns', async () => {
    let waiting: RuntimeThread | undefined;
    const {dispatcher, timers} = setupWithPort({
      fHat: (thread) => {
        waiting = thread;
        return 'waiting';
      }
    }, 30_000);
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat')});
    expect(outcome.state).toBe('pending');
    expect(timers).toHaveLength(1);
    dispatcher.returnFrom(waiting, 'later');
    await expect((outcome as {promise: Promise<unknown>}).promise).resolves.toBe('later');
    expect(timers[0]?.cleared).toBe(true);
  });

  it('settles with null when a waiting script ends without return', async () => {
    let waiting: RuntimeThread | undefined;
    const {runtime, dispatcher} = setupWithPort({
      fHat: (thread) => {
        waiting = thread;
        return 'waiting';
      }
    });
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat')}) as {promise: Promise<unknown>};
    runtime.endThread(waiting as RuntimeThread);
    runtime.step();
    await expect(outcome.promise).resolves.toBeNull();
  });

  it('starts calls deeper than the synchronous limit without running them', () => {
    // Every call waits, so each one becomes the caller of the next and the chain grows by one.
    let caller: RuntimeThread | undefined;
    const {runtime, dispatcher, ran} = setupWithPort({
      fHat: (thread) => {
        caller = thread;
        return 'waiting';
      }
    });
    for (let depth = 1; depth <= MAX_SYNC_DEPTH; depth++) {
      expect(dispatcher.invokeNow({name: 'f', args: {}, caller, script: script('fHat')}).state).toBe('pending');
    }
    expect(ran).toHaveLength(MAX_SYNC_DEPTH);
    const deep: CallOutcome = dispatcher.invokeNow({name: 'f', args: {}, caller, script: script('fHat')});
    expect(deep.state).toBe('pending');
    expect(ran).toHaveLength(MAX_SYNC_DEPTH);
    runtime.step();
    expect(ran).toHaveLength(MAX_SYNC_DEPTH);
    expect(runtime.threads).toHaveLength(MAX_SYNC_DEPTH + 1);
    dispatcher.cancelAll('stopped');
  });

  it('reports a script that cannot be started', () => {
    const {dispatcher} = setupWithPort({});
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, script: script('gone')});
    expect(outcome.state).toBe('rejected');
    expect((outcome as {error: Error}).error.message).toBe('Block is not the top of a script');
    expect(dispatcher.pendingCount).toBe(0);
  });

  it('cancels waiting calls when the project stops', async () => {
    const {runtime, dispatcher} = setupWithPort({fHat: () => 'waiting'});
    const outcome = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat')}) as {promise: Promise<unknown>};
    runtime.emit('PROJECT_STOP_ALL');
    await expect(outcome.promise).rejects.toThrow('stopped');
    expect(dispatcher.pendingCount).toBe(0);
  });

  it('ignores a port of another version', () => {
    const runtime = new FakeRuntime();
    Object.assign(runtime, {getThreadExecutionPort: () => ({version: 2})});
    expect(setup(undefined, runtime).dispatcher.runsSynchronously).toBe(false);
  });
});

describe('helpers', () => {
  it('reads dotted argument paths', () => {
    const args = {city: 'Tokyo', items: [{name: 'a'}]};
    expect(readArgumentPath(args, 'city')).toBe('Tokyo');
    expect(readArgumentPath(args, 'items.0.name')).toBe('a');
    expect(readArgumentPath(args, 'missing.x')).toBeUndefined();
    expect(readArgumentPath(args, '')).toBe(args);
  });

  it('converts values for reporters', () => {
    expect(toScratchValue(undefined)).toBe('');
    expect(toScratchValue(3)).toBe(3);
    expect(toScratchValue({a: 1})).toBe('{"a":1}');
  });

  it('parses JSON or keeps text', () => {
    expect(parseJsonOrText('{"score":10}')).toEqual({score: 10});
    expect(parseJsonOrText('42')).toBe(42);
    expect(parseJsonOrText('hello')).toBe('hello');
    expect(parseJsonOrText('  ')).toBe('');
  });
});
