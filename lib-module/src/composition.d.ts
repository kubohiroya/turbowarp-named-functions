import { type CallOutcome } from './function-dispatcher.js';
import { type FunctionDefinition, type FunctionScan, type FunctionTool, type ResolvedFunction } from './function-registry.js';
import { type Captured, type FunctionRef } from './function-reference.js';
import type { SchemaBlockOpcodes, SchemaScan } from './schema-builder.js';
import type { RuntimeLike, RuntimeTarget, RuntimeThread } from './runtime-types.js';
export type { FunctionDefinition, FunctionScan, FunctionScanOptions, FunctionRunMode, FunctionScope, FunctionTool, ResolvedFunction } from './function-registry.js';
export { FUNCTION_NAME_PATTERN, resolveFunction, sameSprite, scanFunctionDefinitions, toFunctionTools, upgradeLegacyRunModes, upgradeLegacyScopes, visibleFunctions } from './function-registry.js';
export type { Captured, FunctionRef } from './function-reference.js';
export { readFunctionRef, toFunctionRef } from './function-reference.js';
export type { SchemaBlockOpcodes, SchemaDefinition, SchemaReference, SchemaScan } from './schema-builder.js';
export { MAX_SCHEMA_REFERENCE_DEPTH, SCHEMA_NAME_PATTERN, SCHEMA_VERSION_PATTERN, parseSchemaReference, resolveSchemaReference, scanSchemaDefinitions } from './schema-builder.js';
export type { RuntimeLike, RuntimeThread, BlockUtilityLike, ThreadExecutionPort } from './runtime-types.js';
export { CallFailure, type CallProblem } from './call-result.js';
export type { CallOutcome } from './function-dispatcher.js';
export { MAX_SYNC_DEPTH } from './function-dispatcher.js';
export { parseJsonOrText, readArgumentPath, toScratchValue } from './function-dispatcher.js';
export { validateAgainstSchema, validateSchemaDefinition } from './schema-validator.js';
export interface PromiseRef {
    $promise: string;
}
export interface CallOptions {
    /**
     * Thread of the calling block. Its sprite decides which functions are visible: its own sprite
     * functions and every global one. Without it, only global functions are visible. It also links
     * nested calls.
     */
    caller?: RuntimeThread;
    /** The sprite, clone, or stage to call as when no script of it is running. Ignored with `caller`. */
    target?: RuntimeTarget;
    /** Refuse functions that are not exported as tools (for calls chosen by a model). */
    exportedOnly?: boolean;
    /** Told of the function's thread before any block of it runs. Not called for a function without blocks. */
    onThread?: (thread: RuntimeThread) => void;
    /** Stops the call, with the calls its function waits for. Other calls of the same function go on. */
    signal?: AbortSignal | undefined;
}
export interface NamedFunctionsOptions {
    runtime: RuntimeLike;
    /** Opcode of the consumer extension's `define function` hat, e.g. `myextension_defineFunction`. */
    functionHatOpcode: string;
    /** Opcode of a hat that keeps its definition in its mutation and shows its arguments as blocks, if any. */
    functionHatWithArgumentsOpcode?: string;
    /**
     * Opcode of a block that reports a function without a name, if any. Its input PARAMETERS lists the
     * arguments, as literal text, and its branch SUBSTACK is the script.
     */
    anonymousFunctionOpcode?: string;
    /**
     * Opcodes of the consumer extension's visual schema-builder blocks. When omitted, SCHEMA and
     * RETURNS accept JSON text only, exactly as before.
     */
    schemaBlockOpcodes?: SchemaBlockOpcodes;
    /**
     * Compiles a function the VM left to the interpreter, because the compiler is off, so that it can run
     * inside the calling block. Default true. Applies to functions that run `instant`.
     */
    compileFunctions?: boolean;
    /** Fails a call that has not settled after this long. Default: no limit; stopping the project ends it. */
    timeoutMs?: number;
    /**
     * Maximum concurrently running `start`ed calls; further starts wait for a slot. Default 8. A start from
     * inside a function takes no slot: the function may await it, and would then hold the slot it needs.
     */
    maxInFlight?: number;
    /** Settled promise results kept for `await`; the oldest settled ones are dropped first. Default 256. */
    maxRetainedPromises?: number;
    setTimer?: (callback: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
}
/**
 * Definitions are read from the project when it changes, not at each use. What `scan`, `schemas`, `tools`,
 * `visible`, and `resolve` return is a copy, so changing it has no effect here.
 */
export interface NamedFunctions {
    scan(): FunctionScan;
    /** `define schema` hats lowered to canonical JSON Schema. Empty without `schemaBlockOpcodes`. */
    schemas(): SchemaScan;
    /** Functions exported as tools, in OpenAI function-calling shape. Throws if any definition is invalid. */
    tools(): FunctionTool[];
    /** Whether a script running as `caller` can call `name`. Without a caller, global functions only. */
    isDefined(name: string, caller?: RuntimeTarget): boolean;
    /** Functions a script running as `caller` can call, sprite functions first. */
    visible(caller?: RuntimeTarget): FunctionDefinition[];
    /** The function a name, a function value, or its JSON text stands for, if `caller` can call it. */
    resolve(callee: string | FunctionRef, caller?: RuntimeTarget): ResolvedFunction | undefined;
    /** The value of a function that `caller` can call, to keep and call later. Throws for an unknown one. */
    reference(name: string, caller?: RuntimeTarget): FunctionRef;
    /**
     * The value of the function in an `anonymousFunctionOpcode` block of this sprite. Throws for a broken one.
     * `captured` is kept in the value, and `capturedFor` gives it back while the function runs.
     */
    anonymousReference(blockId: string, target: RuntimeTarget, captured?: Captured): FunctionRef;
    /**
     * Calls a function and waits for its result. The function is given by its name, or as a function value
     * or its JSON text. Arguments are an object, or a list in the order of the definition, and are always
     * validated against its schema. Rejects with a `CallFailure`, whose `code` tells what went wrong. The call stops
     * when the clone it is made for is deleted.
     */
    call(callee: string | FunctionRef, args: unknown, options?: CallOptions): Promise<unknown>;
    /**
     * Calls a function and reports at once whether it already settled. On the TurboWarp Plus VM, a
     * function that does not wait settles before this returns, so a block can report its result in
     * the same step. A function that runs `frames`, or that cannot be compiled and is called from the
     * interpreter, settles later.
     */
    callNow(callee: string | FunctionRef, args: unknown, options?: CallOptions): CallOutcome;
    /** True when functions may recurse and calls can run inside the calling block (TurboWarp Plus VM). */
    readonly runsSynchronously: boolean;
    /** Starts a function and returns a reference to await later. */
    start(callee: string | FunctionRef, args: unknown, options?: CallOptions): PromiseRef;
    /** A reference to await a promise made elsewhere, kept and dropped like that of a started call. */
    adopt(promise: Promise<unknown>): PromiseRef;
    await(ref: unknown): Promise<unknown>;
    /** Waits for every reference; failed ones become `{"$error": message}` in place. */
    awaitAll(refs: unknown): Promise<unknown[]>;
    isSettled(ref: unknown): boolean;
    /** Call from the `define function` hat predicate. */
    matchHat(name: string, thread: RuntimeThread | undefined): boolean;
    argumentsFor(thread: RuntimeThread | undefined): unknown;
    /** What the running function kept from the script that made it. */
    capturedFor(thread: RuntimeThread | undefined): Captured | undefined;
    returnFrom(thread: RuntimeThread | undefined, value: unknown): void;
    /** The script that waits for the function that this thread runs. */
    callerOf(thread: RuntimeThread): RuntimeThread | undefined;
    /** Ends a script with an error, which its call reports. False when no call waits for it. */
    failFrom(thread: RuntimeThread, error: Error): boolean;
    /** Lets a function whose thread is about to stop waiting go on in this frame. */
    wake(thread: RuntimeThread): void;
    cancelAll(reason: string): void;
    release(): void;
}
export declare function createNamedFunctions(options: NamedFunctionsOptions): NamedFunctions;
