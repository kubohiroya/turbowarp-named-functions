/**
 * Calls a function the way the compiler calls a custom block: its script becomes a JavaScript function, and
 * a call becomes a call of that function, with no thread, no arguments object, and no promise.
 *
 * It needs the compiler of the TurboWarp Plus VM (`VirtualMachine.getHostParts().compiler`). Its classes are
 * extended here, so the VM knows nothing about functions. Every other call goes through `FunctionDispatcher`,
 * and both ways give the same results and the same errors.
 *
 * A function is called this way when the block names it, or holds it as an anonymous function, and when, for
 * itself and for every function it can reach:
 * - it runs `instant`, and takes no function as an argument;
 * - its script holds only the blocks in `PLAIN_BLOCKS`, `break` and `continue` in loops, and calls of other such functions. None of them waits,
 *   uses the thread, or belongs to another extension;
 * - no debugger watches the blocks of its sprite.
 *
 * Recursion does not use the JavaScript stack. A function that can call itself compiles to a generator that
 * hands each call to `drive`, which keeps the waiting ones in an array. So the depth has no limit but memory,
 * and a function that never stops calling itself still lets the stage redraw and the stop button work.
 *
 * A script keeps the code of every function it can reach, those of other sprites too. The VM drops the code
 * of a sprite when one of its blocks changes; `Blocks.resetCache` is extended to drop it in the sprites that
 * call its functions as well.
 */
import {CallFailure, type CallProblem} from './call-result.js';
import {functionKey} from './function-id.js';
import {hasFunctionType} from './function-reference.js';
import {readCallShape, type CallShape} from './call-inputs.js';
import {readAnonymousFunction} from './anonymous-functions.js';
import {argumentNames, methodFor, parseList, type ArrayOperation} from './array-functions.js';
import {readLiteralInput} from './block-literals.js';
import {parseJsonOrText, readArgumentPath, toScratchValue} from './function-dispatcher.js';
import type {FunctionDefinition, ResolvedFunction} from './function-registry.js';
import type {RuntimeLike, RuntimeTarget, RuntimeThread, SerializedBlock} from './runtime-types.js';
import {validateAgainstSchema} from './schema-validator.js';
import {areWatched} from './watched-blocks-port.js';
import {extendControl, LOOPS, type ControlNode, type ControlOptions} from './compiled-control.js';

type Blocks = Record<string, SerializedBlock>;
/** The VM's `Blocks`: the blocks of a sprite and its clones, with the code compiled from them. */
type BlockTable = RuntimeTarget['blocks'] & {resetCache?(): void};
type Value = string | number | boolean;

/** Blocks the compiler turns into JavaScript of their own, and that neither wait nor use the thread. */
const PLAIN_BLOCKS = new Set([
  'math_angle', 'math_integer', 'math_number', 'math_positive_number', 'math_whole_number', 'text',
  'operator_add', 'operator_subtract', 'operator_multiply', 'operator_divide', 'operator_random', 'operator_gt',
  'operator_lt', 'operator_equals', 'operator_and', 'operator_or', 'operator_not', 'operator_join',
  'operator_letter_of', 'operator_length', 'operator_contains', 'operator_mod', 'operator_round', 'operator_mathop',
  'data_variable', 'data_setvariableto', 'data_changevariableby', 'data_listcontents', 'data_addtolist',
  'data_deleteoflist', 'data_deletealloflist', 'data_insertatlist', 'data_replaceitemoflist', 'data_itemoflist',
  'data_itemnumoflist', 'data_lengthoflist', 'data_listcontainsitem', 'data_listindexall', 'data_listindexrandom',
  'control_if', 'control_if_else', 'control_repeat', 'control_repeat_until', 'control_while', 'control_for_each',
  'control_forever'
]);

const STATUS_YIELD_TICK = 3;
/** As the VM: how long a script that runs without screen refresh goes on. */
const SLICE_MS = 500;
const CHECK_TIME_EVERY = 100;
/** Deeper than this, the depth grows by at most `DEPTH_PER_FRAME` a frame, so endless recursion fills the memory slowly. */
const FREE_DEPTH = 100_000;
const DEPTH_PER_FRAME = 2_000;

// ---- the VM's compiler, as far as it is used -----------------------------------------------------

