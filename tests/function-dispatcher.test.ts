import {describe, expect, it, vi} from 'vitest';
import {
  FunctionDispatcher,
  MAX_DEPTH_PER_FRAME,
  MAX_SYNC_DEPTH,
  parseJsonOrText,
  readArgumentPath,
  toScratchValue
} from '../src/function-dispatcher.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import type {RuntimeTarget, RuntimeThread} from '../src/runtime-types.js';

const target = {blocks: {_blocks: {fHat: {}}}} as unknown as RuntimeTarget;
const script = (blockId: string) => ({target, blockId});

function setup(timeoutMs?: number, runtime = new FakeRuntime(), now?: () => number) {
  const timers: Array<{callback: () => void; ms: number; cleared: boolean}> = [];
  const dispatcher = new FunctionDispatcher(runtime, {
    ...(timeoutMs === undefined ? {} : {timeoutMs}),
    ...(now ? {now} : {}),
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

  it('stops a deep recursion with the call that began it, and not what it only started', async () => {
    const {runtime, dispatcher, start} = setup();
    const stop = vi.fn((thread: RuntimeThread) => void (thread.isKilled = true));
    Object.assign(runtime, {_stopThread: stop});
    const control = new AbortController();
    const first = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat'), signal: control.signal});
    const results = [(first as {promise: Promise<unknown>}).promise];
    let caller = runtime.threads.at(-1)!;
    const beside = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat'), caller, background: true});
    const aside = runtime.threads.at(-1)!;
    for (let depth = 1; depth < 5000; depth++) {
      if (depth % 40 === 0) runtime.step();
      const {result, thread} = start('f', {}, caller);
      results.push(result);
      caller = thread;
    }
    const outcomes = Promise.allSettled(results);
    control.abort();
    expect((await outcomes).every((outcome) => outcome.status === 'rejected' && (outcome.reason as {code: string}).code === 'CANCELLED')).toBe(true);
    expect([stop.mock.calls.length, dispatcher.pendingCount]).toEqual([5000, 1]);
    dispatcher.returnFrom(aside, 1);
    await expect((beside as {promise: Promise<unknown>}).promise).resolves.toBe(1);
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
function setupWithPort(bodies: Record<string, Body>, timeoutMs?: number, now?: () => number) {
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
  return {...setup(timeoutMs, runtime, now), ran, port};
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

  /** `sum(n)` as the VM runs it: a script that waits for a promise is run again once the promise has settled. */
  function setupSum(now?: () => number) {
    const waits = new Map<RuntimeThread, number>();
    let onStack = 0;
    let deepest = 0;
    const made = setupWithPort({
      sumHat: (thread) => {
        onStack += 1;
        deepest = Math.max(deepest, onStack);
        try {
          const {n} = made.dispatcher.argumentsFor(thread) as {n: number};
          let rest = waits.get(thread);
          if (n > 0 && rest === undefined) {
            const outcome = made.dispatcher.invokeNow({name: 'sum', args: {n: n - 1}, caller: thread, script: script('sumHat')});
            if (outcome.state === 'pending') {
              thread.status = 1;
              void outcome.promise.then((value) => {
                waits.set(thread, value as number);
                thread.status = 0;
              }, () => undefined);
              return 'waiting';
            }
            rest = (outcome as {value: number}).value;
          }
          made.dispatcher.returnFrom(thread, n + (rest ?? 0));
          return 'done';
        } finally {
          onStack -= 1;
        }
      }
    }, undefined, now);
    const sum = (n: number) => made.dispatcher.invokeNow({name: 'sum', args: {n}, script: script('sumHat')});
    /** One frame of the sequencer: runs every script that is ready, then what follows in microtasks. */
    const frame = async () => {
      for (const thread of [...made.runtime.threads]) if ((thread.status ?? 0) === 0) made.port.runNow(thread);
      made.runtime.step();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return {...made, sum, frame, deepest: () => deepest};
  }

  it('starts a call in the next frame when too many are on the stack, and then nests again', async () => {
    const {ran, sum, frame, deepest, dispatcher} = setupSum();
    const outcome = sum(3 * MAX_SYNC_DEPTH);
    expect(outcome.state).toBe('pending');
    expect(ran).toHaveLength(MAX_SYNC_DEPTH);
    await frame();
    expect(ran).toHaveLength(MAX_SYNC_DEPTH);
    await frame();
    // The script the sequencer runs, and the calls inside it.
    expect(ran).toHaveLength(2 * MAX_SYNC_DEPTH + 1);
    expect(deepest()).toBeLessThanOrEqual(MAX_SYNC_DEPTH + 1);
    dispatcher.cancelAll('stopped');
    await expect((outcome as {promise: Promise<unknown>}).promise).rejects.toThrow('stopped');
  });

  it('lets all the functions that waited for a call go on in the same frame', async () => {
    const {sum, frame, dispatcher, runtime} = setupSum(() => 0);
    const n = MAX_SYNC_DEPTH + 10;
    const outcome = sum(n) as {promise: Promise<unknown>};
    await frame();
    expect(dispatcher.pendingCount).toBe(MAX_SYNC_DEPTH + 1);
    await frame();
    expect(dispatcher.pendingCount).toBe(0);
    await expect(outcome.promise).resolves.toBe(n * (n + 1) / 2);
    expect(runtime.threads).toHaveLength(0);
  });

  it('leaves the functions that the time does not reach to the next frame', async () => {
    let time = 0;
    const {sum, frame, dispatcher} = setupSum(() => time++);
    const n = MAX_SYNC_DEPTH + 10;
    const outcome = sum(n) as {promise: Promise<unknown>};
    await frame();
    await frame();
    const left = dispatcher.pendingCount;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(MAX_SYNC_DEPTH);
    await frame();
    expect(dispatcher.pendingCount).toBeLessThan(left);
    for (let i = 0; i < 20 && dispatcher.pendingCount > 0; i++) await frame();
    await expect(outcome.promise).resolves.toBe(n * (n + 1) / 2);
  });

  it('leaves a function alone that did not wait for its call', async () => {
    const {dispatcher, ran, runtime} = setupWithPort({fHat: () => 'waiting', gHat: () => 'waiting'});
    const outer = dispatcher.invokeNow({name: 'f', args: {}, script: script('fHat')}) as {promise: Promise<unknown>};
    const caller = runtime.threads.at(-1) as RuntimeThread;
    caller.status = 0;
    dispatcher.invokeNow({name: 'g', args: {}, caller, script: script('gHat')});
    dispatcher.returnFrom(runtime.threads.at(-1), 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ran).toEqual(['fHat', 'gHat']);
    dispatcher.returnFrom(caller, 2);
    await expect(outer.promise).resolves.toBe(2);
  });

  it('does not go on while a debugger has paused the project', async () => {
    const {sum, frame, dispatcher, runtime} = setupSum(() => 0);
    const outcome = sum(MAX_SYNC_DEPTH + 10) as {promise: Promise<unknown>};
    await frame();
    Object.assign(runtime, {blockExecutionObserver: {paused: true}});
    await frame();
    expect(dispatcher.pendingCount).toBe(MAX_SYNC_DEPTH);
    dispatcher.cancelAll('stopped');
    await expect(outcome.promise).rejects.toThrow('stopped');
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
