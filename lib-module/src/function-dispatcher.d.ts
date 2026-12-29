import type { RuntimeLike, RuntimeTarget, RuntimeThread } from './runtime-types.js';
import type { FunctionRunMode } from './function-registry.js';
/**
 * Runs `define function` hats as named functions.
 *
 * With the thread execution port of the TurboWarp Plus VM, a call starts the function's own script
 * directly and runs it to completion inside the calling block, like a custom block that runs without
 * screen refresh. A function may call itself. The script returns to the sequencer only when it waits
 * (for a promise or a timer) or when calls nest deeper than `MAX_SYNC_DEPTH`; the call then settles
 * later. Beyond that depth calls keep working, one frame at a time.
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
 * Without the port (stock TurboWarp), a call starts every `define function` hat; the hat predicate lets
 * only the script whose NAME matches the invocation being started continue, and binds that thread to
 * the invocation. Extension hats are not restarted while running, so calls to the same name are queued
 * and run one at a time. The next invocation is started only between steps (or directly from outside a
 * step). Inside a step, the hats that failed their predicate and the script that just returned still
 * count as running threads, so starting hats there would silently skip them.
 *
 * A function without a name has no hat: its script is inside a block. It always starts as a thread of its
 * own, so without the port it only runs later, and nothing is queued.
 *
 * Each invocation records the chain of function names that led to it. Without the port, calling a name
 * that is already in the chain would wait for itself in the per-name queue, so it fails immediately as
 * reentrant.
 */
export interface FunctionDispatcherOptions {
    hatOpcodes: readonly string[];
    /** Names that have a `define function` hat. Used to fail fast on unknown names. */
    knownNames: () => Pick<ReadonlySet<string>, 'has'>;
    /** Compile a function that the VM left to the interpreter. Default true. */
    compileFunctions?: boolean;
    timeoutMs?: number;
    setTimer?: (callback: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
}
/** Where a function's `define function` script is. Needed to run it through the port. */
export interface FunctionScript {
    target: RuntimeTarget;
    blockId: string;
}
export interface InvokeRequest {
    name: string;
    args: unknown;
    /** Thread of the calling block, if any. */
    caller?: RuntimeThread | undefined;
    returnSchema?: unknown;
    /** What is wrong with a returned value that the schema alone cannot tell. */
    checkReturn?: ((value: unknown) => string[]) | undefined;
    script?: FunctionScript | undefined;
    /** The function has no hat, and `script` is where its blocks start. */
    anonymous?: boolean | undefined;
    /** Default `instant`. */
    runMode?: FunctionRunMode | undefined;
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
export declare const DEFAULT_FUNCTION_TIMEOUT_MS = 30000;
/**
 * Calls nested deeper than this run on later frames instead of inside the calling block, so deep
 * recursion cannot overflow the JavaScript stack.
 */
export declare const MAX_SYNC_DEPTH = 128;
export declare function outcomeToPromise(outcome: CallOutcome): Promise<unknown>;
export declare class FunctionDispatcher {
    private readonly runtime;
    private readonly options;
    private readonly queue;
    private readonly running;
    /** Invocations started through the port. Several may run the same function at once. */
    private readonly direct;
    private readonly byThread;
    private readonly port;
    /** Interpreted scripts whose calling block is on the JavaScript stack right now. */
    private interpretedCallers;
    private starting;
    private step;
    private readonly timeoutMs;
    private readonly setTimer;
    private readonly clearTimer;
    private readonly onAfterExecute;
    private readonly onStopAll;
    constructor(runtime: RuntimeLike, options: FunctionDispatcherOptions);
    /** True when calls can run inside the calling block. Any function may then recurse. */
    get runsSynchronously(): boolean;
    /**
     * Starts a named function. `caller` is the thread of the block making the call, if any; it is used
     * to detect reentrant calls.
     */
    invoke(name: string, args: unknown, caller?: RuntimeThread, returnSchema?: unknown): Promise<unknown>;
    /**
     * Starts a named function and reports right away whether it already settled. With the port and a
     * `script`, a function that does not wait settles before this returns, unless it runs `frames` or
     * neither it nor its caller is compiled.
     */
    invokeNow(request: InvokeRequest): CallOutcome;
    /** Hat predicate: true only for the script that should run the invocation being started. */
    matchHat(name: string, thread: RuntimeThread | undefined): boolean;
    argumentsFor(thread: RuntimeThread | undefined): unknown;
    returnFrom(thread: RuntimeThread | undefined, value: unknown): void;
    cancelAll(reason: string): void;
    get pendingCount(): number;
    release(): void;
    private runDirect;
    private startThread;
    /** Runs the thread now, or returns null and leaves it to the sequencer when running it now is unsafe. */
    private runInsideCall;
    private createInvocation;
    private armTimer;
    private pump;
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