interface Script {
  arguments: string[];
  dependedProcedures: string[];
  isProcedure: boolean;
  isWarp: boolean;
  procedureCode: string;
  procedureVariant: string;
  stack: unknown;
  topBlockId: string;
  warpTimer: boolean;
  yields: boolean;
}
export interface ScriptGenerator {
  script: Script;
  target: RuntimeTarget;
  blocks: RuntimeTarget['blocks'] & {populateProcedureCache(): void};
  runtime: RuntimeLike;
  descendInputOfBlock(block: SerializedBlock, input: string, preserveStrings?: boolean): unknown;
  descendInput(block: SerializedBlock, preserveStrings?: boolean): unknown;
  descendStackedBlock(block: SerializedBlock): unknown;
  descendSubstack(block: SerializedBlock, input: string): Stack;
  getBlockInfo(opcode: string): {info: {blockType: string}} | null;
  setProcedureVariant(variant: string): void;
  generate(topBlockId: string): Script;
  walkStack(blockId: string): unknown;
}
interface IRGenerator {
  blocks: BlockTable;
  procedures: Record<string, Script>;
  compilingProcedures: Map<string, unknown>;
  proceduresToCompile: Map<string, unknown>;
  addProcedureDependencies(variants: string[]): void;
  analyzeScript(script: Script): boolean;
}
type Node = {inputs: {named?: CallNode | ArgumentNode | ControlNode; arguments?: Node[]}};
interface Stack {
  blocks: StackNode[];
}
export interface StackNode {
  inputs: Node['inputs'] & {do?: Stack; substacks?: Record<number, Stack>};
}
type Factory = (target: RuntimeTarget, getProcedure: (variant: string) => unknown, setFunction: (fn: unknown) => void) => void;
export interface JSGenerator {
  script: Script;
  ir: {procedures: Record<string, Script>};
  target: RuntimeTarget & {runtime?: RuntimeLike};
  source: string;
  descendInput(input: Node): string;
  descendStackedBlock(block: StackNode): void;
  currentFrame: {isLoop: boolean} | null;
  descendStack(stack: Stack, frame: NonNullable<JSGenerator['currentFrame']>): void;
  generateCompatibilityLayerCall(node: object, setFlags: boolean, frameName?: string | null): string;
  evaluateOnce(source: string): string;
  stopScript(): void;
  stopScriptAndReturn(value: string): void;
  compile(): Factory;
}
interface Class<T> {
  prototype: T;
}
/** `VirtualMachine.getHostParts().compiler`. */
export interface CompilerParts {
  ScriptTreeGenerator: Class<ScriptGenerator>;
  IRGenerator: Class<IRGenerator>;
  JSGenerator: Class<JSGenerator>;
  IntermediateInput: new (opcode: string, type: number, inputs: object, yields?: boolean) => unknown;
  IntermediateStackBlock: new (opcode: string, inputs: object, yields?: boolean) => unknown;
  InputOpcode: {PROCEDURE_CALL: string; PROCEDURE_ARGUMENT: string};
  StackOpcode: {PROCEDURE_CALL: string; PROCEDURE_RETURN: string; COMPATIBILITY_LAYER: string};
  InputType: {ANY: number};
}

// ---- what a compiled call is made of -------------------------------------------------------------

/** A block that calls a function, in the compiler's tree. */
interface CallNode {
  kind: 'call';
  variant: string;
  /** Block types of the arguments, for `call` with an input for each. */
  types?: string[];
  /** For a block that calls the function for items: what it does, and the place of each value it gives. */
  each?: {operation: ArrayOperation; places: number[]; hasInitial: boolean};
  /** What the block reports: the result, or whether it is true. */
  test?: boolean;
}
/** A block that reads a part of an argument, or one that can be an object. */
interface ArgumentNode {
  kind: 'argument';
  index: number;
  path: string;
}

/** What the generated code of one function uses. */
interface Helpers {
  valid: Array<(value: unknown) => boolean>;
  invalid(values: unknown[]): Failure;
  give(value: unknown): unknown;
  end(): unknown;
}

interface Plan {
  definition: FunctionDefinition;
  variant: string;
  parameters: string[];
  /** Whether each argument is always text, a number, or a Boolean. */
  scalar: boolean[];
  helpers: Helpers;
}

/** The reason a call has no result. Returned, not thrown: the script that made the call goes on. */
class Failure {
  public constructor(public readonly message: string, public readonly code: CallProblem = 'CALL_FAILED') {}
}

type Compiled = (...args: unknown[]) => unknown;
type Steps = Generator<unknown, unknown, unknown>;
/** A call of a function that can call itself, handed to `drive`. */
class Call {
  public constructor(public readonly fn: Compiled, public readonly args: unknown[]) {}
}

export interface CompiledCallsOptions {
  runtime: RuntimeLike;
  parts: CompilerParts;
  /** Opcodes in the project. */
  opcodes: {
    callWithInputs: string;
    returnValue: string;
    argumentPath: string;
    argumentNamed: string;
    functionReference: string;
    anonymousFunction: string;
    /** Blocks that call the function in FUNCTION for the items of LIST. Without an operation, METHOD names it. */
    each: Record<string, {operation?: ArrayOperation; test?: boolean}>;
  };
  /** Which of them are commands. */
  commands: Set<string>;
  /** The menu of functions, as a block in the input it is in. */
  functionMenu: {opcode: string; field: string};
  /** The same menu in the blocks of other extensions. */
  moreMenus: Set<string>;
  resolve(name: string, caller: RuntimeTarget): ResolvedFunction | undefined;
  /** `break`, `continue` and `try`. */
  control: ControlOptions;
  error: {last: string};
  /** Ends the running script when a script that waits for it catches the error. Throws the error when the script itself does. */
  passOn(thread: RuntimeThread | undefined, error: Error): boolean;
}

/** What the VM throws, and ignores, to end a compiled script. */
export const RETIRE = 1;

