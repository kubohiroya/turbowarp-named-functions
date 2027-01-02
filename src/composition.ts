/**
 * Composition API: named functions without TurboWarp block definitions.
 *
 * A consumer extension owns its `define function` hat (and its opcode) and forwards the hat
 * predicate and the argument/return blocks here. Importing this module does not register a
 * TurboWarp extension and does not touch the `Scratch` global.
 */
import {readFunctionKey} from './function-id.js';
import {anonymousFunctionId, readAnonymousFunction, resolveAnonymousFunction} from './anonymous-functions.js';
import {DefinitionCatalog} from './definition-catalog.js';
import {CallFailure, type CallProblem} from './call-result.js';
import {FunctionDispatcher, outcomeToPromise, type CallOutcome} from './function-dispatcher.js';
import {
  resolveFunction,
  sameSprite,
  toFunctionTools,
  visibleFunctions,
  type FunctionDefinition,
  type FunctionScan,
  type FunctionTool,
  type ResolvedFunction
} from './function-registry.js';
import {
  checkFunctionValues,
  hasFunctionType,
  namedArguments,
  readFunctionRef,
  resolveFunctionRef,
  toFunctionRef,
  type Captured,
  type FunctionRef
} from './function-reference.js';
import type {SchemaBlockOpcodes, SchemaScan} from './schema-builder.js';
import type {RuntimeLike, RuntimeTarget, RuntimeThread} from './runtime-types.js';
import {validateAgainstSchema} from './schema-validator.js';

export type {
  FunctionDefinition,
  FunctionScan,
  FunctionScanOptions,
  FunctionRunMode,
  FunctionScope,
  FunctionTool,
  ResolvedFunction
} from './function-registry.js';
export {
  FUNCTION_NAME_PATTERN,
  resolveFunction,
  sameSprite,
  scanFunctionDefinitions,
  toFunctionTools,
  upgradeLegacyRunModes,
  upgradeLegacyScopes,
  visibleFunctions
} from './function-registry.js';
export type {Captured, FunctionRef} from './function-reference.js';
export {readFunctionRef, toFunctionRef} from './function-reference.js';
export type {SchemaBlockOpcodes, SchemaDefinition, SchemaReference, SchemaScan} from './schema-builder.js';
export {
  MAX_SCHEMA_REFERENCE_DEPTH,
  SCHEMA_NAME_PATTERN,
  SCHEMA_VERSION_PATTERN,
  parseSchemaReference,
  resolveSchemaReference,
  scanSchemaDefinitions
} from './schema-builder.js';
export type {RuntimeLike, RuntimeThread, BlockUtilityLike, ThreadExecutionPort} from './runtime-types.js';
export {CallFailure, type CallProblem} from './call-result.js';
export type {CallOutcome} from './function-dispatcher.js';
export {MAX_SYNC_DEPTH} from './function-dispatcher.js';
export {parseJsonOrText, readArgumentPath, toScratchValue} from './function-dispatcher.js';
export {validateAgainstSchema, validateSchemaDefinition} from './schema-validator.js';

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

export function createNamedFunctions(options: NamedFunctionsOptions): NamedFunctions {
  return new NamedFunctionsImpl(options);
}

interface PromiseEntry {
  promise: Promise<unknown>;
  settled: boolean;
}

class NamedFunctionsImpl implements NamedFunctions {
  private readonly dispatcher: FunctionDispatcher;
  private readonly catalog: DefinitionCatalog;
  private readonly promises = new Map<string, PromiseEntry>();
  private readonly waiting: Array<() => void> = [];
  private inFlight = 0;
  private nextPromiseId = 1;
  private readonly maxInFlight: number;
  private readonly maxRetained: number;
  private readonly forgetPromises = () => this.promises.clear();

  public constructor(private readonly options: NamedFunctionsOptions) {
    this.maxInFlight = Math.max(1, options.maxInFlight ?? 8);
    this.maxRetained = Math.max(1, options.maxRetainedPromises ?? 256);
    const hatOpcodes = [
      options.functionHatOpcode,
      ...(options.functionHatWithArgumentsOpcode ? [options.functionHatWithArgumentsOpcode] : [])
    ];
    this.catalog = new DefinitionCatalog(options.runtime, hatOpcodes, options.schemaBlockOpcodes);
    const dispatcherOptions = {
      ...(options.compileFunctions === undefined ? {} : {compileFunctions: options.compileFunctions}),
      ...(options.timeoutMs === undefined ? {} : {timeoutMs: options.timeoutMs}),
      ...(options.setTimer ? {setTimer: options.setTimer} : {}),
      ...(options.clearTimer ? {clearTimer: options.clearTimer} : {})
    };
    this.dispatcher = new FunctionDispatcher(options.runtime, dispatcherOptions);
    options.runtime.on('PROJECT_STOP_ALL', this.forgetPromises);
  }

