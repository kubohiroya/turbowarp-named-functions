import type {RuntimeLike, RuntimeTarget, RuntimeThread, ThreadExecutionPort} from './runtime-types.js';
import type {FunctionRunMode} from './function-registry.js';
import type {Captured} from './function-reference.js';
import {CallFailure} from './call-result.js';
import {validateAgainstSchema} from './schema-validator.js';
import {mustInterpret} from './watched-blocks-port.js';

/**
 * Runs `define function` hats as named functions.
 *
 * With the thread execution port of the TurboWarp Plus VM, a call starts the function's own script
 * directly and runs it to completion inside the calling block, like a custom block that runs without
 * screen refresh. A function may call itself. The script returns to the sequencer only when it waits
 * (for a promise or a timer) or when `MAX_SYNC_DEPTH` calls are on the JavaScript stack; the call then
 * settles later. The sequencer starts such a script in the next frame, with the stack empty again.
 *
 * Every function up to a call that settles later waits for it. When it settles, they go on one after the
 * other in the same frame, for as long as `RESUME_TIME_MS`. Leaving each to the sequencer would take a
 * frame for each level of a deep recursion.
 *
 * The interpreter keeps the inputs it has evaluated in one object per block, shared by every thread. An
 * interpreted function that ran inside a call from an interpreted script, direct or through other
 * functions, could reach the same block again and overwrite the inputs the caller still needs. Compiled
 * code keeps its values to itself, so the function is compiled when the project's compiler is off. When
 * that fails, the call settles later: while a script waits for a promise, the VM keeps its inputs on its
 * thread.
 *
 * A function that runs `frames` is always left to the sequencer, so the stage is redrawn as it goes.
 *
 * Without the port (stock TurboWarp), a call starts the function's script as a thread of its own, which the
 * sequencer runs from the next frame. The result is the same, recursion included; each call takes a frame.
 *
 * The sequencer also runs, within a frame, the threads added during it. A function that never stops calling
 * itself would therefore keep one frame going for ever, with no stop button. So calls that nest deeper than
 * `MAX_DEPTH_PER_FRAME` within a frame start their script in the next one.
 *
 * A call has no time limit unless the host sets one. A function that never returns is stopped as any other
 * script is: with the stop button.
 */

export interface FunctionDispatcherOptions {
  /** Compile a function that the VM left to the interpreter. Default true. */
  compileFunctions?: boolean;
  /** Fails a call that has not settled after this long. Default: no limit. */
  timeoutMs?: number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** The time in ms. */
  now?: () => number;
}

/** Where a function's `define function` script is. */
export interface FunctionScript {
  target: RuntimeTarget;
  blockId: string;
}

export interface InvokeRequest {
  name: string;
  args: unknown;
  /** What the function kept from the script that made it. */
  captured?: Captured | undefined;
  /** Thread of the calling block, if any. */
  caller?: RuntimeThread | undefined;
  returnSchema?: unknown;
  /** What is wrong with a returned value that the schema alone cannot tell. */
  checkReturn?: ((value: unknown) => string[]) | undefined;
  script: FunctionScript;
  /** The function has no hat, and `script` is where its blocks start. */
  anonymous?: boolean | undefined;
  /** Default `instant`. */
  runMode?: FunctionRunMode | undefined;
  /** Told of the function's thread before any block of it runs. */
  onThread?: ((thread: RuntimeThread) => void) | undefined;
  /** The script of `caller` goes on without the result. */
  background?: boolean | undefined;
  /** The sprite, clone or stage that the call is for. The call stops when it is gone. */
  owner?: RuntimeTarget | undefined;
  /** Stops the call. */
  signal?: AbortSignal | undefined;
}

/** A call that settled while it was made, or the promise of one that settles later. */
export type CallOutcome =
  | {state: 'fulfilled'; value: unknown}
  | {state: 'rejected'; error: Error}
  | {state: 'pending'; promise: Promise<unknown>};