const PREFIX = 'Wnamed2:';
/** Not a procedure: something the generated code uses, by its number. */
const CONSTANT = 'named2!';
/** On the runtime, for each extension that calls functions this way: several can be loaded, each with its own opcodes. */
const LINKS = 'namedFunctionLinks2';
const PATCHED = Symbol.for('kubohiroya.turbowarp-named-functions.compiled-calls.2');

type Holder = RuntimeLike & {[LINKS]?: Record<string, CompiledCalls>};
const linksOf = (runtime: RuntimeLike): CompiledCalls[] => Object.values((runtime as Holder)[LINKS] ?? {});

/** Offers compiled calls to the scripts of a runtime. The returned function withdraws them. */
export function offerCompiledCalls(options: CompiledCallsOptions): () => void {
  extendCompiler(options.parts);
  const holder = options.runtime as Holder;
  const calls = new CompiledCalls(options);
  const links = (holder[LINKS] ??= {});
  links[calls.id] = calls;
  return () => {
    delete links[calls.id];
    calls.release();
  };
}

// ---- used by the generated code ------------------------------------------------------------------

/** Runs calls that can nest without end. */
const drive = function* (runtime: RuntimeLike, fn: Compiled, args: unknown[]): Steps {
  const waiting: Steps[] = [];
  let running = fn(...args) as Steps;
  let value: unknown;
  let calls = 0;
  let deeper = 0;
  for (;;) {
    const step = running.next(value);
    value = undefined;
    if (step.done) {
      value = step.value;
      const caller = waiting.pop();
      if (!caller) return value;
      running = caller;
    } else if (step.value instanceof Call) {
      waiting.push(running);
      running = step.value.fn(...step.value.args) as Steps;
      if (waiting.length > FREE_DEPTH && ++deeper >= DEPTH_PER_FRAME) {
        deeper = 0;
        nextFrame(runtime);
        yield;
      } else if (++calls >= CHECK_TIME_EVERY) {
        calls = 0;
        if (isLate(runtime)) yield;
      }
    } else {
      yield step.value;
    }
  }
};

/** Calls the function as often as the operation needs. */
const each = function* (
  runtime: RuntimeLike,
  fn: Compiled,
  {how, name, error, operation, places, hasInitial}: NonNullable<CallNode['each']> & {
    /** Known when the block is compiled. */
    how: 'plain' | 'yields' | 'recursive';
    name: string;
    error: {last: string};
  },
  list: unknown,
  initial?: unknown
): Steps {
  let where = '';
  try {
    const items = parseList(String(list), error.last);
    const method = methodFor({operation, definition: {name}, ...(hasInitial ? {initial: parseJsonOrText(String(initial))} : {})}, items);
    let calls = 0;
    let step = method.next();
    while (!step.done) {
      const {values} = step.value;
      ({where} = step.value);
      const args: unknown[] = [];
      for (let at = 0; at < places.length; at++) args[places[at]!] = values[at];
      const result = how === 'plain' ? fn(...args)
        : how === 'yields' ? yield* fn(...args) as Steps
          : yield new Call(fn, args);
      if (result instanceof Failure) throw new Error(result.message);
      step = method.next(result);
      if (++calls >= CHECK_TIME_EVERY) {
        calls = 0;
        if (isLate(runtime)) yield;
      }
    }
    return step.value;
  } catch (reason) {
    // Anything else, such as the VM ending the script, is not about the call.
    // Nor is a call in the function that failed, when the script catches that.
    if (!(reason instanceof Error) || reason instanceof CallFailure) throw reason;
    return new Failure(where ? `${where}: ${reason.message}` : reason.message);
  }
};

const readArgument = (value: unknown, path: string): Value => toScratchValue(readArgumentPath(value, path));