  public scan(): FunctionScan {
    const {functions, errors} = this.catalog.current().functions;
    return {functions: functions.map(copyDefinition), errors: [...errors]};
  }

  public schemas(): SchemaScan {
    const {schemas, errors} = this.catalog.current().schemas;
    return {schemas: schemas.map((entry) => ({...entry, schema: structuredClone(entry.schema)})), errors: [...errors]};
  }

  public tools(): FunctionTool[] {
    const {functions, schemas} = this.catalog.current();
    const errors = [...schemas.errors, ...functions.errors];
    if (errors.length > 0) throw new Error(`Invalid function definitions: ${errors.join('; ')}`);
    return toFunctionTools(functions.functions.map(copyDefinition));
  }

  public isDefined(name: string, caller?: RuntimeTarget): boolean {
    try {
      return this.find(name, caller) !== undefined;
    } catch {
      return false;
    }
  }

  public resolve(callee: string | FunctionRef, caller?: RuntimeTarget): ResolvedFunction | undefined {
    const resolved = this.find(callee, caller);
    return resolved && {...resolved, definition: copyDefinition(resolved.definition)};
  }

  public reference(name: string, caller?: RuntimeTarget): FunctionRef {
    const functions = this.named(name);
    const resolved = resolveCallee(functions, name, caller);
    if (!resolved) throw new Error(unknownFunctionMessage(functions, name, caller));
    return toFunctionRef(resolved.definition);
  }

  public anonymousReference(blockId: string, target: RuntimeTarget, captured?: Captured): FunctionRef {
    const block = target.blocks._blocks[blockId];
    if (!block || block.opcode !== this.options.anonymousFunctionOpcode) throw new Error('This block is not an anonymous function.');
    return {...toFunctionRef(readAnonymousFunction(target, block)), ...(captured ? {with: captured} : {})};
  }

  public visible(caller?: RuntimeTarget): FunctionDefinition[] {
    const functions = visibleFunctions(this.catalog.current().functions.functions, caller).map(copyDefinition);
    return [
      ...functions.filter((definition) => definition.scope === 'sprite'),
      ...functions.filter((definition) => definition.scope === 'global')
    ];
  }

  public get runsSynchronously(): boolean {
    return this.dispatcher.runsSynchronously;
  }

  public call(callee: string | FunctionRef, args: unknown, options: CallOptions = {}): Promise<unknown> {
    return outcomeToPromise(this.callNow(callee, args, options));
  }

  public callNow(given: string | FunctionRef, givenArgs: unknown, options: CallOptions = {}): CallOutcome {
    return this.invoke(given, givenArgs, options, false);
  }

  /** `background` is for a script that goes on without the result. */
  private invoke(
    given: string | FunctionRef, givenArgs: unknown, options: CallOptions, background: boolean
  ): CallOutcome {
    if (options.signal?.aborted) return rejected('The call was stopped before it began.', 'CANCELLED');
    // Its text can be long, and is read only once.
    const ref = readFunctionRef(given);
    const callee = ref ?? given;
    const caller = options.caller ? options.caller.target : options.target;
    let resolved: ResolvedFunction | undefined;
    try {
      resolved = this.find(callee, caller);
    } catch (error) {
      return rejected(messageOf(error), 'NOT_FOUND');
    }
    if (!resolved) {
      const named = this.named(callee);
      return rejected(unknownFunctionMessage(named, callee, caller), unknownFunctionProblem(named, callee, caller));
    }
    const {definition, runAs} = resolved;
    const {name} = definition;
    if (options.exportedOnly && definition.exportAs !== 'tool') {
      return rejected(`Function ${name} is not exported as a tool.`, 'OUT_OF_SCOPE');
    }
    const args = namedArguments(givenArgs, definition);
    // The function receives the values, so it is the one that has to be able to call them.
    const checkFunctions = (value: unknown, schema: Record<string, unknown>) =>
      hasFunctionType(schema)
        ? checkFunctionValues(value, schema, (ref) =>
            this.find(ref, runAs)?.definition ?? unknownFunctionMessage(this.named(ref), ref, runAs))
        : [];
    const errors = validateAgainstSchema(args, definition.parameters);
    if (errors.length === 0) errors.push(...checkFunctions(args, definition.parameters));
    if (errors.length > 0) {
      return rejected(`Invalid arguments for ${name}: ${errors.join('; ')}`, 'INVALID_ARGUMENTS');
    }
    const {anonymous} = definition;
    if (anonymous && anonymous.firstBlockId === null) return {state: 'fulfilled', value: null};
    return this.dispatcher.invokeNow({
      name,
      anonymous: anonymous !== undefined,
      args,
      captured: ref?.with,
      caller: options.caller,
      returnSchema: definition.returns,
      checkReturn: (value) => checkFunctions(value, definition.returns ?? {}),
      script: {target: runAs, blockId: anonymous?.firstBlockId ?? definition.blockId},
      runMode: definition.runMode,
      onThread: options.onThread,
      owner: caller,
      signal: options.signal,
      background
    });
  }