interface Invocation {
  name: string;
  args: unknown;
  captured: Captured | undefined;
  returnSchema?: unknown;
  checkReturn?: (value: unknown) => string[];
  /** Thread of the calling block, once the call is left to settle later. */
  waitingCaller: RuntimeThread | undefined;
  /** Thread of the calling block, when its script does not go on without the result. */
  blockedCaller: RuntimeThread | undefined;
  owner: RuntimeTarget | undefined;
  signal: AbortSignal | undefined;
  onAbort: (() => void) | undefined;
  runMode: FunctionRunMode;
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  thread: RuntimeThread | null;
  /** The frame the call was made in, and how many calls led to it within that frame. */
  frame: number;
  depthInFrame: number;
  timer: unknown;
  settled: boolean;
  outcome: CallOutcome | null;
}

/**
 * With this many calls on the JavaScript stack, one more starts in the next frame instead of inside the
 * calling block. The stack must not overflow: a compiled script can swallow the error and go on with a
 * wrong value.
 */
export const MAX_SYNC_DEPTH = 128;

/** Calls nested deeper than this within one frame start in the next one. */
export const MAX_DEPTH_PER_FRAME = 50;

/** How long functions go on after the calls they waited for, before the next frame, in ms. */
export const RESUME_TIME_MS = 20;

/** `Thread.STATUS_RUNNING` of the VM. */
const RUNNING = 0;

/** The VM sees a settled promise after a few microtasks: one for each promise that wraps the first. */
const MICROTASKS_TO_WAKE = 10;

export function outcomeToPromise(outcome: CallOutcome): Promise<unknown> {
  if (outcome.state === 'fulfilled') return Promise.resolve(outcome.value);
  if (outcome.state === 'rejected') return Promise.reject(outcome.error);
  return outcome.promise;
}