const convert: Record<string, (value: unknown) => unknown> = {
  number: (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value,
  boolean: (value) => toBoolean(value ?? false),
  string: (value) => String(value ?? '')
};
convert.integer = convert.number!;

const isLate = (runtime: RuntimeLike): boolean =>
  (runtime as unknown as {sequencer: {timer: {timeElapsed(): number}}}).sequencer.timer.timeElapsed() > SLICE_MS;
const nextFrame = (runtime: RuntimeLike): void => {
  const thread = (runtime as unknown as {sequencer: {activeThread: {status: number} | null}}).sequencer.activeThread;
  if (thread) thread.status = STATUS_YIELD_TICK;
};
const toBoolean = (value: unknown): boolean =>
  typeof value === 'string' ? value !== '' && value !== '0' && value.toLowerCase() !== 'false' : Boolean(value);

// ---- which calls are compiled --------------------------------------------------------------------

class CompiledCalls {
  public readonly id: string;
  /** While no block of any sprite has changed. */
  private kept: {versions: unknown[]; plans: Map<string, Plan>} | null = null;
  /** Compiled into scripts that may still run, with what the rest of the project said then. */
  private readonly used = new Map<string, {caller: BlockTable; target: RuntimeTarget; callee: string; signature: string}>();
  private checking = false;
  private readonly onChange = () => {
    if (this.checking || this.used.size === 0) return;
    this.checking = true;
    // One edit reports several changes.
    queueMicrotask(() => {
      this.checking = false;
      this.dropOutdated();
    });
  };

  public constructor(public readonly options: CompiledCallsOptions) {
    this.id = options.opcodes.callWithInputs;
    options.runtime.on('PROJECT_CHANGED', this.onChange);
  }

  public release(): void {
    this.options.runtime.off?.('PROJECT_CHANGED', this.onChange);
    for (const {caller} of this.used.values()) caller.resetCache?.();
    this.used.clear();
  }

  public readonly finish = (value: unknown, thread?: RuntimeThread): Value => {
    const {error} = this.options;
    if (value instanceof Failure) {
      if (this.options.passOn(thread, new CallFailure(value.code, value.message))) throw RETIRE;
      error.last = value.message;
      return '';
    }
    error.last = '';
    return typeof value === 'number' ? value : toScratchValue(value);
  };

  /** The plan a variant was made from. */
  public planOf(variant: string): Plan | null {
    const parts = readVariant(variant);
    const target = parts && this.options.runtime.targets.find(({id}) => id === parts.targetId);
    return target ? this.plans().get(variant) ?? this.reach(parts.callee, target) : null;
  }

  /** Remembers that the code of a function is kept with the blocks of a caller. */
  public use(caller: BlockTable, {definition, variant}: Plan): void {
    const {target} = definition;
    if (target.blocks !== caller) linkCode(target.blocks, caller);
    const {callee} = readVariant(variant)!;
    this.used.set(`${tableNumber(caller)} ${variant}`, {caller, target, callee, signature: signatureOf(definition)});
  }

  /** The call a block makes, or null when it is left to the block itself. */
  public callOf(block: SerializedBlock, target: RuntimeTarget): (CallNode & {inputs: string[]}) | null {
    const {opcodes} = this.options;
    const kind = Object.hasOwn(opcodes.each, block.opcode) ? opcodes.each[block.opcode] : undefined;
    if (!kind && block.opcode !== opcodes.callWithInputs) return null;
    const callee = this.calleeOf(block, target.blocks._blocks);
    const plan = callee === null ? null : this.reach(callee, target);
    if (!plan) return null;
    const {variant} = plan;
    if (!kind) {
      const shape = readCallShape({mutation: block.mutation}, undefined)!;
      return fits(shape, plan)
        ? {kind: 'call', variant, inputs: shape.parameters.map(({input}) => input), types: shape.parameters.map(({type}) => type)}
        : null;
    }
    const operation = kind.operation ?? String(block.fields?.METHOD?.value ?? '') as ArrayOperation;
    const hasInitial = Boolean(block.inputs?.INITIAL);
    try {
      const places = argumentNames(operation, plan.definition).map((name) => plan.parameters.indexOf(name));
      return {
        kind: 'call', variant, inputs: hasInitial ? ['LIST', 'INITIAL'] : ['LIST'],
        each: {operation, places, hasInitial}, ...(kind.test ? {test: true} : {})
      };
    } catch {
      // The function does not take what the operation gives. The block says so.
      return null;
    }
  }

  /** The argument a block reads, and the part of it. Undefined for any other block, null when it cannot be told. */
  public argumentOf(block: SerializedBlock, blocks: Blocks): {name: string; path: string} | null | undefined {
    const {argumentPath, argumentNamed} = this.options.opcodes;
    if (block.opcode === argumentNamed) {
      const name = (block.mutation as {blockInfo?: {argumentName?: unknown}} | undefined)?.blockInfo?.argumentName;
      return typeof name === 'string' ? {name, path: ''} : null;
    }
    if (block.opcode !== argumentPath) return undefined;
    try {
      const [name, ...path] = readLiteralInput(block, blocks, 'PATH').trim().split('.');
      return {name: name!, path: path.join('.')};
    } catch {
      return null;
    }
  }

  /** The function a block calls, by its name, or as `#` and the id of an anonymous function block. */
  private calleeOf(block: SerializedBlock, blocks: Blocks): string | null {
    const {functionMenu: menu, moreMenus, opcodes} = this.options;
    if (block.opcode === opcodes.callWithInputs) {
      const shape = readCallShape({mutation: block.mutation}, undefined);
      return shape && functionKey(shape);
    }
    const named = ({fields}: SerializedBlock, field: string): string | null => {
      const name = String(fields?.[field]?.value ?? '').trim();
      return name === '' || name.startsWith('#') || name.startsWith('{') ? null : name;
    };
    if (block.fields?.FUNCTION) return named(block, 'FUNCTION');
    const id = block.inputs?.FUNCTION?.block;
    const given = id ? blocks[id] : undefined;
    if (given?.opcode === opcodes.anonymousFunction) return `#${given.id}`;
    if (given?.opcode === opcodes.functionReference) return named(given, 'FUNCTION');
    return given && (given.opcode === menu.opcode || moreMenus.has(given.opcode)) ? named(given, menu.field) : null;
  }

  private plans(): Map<string, Plan> {
    const versions = this.options.runtime.targets.flatMap((target) =>
      target.isOriginal === false ? [] :
        [target, target.getName?.(), target.blocks._cache?.scripts, areWatched(this.options.runtime, target.blocks)]);
    if (!this.kept || this.kept.versions.length !== versions.length || versions.some((version, at) => version !== this.kept!.versions[at])) {
      this.kept = {versions, plans: new Map()};
    }
    return this.kept.plans;
  }

  /** The function, when it and every function it can reach are called this way. */
  private reach(name: string, caller: RuntimeTarget): Plan | null {
    // Without versions, a change of a block could not be told.
    if (!caller.blocks._cache?.scripts) return null;
    const plans = this.plans();
    const found = new Map<string, Plan>();
    const visit = (callee: string, from: RuntimeTarget): Plan | null => {
      const definition = this.find(callee, from);
      if (!definition?.target.id || areWatched(this.options.runtime, definition.target.blocks)) return null;
      const variant = variantOf(definition, callee);
      const known = plans.get(variant) ?? found.get(variant);
      if (known) return known;
      const plan = this.read(definition, variant);
      if (!plan) return null;
      found.set(variant, plan);
      return this.calleesIn(plan).every((next) => next !== null && visit(next, definition.target)) ? plan : null;
    };
    const plan = visit(name, caller);
    if (plan) for (const [variant, reached] of found) plans.set(variant, reached);
    return plan;
  }

  private find(callee: string, from: RuntimeTarget): FunctionDefinition | null {
    if (!callee.startsWith('#')) return this.options.resolve(callee, from)?.definition ?? null;
    const block = from.blocks._blocks[callee.slice(1)];
    // The blocks are those of the original too, and the code is kept under its id.
    const original = this.options.runtime.targets.find(({isOriginal, blocks}) => isOriginal !== false && blocks === from.blocks);
    try {
      return block && original ? readAnonymousFunction(original, block) : null;
    } catch {
      return null;
    }
  }

  private read(definition: FunctionDefinition, variant: string): Plan | null {
    const {parameters, returns, runMode, name} = definition;
    const {properties = {}, required = []} = parameters as {properties?: Record<string, Record<string, unknown>>; required?: string[]};
    const entries = Object.entries(properties);
    if (runMode !== 'instant' || hasFunctionType(parameters) || (returns && hasFunctionType(returns))) return null;
    // Rules for the arguments as a whole are left to the call that has them as one object.
    if (Object.keys(parameters).some((key) => !OBJECT_RULES.has(key)) || required.some((key) => !Object.hasOwn(properties, key))) return null;
    const names = entries.map(([key]) => key);
    const check = (value: unknown): unknown => {
      const errors = returns ? validateAgainstSchema(value, returns) : [];
      return errors.length === 0 ? value : new Failure(`Invalid return value for ${name}: ${errors.join('; ')}`, 'INVALID_RETURN');
    };
    return {
      definition,
      variant,
      parameters: names,
      scalar: entries.map(([key, rule]) => required.includes(key) && isScalar(rule.type)),
      helpers: {
        valid: entries.map(([key, rule]) => validator(rule, required.includes(key))),
        invalid: (values) => {
          const given = Object.fromEntries(names.flatMap((key, at) => (values[at] === undefined ? [] : [[key, values[at]]])));
          return new Failure(`Invalid arguments for ${name}: ${validateAgainstSchema(given, parameters).join('; ')}`, 'INVALID_ARGUMENTS');
        },
        give: (value) => {
          // Every value goes through text, as in the block itself: -0 becomes 0, and NaN the text "NaN".
          const given = typeof value === 'number' && Number.isFinite(value) ? value || 0 : parseJsonOrText(String(value));
          return returns ? check(given) : given;
        },
        end: () => check(null)
      }
    };
  }

  /** The functions a script calls; null for a block that keeps the function from being called this way. */
  private calleesIn({definition, parameters}: Plan): Array<string | null> {
    const blocks = definition.target.blocks._blocks;
    const {opcodes} = this.options;
    const callees: Array<string | null> = [];
    const {breakLoop, continueLoop} = this.options.control.opcodes;
    const visit = (id: string | null | undefined, inLoop: boolean): void => {
      for (let block = id ? blocks[id] : undefined; block; block = block.next ? blocks[block.next] : undefined) {
        if (inLoop && (block.opcode === breakLoop || block.opcode === continueLoop)) continue;
        const argument = this.argumentOf(block, blocks);
        if (argument !== undefined) {
          if (argument === null || !parameters.includes(argument.name)) callees.push(null);
          continue;
        }
        const calls = block.opcode === opcodes.callWithInputs || Object.hasOwn(opcodes.each, block.opcode);
        if (calls) callees.push(this.calleeOf(block, blocks));
        else if (block.opcode !== opcodes.returnValue && !PLAIN_BLOCKS.has(block.opcode)) callees.push(null);
        for (const [name, input] of Object.entries(block.inputs ?? {})) {
          // The function itself is not a part of this script.
          if (!calls || name !== 'FUNCTION') visit(input.block, name === 'SUBSTACK' && LOOPS.has(block.opcode) || inLoop);
        }
      }
    };
    visit(firstBlockOf(definition), false);
    return callees;
  }

  /** A change in another sprite can give a name, or a schema given by its name, another meaning. */
  private dropOutdated(): void {
    for (const [key, {caller, target, callee, signature}] of this.used) {
      const definition = this.options.runtime.targets.includes(target) ? this.find(callee, target) : null;
      if (definition && signatureOf(definition) === signature) continue;
      this.used.delete(key);
      caller.resetCache?.();
    }
  }
}

const OBJECT_RULES = new Set(['type', 'properties', 'required', 'additionalProperties', 'title', 'description']);
const signatureOf = ({blockId, target, parameters, returns, scope, runMode}: FunctionDefinition): string =>
  JSON.stringify([target.id, blockId, scope, runMode, parameters, returns]);
/** An anonymous function is a part of the script around it, so it is known by its block alone. */
const variantOf = ({target, blockId}: FunctionDefinition, callee: string): string =>
  PREFIX + JSON.stringify([target.id, blockId, callee]);
function readVariant(variant: string): {targetId: string; blockId: string; callee: string} | null {
  if (!variant.startsWith(PREFIX)) return null;
  const [targetId, blockId, callee] = JSON.parse(variant.slice(PREFIX.length)) as [string, string, string];
  return {targetId, blockId, callee};
}
const firstBlockOf = ({anonymous, blockId, target}: FunctionDefinition): string | null | undefined =>
  anonymous ? anonymous.firstBlockId : target.blocks._blocks[blockId]?.next;
const isScalar = (type: unknown): boolean => type === 'number' || type === 'integer' || type === 'string' || type === 'boolean';
/** A block placed before the definition changed keeps its own shape. */
const fits = (shape: CallShape, {parameters}: Plan): boolean =>
  shape.parameters.length === parameters.length &&
  shape.parameters.every(({name, type}, at) => name === parameters[at] && type !== 'function');

function validator(rule: Record<string, unknown>, required: boolean): (value: unknown) => boolean {
  const check = checker(rule);
  return required ? check : (value) => value === undefined || check(value);
}
function checker(rule: Record<string, unknown>): (value: unknown) => boolean {
  const rules = Object.keys(rule).filter((key) => key !== 'title' && key !== 'description');
  if (rules.length === 0) return (value) => value !== undefined;
  if (rules.length > 1 || rules[0] !== 'type' || !isScalar(rule.type)) {
    return (value) => value !== undefined && validateAgainstSchema(value, rule).length === 0;
  }
  switch (rule.type) {
    case 'number': return (value) => typeof value === 'number' && Number.isFinite(value);
    case 'integer': return Number.isInteger;
    default: return (value) => typeof value === rule.type;
  }
}

/** The block tables that keep code made from the blocks of another one. */
const dependents = new WeakMap<BlockTable, Set<BlockTable>>();
const extended = new WeakSet<object>();
function linkCode(blocks: BlockTable, caller: BlockTable): void {
  const type = Object.getPrototypeOf(blocks) as {resetCache?(this: BlockTable): void};
  if (!extended.has(type) && type.resetCache) {
    extended.add(type);
    const original = type.resetCache;
    type.resetCache = function (this: BlockTable) {
      original.call(this);
      const callers = dependents.get(this);
      // First, as two sprites can call functions of each other.
      dependents.delete(this);
      for (const other of callers ?? []) other.resetCache?.();
    };
  }
  let callers = dependents.get(blocks);
  if (!callers) dependents.set(blocks, (callers = new Set()));
  callers.add(caller);
}
const numbers = new WeakMap<object, number>();
let tables = 0;
function tableNumber(table: object): number {
  let number = numbers.get(table);
  if (number === undefined) numbers.set(table, (number = tables += 1));
  return number;
}

// ---- the compiler --------------------------------------------------------------------------------

const recursive = new WeakSet<Script>();
const analyzed = new WeakSet<IRGenerator>();

/** Teaches the compiler's classes the calls. A script without them is compiled as before. */
function extendCompiler(parts: CompilerParts): void {
  const marked = parts.JSGenerator.prototype as {[PATCHED]?: boolean};
  if (marked[PATCHED]) return;
  marked[PATCHED] = true;
  extendTree(parts);
  extendDependencies(parts);
  extendCode(parts);
  extendControl(parts, {override, use, controlsOf: (runtime) => linksOf(runtime).map(({options}) => options.control)});
}
export interface GeneratorOf {
  override: typeof override;
}

/** Replaces methods; each new one gets the one it replaces. */
function override<T extends object>(type: Class<T>, methods: {
  [K in keyof T]?: T[K] extends (...args: infer A) => infer R ? (self: T, original: (...args: A) => R, ...args: A) => R : never
}): void {
  for (const [name, method] of Object.entries(methods) as Array<[keyof T, (...args: unknown[]) => unknown]>) {
    const original = type.prototype[name] as (...args: unknown[]) => unknown;
    (type.prototype as Record<keyof T, unknown>)[name] = function (this: T, ...args: unknown[]) {
      return method(this, original.bind(this), ...args);
    };
  }
}

const isOwn = (variant: string): boolean => variant.startsWith(PREFIX);
function findPlan(variant: string, runtime: RuntimeLike): {plan: Plan; calls: CompiledCalls} | null {
  if (!isOwn(variant)) return null;
  for (const calls of linksOf(runtime)) {
    const plan = calls.planOf(variant);
    if (plan) return {plan, calls};
  }
  throw new Error('The function of a compiled call is gone.');
}

/** Blocks → tree. */
function extendTree({ScriptTreeGenerator, IntermediateInput, IntermediateStackBlock, InputOpcode, StackOpcode, InputType}: CompilerParts): void {
  /** What a block that calls a function becomes, whether it is used for its result or not. */
  const inputsOf = (self: ScriptGenerator, block: SerializedBlock): object | null => {
    const {script, blocks, target, runtime} = self;
    // Blocks in the palette have a container of their own, without the definitions.
    if (blocks !== target.blocks) return null;
    for (const calls of linksOf(runtime)) {
      const call = calls.callOf(block, target);
      if (!call) continue;
      const {inputs, ...named} = call;
      if (!script.dependedProcedures.includes(named.variant)) script.dependedProcedures.push(named.variant);
      // The items can take long.
      if (named.each) script.yields = true;
      // Without `variant`, the optimizer assumes nothing about the variables after the call.
      return {named, arguments: inputs.map((input) => self.descendInputOfBlock(block, input, true))};
    }
    return null;
  };

  override(ScriptTreeGenerator, {
    descendInput(self, original, block, preserveStrings) {
      const {script, blocks, runtime} = self;
      // The compatibility layer evaluates every input of a reporter. The body belongs to a later call:
      // leave it on the original block for capture and invocation, not in the inputs of the reference.
      if (block.inputs?.SUBSTACK && linksOf(runtime).some(({options}) => options.opcodes.anonymousFunction === block.opcode)) {
        const inputs = {...block.inputs};
        delete inputs.SUBSTACK;
        return original({...block, inputs}, preserveStrings);
      }
      if (isOwn(script.procedureVariant)) {
        for (const calls of linksOf(runtime)) {
          const argument = calls.argumentOf(block, blocks._blocks);
          if (!argument) continue;
          const index = script.arguments.indexOf(argument.name);
          const scalar = findPlan(script.procedureVariant, runtime)!.plan.scalar[index];
          return new IntermediateInput(InputOpcode.PROCEDURE_ARGUMENT, InputType.ANY,
            scalar && argument.path === '' ? {index} : {named: {kind: 'argument', index, path: argument.path}});
        }
      }
      const call = inputsOf(self, block);
      return call ? new IntermediateInput(InputOpcode.PROCEDURE_CALL, InputType.ANY, call) : original(block, preserveStrings);
    },
    descendStackedBlock(self, original, block) {
      if (isOwn(self.script.procedureVariant) &&
        linksOf(self.runtime).some(({options}) => options.opcodes.returnValue === block.opcode)) {
        return new IntermediateStackBlock(StackOpcode.PROCEDURE_RETURN, {value: self.descendInputOfBlock(block, 'VALUE')});
      }
      // A block that reports is also here when it was clicked, and then shows its result.
      const call = linksOf(self.runtime).some(({options}) => options.commands.has(block.opcode)) ? inputsOf(self, block) : null;
      return call ? new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, call) : original(block);
    },
    setProcedureVariant(self, original, variant) {
      const found = findPlan(variant, self.runtime);
      if (!found) return original(variant);
      // The function can be in another sprite than the script that is compiled.
      const {definition: {name, target}, parameters} = found.plan;
      self.target = target;
      self.blocks = target.blocks as ScriptGenerator['blocks'];
      Object.assign(self.script, {
        procedureVariant: variant,
        procedureCode: `named:${name}`,
        isProcedure: true,
        // A loop gives way when it takes long.
        warpTimer: true,
        arguments: parameters
      });
    },
    generate(self, original, topBlockId) {
      const {script, blocks, runtime} = self;
      const found = findPlan(script.procedureVariant, runtime);
      if (!found) return original(topBlockId);
      blocks.populateProcedureCache();
      script.topBlockId = topBlockId;
      const first = firstBlockOf(found.plan.definition);
      if (first) script.stack = self.walkStack(first);
      return script;
    }
  });
}

