import type { RuntimeLike, RuntimeTarget, RuntimeThread } from './runtime-types.js';
import type { FunctionRunMode } from './function-registry.js';
import type { Captured } from './function-reference.js';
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
export type CallOutcome = {
    state: 'fulfilled';
    value: unknown;
} | {
    state: 'rejected';
    error: Error;
} | {
    state: 'pending';
    promise: Promise<unknown>;
};
/**
 * With this many calls on the JavaScript stack, one more starts in the next frame instead of inside the
 * calling block. The stack must not overflow: a compiled script can swallow the error and go on with a
 * wrong value.
 */
export declare const MAX_SYNC_DEPTH = 128;
/** Calls nested deeper than this within one frame start in the next one. */
export declare const MAX_DEPTH_PER_FRAME = 50;
/** How long functions go on after the calls they waited for, before the next frame, in ms. */
export declare const RESUME_TIME_MS = 20;
export declare function outcomeToPromise(outcome: CallOutcome): Promise<unknown>;
export declare class FunctionDispatcher {
    private readonly runtime;
    private readonly options;
    /** Calls that have not settled. Several may run the same function at once. */
    private readonly running;
    /** Calls whose script starts after this frame. */
    private nextFrame;
    private frame;
    private readonly byThread;
    private readonly port;
    /** Interpreted scripts whose calling block is on the JavaScript stack right now. */
    private interpretedCallers;
    /** Calls whose script is on the JavaScript stack right now. */
    private callsOnStack;
    /** Functions whose call has settled, waiting to go on. */
    private readonly resumable;
    private resuming;
    private readonly now;
    private readonly timeoutMs;
    private readonly setTimer;
    private readonly clearTimer;
    private readonly onAfterExecute;
    private readonly onStopAll;
    constructor(runtime: RuntimeLike, options?: FunctionDispatcherOptions);
    /** True when calls can run inside the calling block. */
    get runsSynchronously(): boolean;
    /** Whether the thread runs a function. */
    runsFunction(thread: RuntimeThread | undefined): boolean;
    /**
     * Starts a function and reports right away whether it already settled. With the port, a function that
     * does not wait settles before this returns, unless it runs `frames` or neither it nor its caller is
     * compiled.
     */
    invokeNow(request: InvokeRequest): CallOutcome;
    /** Hat predicate: true only for a script that a call started. The thread is bound before its hat runs. */
    matchHat(name: string, thread: RuntimeThread | undefined): boolean;
    argumentsFor(thread: RuntimeThread | undefined): unknown;
    /** What the running function kept from the script that made it, if anything. */
    capturedFor(thread: RuntimeThread | undefined): Captured | undefined;
    returnFrom(thread: RuntimeThread | undefined, value: unknown): void;
    /** The script that waits for the function that this thread runs. */
    callerOf(thread: RuntimeThread): RuntimeThread | undefined;
    /** Ends the script with an error, which its call reports. False when no call waits for it. */
    failFrom(thread: RuntimeThread, error: Error): boolean;
    /** Lets a function go on in this frame, which does so as soon as its thread is no longer waiting. */
    wake(thread: RuntimeThread): void;
    cancelAll(reason: string): void;
    private watchSignal;
    /** Stops a call with the calls that its function waits for. Those it only started go on. */
    private interrupt;
    /** A block threw. The sequencer would run it again in every frame, so the script is stopped. */
    private fail;
    /** The script is over, and no `return` has settled the call. */
    private endWithoutReturn;
    get pendingCount(): number;
    release(): void;
    private run;
    private startThread;
    /** Runs the thread now, or returns null and leaves it to the sequencer when running it now is unsafe. */
    private runInsideCall;
    private runOnStack;
    /** Lets the function that waited for this call go on, unless it is drawn frame by frame. */
    private wakeCaller;
    /**
     * Runs in microtasks, so never inside a block or the sequencer. A function that is not ready, or that the
     * time does not reach, is left to the sequencer, which goes on with it in the next frame.
     */
    private resumeCallers;
    private createInvocation;
    private armTimer;
    private afterStep;
    private settle;
    private settleWithValue;
}
/** Resolves a dotted path such as `items.0.name` inside parsed JSON arguments. */
export declare function readArgumentPath(args: unknown, path: string): unknown;
/** Converts a value for a Scratch reporter: objects and arrays become JSON text. */
export declare function toScratchValue(value: unknown): string | number | boolean;
/** Parses block text: JSON text becomes JSON, anything else stays a string. */
export declare function parseJsonOrText(text: string): unknown;