export class FunctionDispatcher {
  /** Calls that have not settled. Several may run the same function at once. */
  private readonly running = new Set<Invocation>();
  /** Calls whose script starts after this frame. */
  private nextFrame: Array<{invocation: Invocation; request: InvokeRequest}> = [];
  private frame = 0;
  private readonly byThread = new Map<RuntimeThread, Invocation>();
  private readonly port: ThreadExecutionPort | null;
  /** Interpreted scripts whose calling block is on the JavaScript stack right now. */
  private interpretedCallers = 0;
  /** Calls whose script is on the JavaScript stack right now. */
  private callsOnStack = 0;
  /** Functions whose call has settled, waiting to go on. */
  private readonly resumable: RuntimeThread[] = [];
  private resuming = false;
  private readonly now: () => number;
  private readonly timeoutMs: number | undefined;
  private readonly setTimer: (callback: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly onAfterExecute = () => this.afterStep();
  private readonly onStopAll = () => this.cancelAll('The project was stopped.');

  public constructor(
    private readonly runtime: RuntimeLike,
    private readonly options: FunctionDispatcherOptions = {}
  ) {
    this.timeoutMs = options.timeoutMs;
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.now = options.now ?? (() => performance.now());
    const port = runtime.getThreadExecutionPort?.();
    this.port = port?.version === 1 ? port : null;
    runtime.on('AFTER_EXECUTE', this.onAfterExecute);
    runtime.on('PROJECT_STOP_ALL', this.onStopAll);
  }

  /** True when calls can run inside the calling block. */
  public get runsSynchronously(): boolean {
    return this.port !== null;
  }

  /** Whether the thread runs a function. */
  public runsFunction(thread: RuntimeThread | undefined): boolean {
    return thread !== undefined && this.byThread.has(thread);
  }

  /**
   * Starts a function and reports right away whether it already settled. With the port, a function that
   * does not wait settles before this returns, unless it runs `frames` or neither it nor its caller is
   * compiled.
   */
  public invokeNow(request: InvokeRequest): CallOutcome {
    const {caller} = request;
    const outer = caller && this.byThread.get(caller);
    const depthInFrame = outer?.frame === this.frame ? outer.depthInFrame + 1 : 1;
    const invocation = this.createInvocation(request, depthInFrame);
    // A call that settles now is reported through the returned outcome, not the promise.
    invocation.promise.catch(() => undefined);
    this.running.add(invocation);
    this.watchSignal(invocation);
    const runsInsideCall = this.port !== null && request.runMode !== 'frames' && this.callsOnStack < MAX_SYNC_DEPTH;
    if (!runsInsideCall && depthInFrame > MAX_DEPTH_PER_FRAME) this.nextFrame.push({invocation, request});
    else this.run(invocation, request, runsInsideCall);
    if (invocation.outcome) return invocation.outcome;
    this.armTimer(invocation);
    invocation.waitingCaller = caller;
    return {state: 'pending', promise: invocation.promise};
  }

  /** Hat predicate: true only for a script that a call started. The thread is bound before its hat runs. */
  public matchHat(name: string, thread: RuntimeThread | undefined): boolean {
    return thread !== undefined && this.byThread.get(thread)?.name === name.trim();
  }

  public argumentsFor(thread: RuntimeThread | undefined): unknown {
    const invocation = thread ? this.byThread.get(thread) : undefined;
    if (!invocation) throw new Error('This block can only be used inside a running function.');
    return invocation.args;
  }

  /** What the running function kept from the script that made it, if anything. */
  public capturedFor(thread: RuntimeThread | undefined): Captured | undefined {
    return thread && this.byThread.get(thread)?.captured;
  }

  public returnFrom(thread: RuntimeThread | undefined, value: unknown): void {
    const invocation = thread ? this.byThread.get(thread) : undefined;
    if (!invocation) throw new Error('return can only be used inside a running function.');
    this.settleWithValue(invocation, value);
  }

  /** The script that waits for the function that this thread runs. */
  public callerOf(thread: RuntimeThread): RuntimeThread | undefined {
    return this.byThread.get(thread)?.blockedCaller;
  }

  /** Ends the script with an error, which its call reports. False when no call waits for it. */
  public failFrom(thread: RuntimeThread, error: Error): boolean {
    const invocation = this.byThread.get(thread);
    if (invocation) this.settle(invocation, error);
    if (!thread.isKilled) this.runtime._stopThread?.(thread);
    return invocation !== undefined;
  }

  /** Lets a function go on in this frame, which does so as soon as its thread is no longer waiting. */
  public wake(thread: RuntimeThread): void {
    this.wakeCaller(thread);
  }

  public cancelAll(reason: string): void {
    this.nextFrame = [];
    for (const invocation of [...this.running]) this.settle(invocation, new CallFailure('CANCELLED', reason));
  }

  private watchSignal(invocation: Invocation): void {
    const {signal} = invocation;
    if (!signal) return;
    invocation.onAbort = () => this.interrupt(invocation);
    signal.addEventListener('abort', invocation.onAbort);
  }

  /** Stops a call with the calls that its function waits for. Those it only started go on. */
  private interrupt(invocation: Invocation, reason = stopped(invocation)): void {
    this.settle(invocation, reason);
    const stack = invocation.thread ? [invocation.thread] : [];
    if (stack.length === 0) return;
    // A deep recursion waits in many calls, so they are looked up by their caller.
    const waiting = new Map<RuntimeThread, Invocation[]>();
    for (const other of this.running) {
      if (!other.blockedCaller) continue;
      const calls = waiting.get(other.blockedCaller);
      if (calls) calls.push(other);
      else waiting.set(other.blockedCaller, [other]);
    }
    for (let thread = stack.pop(); thread; thread = stack.pop()) {
      if (!thread.isKilled) this.runtime._stopThread?.(thread);
      for (const other of waiting.get(thread) ?? []) {
        this.settle(other, stopped(other));
        if (other.thread) stack.push(other.thread);
      }
    }
  }

  /** A block threw. The sequencer would run it again in every frame, so the script is stopped. */
  private fail(invocation: Invocation, error: unknown): void {
    // The error can be that of another call, whose code says nothing about this one.
    const message = error instanceof Error ? error.message : String(error);
    this.interrupt(invocation, new CallFailure('CALL_FAILED', message, {cause: error}));
  }

  /** The script is over, and no `return` has settled the call. */
  private endWithoutReturn(invocation: Invocation): void {
    const {thread} = invocation;
    // The interpreter also ends a script whose blocks were deleted.
    const isDeleted = () => thread?.target && thread.topBlock !== undefined && !thread.target.blocks._blocks[thread.topBlock];
    // `stop other scripts` in a function that this one waits for stops this one. That function goes on.
    if (thread?.isKilled || isDeleted()) this.settle(invocation, stopped(invocation));
    else this.settleWithValue(invocation, null);
  }

  public get pendingCount(): number {
    return this.running.size;
  }

  public release(): void {
    this.cancelAll('Named functions were released.');
    this.runtime.off?.('AFTER_EXECUTE', this.onAfterExecute);
    this.runtime.off?.('PROJECT_STOP_ALL', this.onStopAll);
  }

  private run(invocation: Invocation, request: InvokeRequest, insideCall: boolean): void {
    try {
      const thread = this.startThread(this.port, request.script, request.anonymous === true);
      invocation.thread = thread;
      this.byThread.set(thread, invocation);
      request.onThread?.(thread);
      if (this.port && insideCall && this.runInsideCall(this.port, thread, request.caller) === 'done') {
        this.endWithoutReturn(invocation);
      }
    } catch (error) {
      this.fail(invocation, error);
    }
  }

  private startThread(port: ThreadExecutionPort | null, {blockId, target}: FunctionScript, anonymous: boolean): RuntimeThread {
    if (port && !anonymous) return port.startScript(blockId, target);
    const thread = this.runtime._pushThread?.(blockId, target);
    if (!thread) throw new Error('This runtime cannot run a function.');
    return thread;
  }

  /** Runs the thread now, or returns null and leaves it to the sequencer when running it now is unsafe. */
  private runInsideCall(
    port: ThreadExecutionPort,
    thread: RuntimeThread,
    caller: RuntimeThread | undefined
  ): ReturnType<ThreadExecutionPort['runNow']> | null {
    if (this.options.compileFunctions !== false && thread.isCompiled === false && !thread.triedToCompile &&
      !mustInterpret(this.runtime, thread)) {
      // The VM reports a script it cannot compile, and remembers it until the script changes.
      thread.tryCompile?.();
    }
    const interpretedCaller = caller?.isCompiled === false;
    if (thread.isCompiled !== true && (interpretedCaller || this.interpretedCallers > 0)) return null;
    return this.runOnStack(port, thread, interpretedCaller);
  }

  private runOnStack(port: ThreadExecutionPort, thread: RuntimeThread, interpretedCaller: boolean): ReturnType<ThreadExecutionPort['runNow']> {
    this.callsOnStack += 1;
    if (interpretedCaller) this.interpretedCallers += 1;
    try {
      return port.runNow(thread);
    } finally {
      this.callsOnStack -= 1;
      if (interpretedCaller) this.interpretedCallers -= 1;
    }
  }

  /** Lets the function that waited for this call go on, unless it is drawn frame by frame. */
  private wakeCaller(waitingCaller: RuntimeThread | undefined): void {
    if (!this.port || !waitingCaller || this.byThread.get(waitingCaller)?.runMode !== 'instant') return;
    // A block of another extension can make a call and go on without waiting for it.
    if (waitingCaller.status === RUNNING) return;
    this.resumable.push(waitingCaller);
    if (!this.resuming) void this.resumeCallers(this.port);
  }

  /**
   * Runs in microtasks, so never inside a block or the sequencer. A function that is not ready, or that the
   * time does not reach, is left to the sequencer, which goes on with it in the next frame.
   */
  private async resumeCallers(port: ThreadExecutionPort): Promise<void> {
    this.resuming = true;
    const start = this.now();
    for (let thread = this.resumable.shift(); thread; thread = this.resumable.shift()) {
      for (let i = 0; i < MICROTASKS_TO_WAKE && thread.status !== RUNNING; i++) await Promise.resolve();
      // A stopped project has no invocation left for the thread.
      const invocation = this.byThread.get(thread);
      if (!invocation || thread.status !== RUNNING || !this.runtime.threads.includes(thread) ||
        this.runtime.blockExecutionObserver?.paused || this.now() - start >= RESUME_TIME_MS) continue;
      try {
        if (this.runOnStack(port, thread, false) === 'done') this.endWithoutReturn(invocation);
      } catch (error) {
        this.fail(invocation, error);
      }
    }
    this.resuming = false;
  }

  private createInvocation(request: InvokeRequest, depthInFrame: number): Invocation {
    let resolve: (value: unknown) => void = () => undefined;
    let reject: (error: Error) => void = () => undefined;
    const promise = new Promise<unknown>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return {
      name: request.name,
      args: request.args,
      captured: request.captured,
      ...(request.returnSchema === undefined ? {} : {returnSchema: request.returnSchema}),
      ...(request.checkReturn ? {checkReturn: request.checkReturn} : {}),
      waitingCaller: undefined,
      blockedCaller: request.background ? undefined : request.caller,
      owner: request.background ? undefined : request.owner,
      signal: request.signal,
      onAbort: undefined,
      runMode: request.runMode ?? 'instant',
      promise,
      resolve,
      reject,
      thread: null,
      frame: this.frame,
      depthInFrame,
      timer: null,
      settled: false,
      outcome: null
    };
  }

  private armTimer(invocation: Invocation): void {
    if (this.timeoutMs === undefined) return;
    invocation.timer = this.setTimer(
      () => this.interrupt(invocation, new CallFailure('TIMEOUT', `Function ${invocation.name} timed out.`)),
      this.timeoutMs
    );
  }

  private afterStep(): void {
    this.frame += 1;
    if (this.running.size === 0) return;
    const alive = new Set(this.runtime.threads);
    let targets: Set<RuntimeTarget> | undefined;
    for (const invocation of [...this.running]) {
      const {owner, settled, thread} = invocation;
      // One before it can have taken it along.
      if (settled) continue;
      if (owner && !(targets ??= new Set(this.runtime.targets)).has(owner)) this.interrupt(invocation);
      else if (thread && !alive.has(thread)) this.endWithoutReturn(invocation);
    }
    const waiting = this.nextFrame;
    this.nextFrame = [];
    for (const {invocation, request} of waiting) {
      if (invocation.settled) continue;
      invocation.frame = this.frame;
      invocation.depthInFrame = 1;
      this.run(invocation, request, false);
    }
  }

  private settle(invocation: Invocation, error: Error | null, value?: unknown): void {
    if (invocation.settled) return;
    invocation.settled = true;
    if (invocation.timer !== null) this.clearTimer(invocation.timer);
    if (invocation.onAbort) invocation.signal?.removeEventListener('abort', invocation.onAbort);
    this.running.delete(invocation);
    if (invocation.thread) this.byThread.delete(invocation.thread);
    if (error) {
      invocation.outcome = {state: 'rejected', error};
      invocation.reject(error);
    } else {
      invocation.outcome = {state: 'fulfilled', value};
      invocation.resolve(value);
    }
    this.wakeCaller(invocation.waitingCaller);
  }

  private settleWithValue(invocation: Invocation, value: unknown): void {
    if (invocation.returnSchema !== undefined) {
      const errors = validateAgainstSchema(value, invocation.returnSchema);
      if (errors.length === 0) errors.push(...(invocation.checkReturn?.(value) ?? []));
      if (errors.length > 0) {
        this.settle(invocation, new CallFailure('INVALID_RETURN', `Invalid return value for ${invocation.name}: ${errors.join('; ')}`));
        return;
      }
    }
    this.settle(invocation, null, value);
  }
}

const stopped = ({name}: Invocation) => new CallFailure('CANCELLED', `Function ${name} was stopped.`);

/** Resolves a dotted path such as `items.0.name` inside parsed JSON arguments. */
export function readArgumentPath(args: unknown, path: string): unknown {
  const trimmed = path.trim();
  if (trimmed.length === 0) return args;
  let current: unknown = args;
  for (const segment of trimmed.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** Converts a value for a Scratch reporter: objects and arrays become JSON text. */
export function toScratchValue(value: unknown): string | number | boolean {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return JSON.stringify(value);
}

/** Parses block text: JSON text becomes JSON, anything else stays a string. */
export function parseJsonOrText(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return text;
  }
}