  public start(callee: string | FunctionRef, args: unknown, options: CallOptions = {}): PromiseRef {
    const call = () => outcomeToPromise(this.invoke(callee, args, options, true));
    return this.adopt(this.dispatcher.runsFunction(options.caller)
      ? Promise.resolve().then(call)
      : this.acquireSlot().then(() => call().finally(() => this.releaseSlot())));
  }

  public adopt(promise: Promise<unknown>): PromiseRef {
    const id = `p_${this.nextPromiseId++}`;
    const entry: PromiseEntry = {promise, settled: false};
    promise.then(
      () => (entry.settled = true),
      () => (entry.settled = true)
    );
    this.promises.set(id, entry);
    this.evictSettled();
    return {$promise: id};
  }

  public await(ref: unknown): Promise<unknown> {
    const entry = this.lookup(ref);
    return entry ? entry.promise : Promise.reject(new Error('Unknown or expired promise reference.'));
  }

  public async awaitAll(refs: unknown): Promise<unknown[]> {
    if (!Array.isArray(refs)) throw new Error('await all needs a JSON array of promise references.');
    const results = await Promise.allSettled(refs.map((ref) => this.await(ref)));
    return results.map((result) =>
      result.status === 'fulfilled' ? result.value : {$error: messageOf(result.reason)}
    );
  }

  public isSettled(ref: unknown): boolean {
    return this.lookup(ref)?.settled ?? false;
  }

  public matchHat(name: string, thread: RuntimeThread | undefined): boolean {
    return this.dispatcher.matchHat(name, thread);
  }

  public argumentsFor(thread: RuntimeThread | undefined): unknown {
    return this.dispatcher.argumentsFor(thread);
  }

  public capturedFor(thread: RuntimeThread | undefined): Captured | undefined {
    return this.dispatcher.capturedFor(thread);
  }

  public returnFrom(thread: RuntimeThread | undefined, value: unknown): void {
    this.dispatcher.returnFrom(thread, value);
  }

  public callerOf(thread: RuntimeThread): RuntimeThread | undefined {
    return this.dispatcher.callerOf(thread);
  }

  public failFrom(thread: RuntimeThread, error: Error): boolean {
    return this.dispatcher.failFrom(thread, error);
  }

  public wake(thread: RuntimeThread): void {
    this.dispatcher.wake(thread);
  }

  public cancelAll(reason: string): void {
    this.dispatcher.cancelAll(reason);
  }

  public release(): void {
    this.dispatcher.release();
    this.catalog.release();
    this.options.runtime.off?.('PROJECT_STOP_ALL', this.forgetPromises);
    this.promises.clear();
  }

  /** The function with or without a name that `caller` can call. Throws for a broken one without a name. */
  private find(callee: string | FunctionRef, caller: RuntimeTarget | undefined): ResolvedFunction | undefined {
    const ref = readFunctionRef(callee);
    const id = ref && anonymousFunctionId(ref.$function);
    if (!ref || id === null) return resolveCallee(this.named(callee), callee, caller);
    const {anonymousFunctionOpcode: opcode, runtime} = this.options;
    return opcode === undefined ? undefined : resolveAnonymousFunction(runtime.targets, opcode, id, ref.sprite, caller);
  }