/** Which scripts a script needs, and which can wait. */
function extendDependencies({IRGenerator}: CompilerParts): void {
  override(IRGenerator, {
    addProcedureDependencies(self, original, variants) {
      for (const variant of variants.filter(isOwn)) {
        const {calls, plan} = findPlan(variant, runtimeOf(self.blocks))!;
        calls.use(self.blocks, plan);
        if (Object.hasOwn(self.procedures, variant) || self.compilingProcedures.has(variant)) continue;
        self.proceduresToCompile.set(variant, plan.definition.blockId);
      }
      original(variants.filter((variant) => !isOwn(variant)));
    },
    analyzeScript(self, original, script) {
      if (!analyzed.has(self)) {
        analyzed.add(self);
        markRecursive(self.procedures);
      }
      return original(script);
    }
  });
}
const runtimeOf = (holder: object): RuntimeLike => (holder as {runtime: RuntimeLike}).runtime;

/** A function that can call itself, directly or through others, is a generator run by `drive`. */
function markRecursive(procedures: Record<string, Script>): void {
  for (const start of Object.keys(procedures).filter(isOwn)) {
    const seen = new Set<string>();
    const next = [...procedures[start]!.dependedProcedures];
    for (let variant = next.pop(); variant !== undefined; variant = next.pop()) {
      if (seen.has(variant)) continue;
      seen.add(variant);
      next.push(...(procedures[variant]?.dependedProcedures ?? []));
    }
    if (!seen.has(start)) continue;
    recursive.add(procedures[start]!);
    procedures[start]!.yields = true;
  }
}