  /** Every function of the name that is called, whichever sprites can call it. */
  private named(callee: string | FunctionRef): readonly FunctionDefinition[] {
    const {byId, byName} = this.catalog.current();
    const name = calleeName(callee);
    const key = readFunctionKey(name);
    const found = key && byId.get(key.id);
    return key ? found ? [found] : [] : byName.get(name) ?? [];
  }

  private lookup(ref: unknown): PromiseEntry | undefined {
    const id =
      typeof ref === 'object' && ref !== null && typeof (ref as PromiseRef).$promise === 'string'
        ? (ref as PromiseRef).$promise
        : undefined;
    return id ? this.promises.get(id) : undefined;
  }

  private acquireSlot(): Promise<void> {
    if (this.inFlight < this.maxInFlight) {
      this.inFlight += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(() => {
      this.inFlight += 1;
      resolve();
    }));
  }

  private releaseSlot(): void {
    this.inFlight -= 1;
    this.waiting.shift()?.();
  }

  private evictSettled(): void {
    if (this.promises.size <= this.maxRetained) return;
    for (const [id, entry] of this.promises) {
      if (this.promises.size <= this.maxRetained) break;
      if (entry.settled) this.promises.delete(id);
    }
  }
}

/** The sprite stays the one of the VM; the schemas are the caller's to change. */
function copyDefinition(definition: FunctionDefinition): FunctionDefinition {
  return {
    ...definition,
    parameters: structuredClone(definition.parameters),
    ...(definition.returns ? {returns: structuredClone(definition.returns)} : {})
  };
}

function calleeName(callee: string | FunctionRef): string {
  return readFunctionRef(callee)?.$function ?? String(callee).trim();
}

function resolveCallee(
  functions: readonly FunctionDefinition[],
  callee: string | FunctionRef,
  caller: RuntimeTarget | undefined
): ResolvedFunction | undefined {
  const ref = readFunctionRef(callee);
  return ref ? resolveFunctionRef(functions, ref, caller) : resolveFunction(functions, String(callee).trim(), caller);
}

/** Names the sprite that owns a function the caller cannot see, so the fix is obvious. */
function unknownFunctionMessage(
  functions: readonly FunctionDefinition[],
  callee: string | FunctionRef,
  caller: RuntimeTarget | undefined
): string {
  const ref = readFunctionRef(callee);
  if (ref && anonymousFunctionId(ref.$function) !== null) {
    return 'The anonymous function is gone. Run the block that makes it again: it was deleted, or its sprite was renamed, or the value is from an older version of this extension.';
  }
  const key = readFunctionKey(calleeName(callee));
  const name = key?.name ?? calleeName(callee);
  const named = functions.filter((definition) => key ? definition.id === key.id : definition.name === name);
  if (!key && named.length > 1 && named.every(({id, scope}) => id !== undefined && scope === 'global')) {
    return `Several sprites define a function ${name}. Choose one from the menu of a block.`;
  }
  const elsewhere = (ref?.sprite === undefined ? undefined : named.find(({targetName}) => targetName === ref.sprite)) ?? named[0];
  if (elsewhere && ref && caller && ref.sprite !== elsewhere.targetName && sameSprite(elsewhere.target, caller)) {
    return `Function ${name} belongs to ${elsewhere.targetName}; a function value for it is ${JSON.stringify(toFunctionRef(elsewhere))}.`;
  }
  if (!elsewhere) return `Unknown function: ${name}`;
  return caller
    ? `Function ${name} belongs to ${elsewhere.targetName}; make it for all sprites to call it from here.`
    : `Function ${name} belongs to ${elsewhere.targetName}; only functions for all sprites can be called from outside.`;
}

/** What `unknownFunctionMessage` says, as a code. */
function unknownFunctionProblem(
  functions: readonly FunctionDefinition[],
  callee: string | FunctionRef,
  caller: RuntimeTarget | undefined
): CallProblem {
  const ref = readFunctionRef(callee);
  // A reference names the sprite of a function that only this sprite can call.
  const meant = ref?.sprite === undefined ? functions : functions.filter(({targetName}) => targetName === ref.sprite);
  if (meant.some(({scope}) => scope === 'global')) return 'AMBIGUOUS_NAME';
  return meant.some(({target}) => !caller || !sameSprite(target, caller)) ? 'OUT_OF_SCOPE' : 'NOT_FOUND';
}

function rejected(message: string, code: CallProblem): CallOutcome {
  return {state: 'rejected', error: new CallFailure(code, message)};
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