/** What the code of each script uses. It asks for them as it asks for a procedure, once for each sprite and clone. */
const constants = new WeakMap<JSGenerator, unknown[]>();
const use = (self: JSGenerator, value: unknown): string => {
  let values = constants.get(self);
  if (!values) constants.set(self, (values = []));
  if (!values.includes(value)) values.push(value);
  return self.evaluateOnce(`getProcedure("${CONSTANT}${values.indexOf(value)}")`);
};

/** Tree → JavaScript. */
function extendCode({JSGenerator}: CompilerParts): void {
  const planned = (self: JSGenerator) => findPlan(self.script.procedureVariant, runtimeOf(self.target));

  const call = (self: JSGenerator, named: CallNode, inputs: Node[]): string => {
    const {calls, plan} = findPlan(named.variant, runtimeOf(self.target))!;
    const callee = self.ir.procedures[named.variant]!;
    const fn = self.evaluateOnce(`getProcedure(${JSON.stringify(named.variant)})`);
    const finish = use(self, calls.finish);
    const deep = recursive.has(callee);
    const nested = recursive.has(self.script);
    let source: string;
    if (named.each) {
      const how = deep ? 'recursive' : callee.yields ? 'yields' : 'plain';
      const request = use(self, {...named.each, how, name: plan.definition.name, error: calls.options.error});
      const values = ['runtime', fn, request, ...inputs.map((input) => self.descendInput(input))].join(', ');
      source = deep && !nested ? `(yield* ${use(self, drive)}(runtime, ${use(self, each)}, [${values}]))` : `(yield* ${use(self, each)}(${values}))`;
    } else {
      const values = inputs.map((input, at) => `${use(self, convert[named.types![at]!])}(${self.descendInput(input)})`).join(', ');
      if (deep) source = nested ? `(yield new ${use(self, Call)}(${fn}, [${values}]))` : `(yield* ${use(self, drive)}(runtime, ${fn}, [${values}]))`;
      else source = callee.yields ? `(yield* ${fn}(${values}))` : `${fn}(${values})`;
    }
    return named.test ? `(${finish}(${source}, globalState.thread) === true)` : `${finish}(${source}, globalState.thread)`;
  };

  override(JSGenerator, {
    descendInput(self, original, input) {
      const {named} = input.inputs;
      if (named?.kind !== 'argument' && named?.kind !== 'call') return original(input);
      return named.kind === 'argument'
        ? `${use(self, readArgument)}(p${named.index}, ${JSON.stringify(named.path)})`
        : call(self, named, input.inputs.arguments!);
    },
    descendStackedBlock(self, original, block) {
      const {named} = block.inputs;
      if (named?.kind !== 'call') return original(block);
      self.source += `${call(self, named, block.inputs.arguments!)};\n`;
    },
    stopScript(self, original) {
      const found = planned(self);
      if (!found) return original();
      self.source += `return ${use(self, found.plan.helpers.end)}();\n`;
    },
    stopScriptAndReturn(self, original, value) {
      const found = planned(self);
      if (!found) return original(value);
      self.source += `return ${use(self, found.plan.helpers.give)}(${value});\n`;
    },
    compile(self, original) {
      const {compiledProcedures} = (self.target.blocks as unknown as {
        _cache: {compiledProcedures: Map<string, {getFunction(target: RuntimeTarget): unknown}>};
      })._cache;
      const plan = planned(self)?.plan;
      if (plan) {
        self.target = plan.definition.target;
        const names = plan.parameters.map((_, at) => `p${at}`);
        const checks = names.map((name, at) => `${use(self, plan.helpers.valid[at])}(${name})`);
        if (names.length > 0) {
          self.source += `if (!(${checks.join(' && ')})) return ${use(self, plan.helpers.invalid)}([${names.join(', ')}]);\n`;
        }
      }
      const factory = original();
      const values = constants.get(self);
      if (!values) return factory;
      // A function for all sprites runs as the sprite that defines it. Another runs as its caller, a clone too.
      const home = plan?.definition.scope === 'global' ? plan.definition.target : null;
      return (target, getProcedure, setFunction) => factory(home ?? target, (name) =>
        name.startsWith(CONSTANT) ? values[Number(name.slice(CONSTANT.length))]
          : home ? compiledProcedures.get(name)!.getFunction(home) : getProcedure(name), setFunction);
    }
  });
}
