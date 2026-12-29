/**
 * Calls a function the way the compiler calls a custom block: its script becomes a JavaScript function, and
 * a call becomes a call of that function, with no thread, no arguments object, and no promise.
 *
 * It needs the compiler of the TurboWarp Plus VM (`VirtualMachine.getHostParts().compiler`). Its classes are
 * extended here, so the VM knows nothing about functions. Every other call goes through `FunctionDispatcher`,
 * and both ways give the same results and the same errors.
 *
 * A function is called this way when, for itself and for every function it can reach:
 * - it is defined in the calling sprite, runs `instant`, and takes only required numbers, integers, strings
 *   and Booleans;
 * - its script holds only the blocks in `PLAIN_BLOCKS` and calls of other such functions. None of them waits,
 *   uses the thread, or belongs to another extension.
 *
 * Recursion does not use the JavaScript stack. A function that can call itself compiles to a generator that
 * hands each call to `drive`, which keeps the waiting ones in an array. So the depth has no limit but memory,
 * and a function that never stops calling itself still lets the stage redraw and the stop button work.
 */
import {hasFunctionType} from './function-reference.js';
import {readCallShape, type CallParameterType, type CallShape} from './call-inputs.js';
import {argumentNames, parseList} from './array-functions.js';
import {readArgumentBlock} from './function-calls-port.js';
import {parseJsonOrText, toScratchValue} from './function-dispatcher.js';
import {sameSprite, type FunctionDefinition, type ResolvedFunction} from './function-registry.js';
import type {RuntimeLike, RuntimeTarget, SerializedBlock} from './runtime-types.js';
import {validateAgainstSchema} from './schema-validator.js';

type Blocks = Record<string, SerializedBlock>;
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
interface ScriptGenerator {
  script: Script;
  target: RuntimeTarget;
  blocks: RuntimeTarget['blocks'] & {populateProcedureCache(): void};
  runtime: RuntimeLike;
  descendInputOfBlock(block: SerializedBlock, input: string, preserveStrings?: boolean): unknown;
  descendInput(block: SerializedBlock, preserveStrings?: boolean): unknown;
  descendStackedBlock(block: SerializedBlock): unknown;
  setProcedureVariant(variant: string): void;
  generate(topBlockId: string): Script;
  walkStack(blockId: string): unknown;
}
interface IRGenerator {
  thread: {target: RuntimeTarget};
  procedures: Record<string, Script>;
  compilingProcedures: Map<string, unknown>;
  proceduresToCompile: Map<string, unknown>;
  addProcedureDependencies(variants: string[]): void;
  analyzeScript(script: Script): boolean;
}
type Factory = (target: RuntimeTarget, getProcedure: (variant: string) => unknown, setFunction: (fn: unknown) => void) => void;
interface JSGenerator {
  script: Script;
  ir: {procedures: Record<string, Script>};
  target: RuntimeTarget & {runtime: RuntimeLike};
  source: string;
  descendInput(input: {inputs: {named?: CallNode}}): string;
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
  StackOpcode: {PROCEDURE_RETURN: string};
  InputType: {ANY: number};
}

// ---- what a compiled call is made of -------------------------------------------------------------

/** A call in the compiler's tree. */
interface CallNode {
  variant: string;
  convert: string[];
  /** For `map`: the argument that gets the item, and the one that gets its number. */
  map?: number[];
}

/** What the generated code of one function uses. */
interface Helpers {
  valid: Array<(value: unknown) => boolean>;
  invalid(values: unknown[]): Failure;
  give(value: unknown): unknown;
  end: () => unknown;
}

interface Plan {
  definition: FunctionDefinition;
  parameters: string[];
  helpers: Helpers;
}

/** The reason a call has no result. Returned, not thrown: the script that made the call goes on. */
class Failure {
  public constructor(public readonly message: string) {}
}

type Compiled = (...args: unknown[]) => unknown;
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
    map: string;
    returnValue: string;
    argumentPath: string;
    argumentNamed: string;
  };
  resolve(name: string, caller: RuntimeTarget): ResolvedFunction | undefined;
  error: {last: string};
}

const PREFIX = 'named:';
/** On the runtime, for each extension that calls functions this way: several can be loaded, each with its own opcodes. */
const LINKS = 'namedFunctionLinks';
const PATCHED = Symbol.for('kubohiroya.turbowarp-named-functions.compiled-calls');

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

class CompiledCalls {
  public readonly id: string;
  /** By the version of the block table: a new object after every change of a block. */
  private readonly plans = new WeakMap<object, Map<string, Plan | null>>();
  /** Compiled for scripts that may still run, with what the rest of the project said then. */
  private readonly used = new Map<string, {target: RuntimeTarget; name: string; signature: string}>();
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
    for (const {target} of this.used.values()) resetCode(target);
    this.used.clear();
  }

  // ---- used by the generated code ----

  public readonly finish = (value: unknown): Value => {
    const {error} = this.options;
    if (value instanceof Failure) {
      error.last = value.message;
      return '';
    }
    error.last = '';
    return typeof value === 'number' ? value : toScratchValue(value);
  };

  /** Runs calls that can nest without end. */
  public readonly drive = function* (this: void, runtime: RuntimeLike, fn: Compiled, args: unknown[]): Generator<unknown, unknown, unknown> {
    const waiting: Array<Generator<unknown, unknown, unknown>> = [];
    let running = fn(...args) as Generator<unknown, unknown, unknown>;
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
        running = step.value.fn(...step.value.args) as typeof running;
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

  /** `map`: how the function is called is known when the block is compiled. */
  public readonly map = function* (
    this: CompiledCalls, runtime: RuntimeLike, fn: Compiled, how: 'plain' | 'yields' | 'recursive', places: number[], list: unknown
  ): Generator<unknown, unknown, unknown> {
    let items: unknown[];
    try {
      items = parseList(String(list), this.options.error.last);
    } catch (error) {
      return new Failure((error as Error).message);
    }
    const results: unknown[] = [];
    for (let index = 0; index < items.length; index++) {
      const args: unknown[] = [];
      args[places[0]!] = items[index];
      if (places.length > 1) args[places[1]!] = index;
      const result = how === 'plain' ? fn(...args)
        : how === 'yields' ? yield* fn(...args) as Generator<unknown, unknown, unknown>
          : yield new Call(fn, args);
      if (result instanceof Failure) return new Failure(`Item ${index} (from 0): ${result.message}`);
      results.push(result);
      if (index % CHECK_TIME_EVERY === CHECK_TIME_EVERY - 1 && isLate(runtime)) yield;
    }
    return results;
  };

  public readonly Call = Call;

  public readonly convert: Record<string, (value: unknown) => unknown> = {
    number: (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value,
    boolean: (value) => toBoolean(value ?? false),
    string: (value) => String(value ?? '')
  };

  // ---- used by the compiler ----

  public plan(blockId: string, target: RuntimeTarget): Plan {
    return this.plansOf(target).get(blockId)!;
  }

  /** The call a block makes, or null when it is left to the block itself. */
  public callOf(block: SerializedBlock, target: RuntimeTarget): (CallNode & {inputs: string[]}) | null {
    const {opcodes} = this.options;
    if (block.opcode === opcodes.callWithInputs) {
      const shape = readCallShape({mutation: block.mutation}, undefined);
      const plan = shape && this.reach(shape.name, target);
      if (!plan || !fits(shape, plan)) return null;
      return {
        variant: variantOf(plan),
        inputs: shape.parameters.map(({input}) => input),
        convert: shape.parameters.map(({type}) => (type === 'integer' ? 'number' : type))
      };
    }
    if (block.opcode === opcodes.map) {
      const plan = this.reach(String(block.fields?.FUNCTION?.value ?? '').trim(), target);
      if (!plan) return null;
      try {
        const map = argumentNames('map', plan.definition).map((name) => plan.parameters.indexOf(name));
        // An argument that `map` does not give is left out of the arguments, and is then an error.
        return map.length === plan.parameters.length ? {variant: variantOf(plan), inputs: ['LIST'], convert: [], map} : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  public argumentOf(block: SerializedBlock, blocks: Blocks): string | undefined {
    const {argumentPath: path, argumentNamed: named} = this.options.opcodes;
    return readArgumentBlock(block, blocks, {path, named});
  }

  private plansOf(target: RuntimeTarget): Map<string, Plan | null> {
    const version = target.blocks._cache?.scripts;
    let plans = version && this.plans.get(version);
    if (!plans) {
      plans = new Map();
      if (version) this.plans.set(version, plans);
    }
    return plans;
  }

  /** The function, when it and every function it can reach are called this way. */
  private reach(name: string, caller: RuntimeTarget): Plan | null {
    if (!caller.blocks._cache?.scripts) return null;
    const plans = this.plansOf(caller);
    const found = new Map<string, Plan>();
    const visit = (callee: string, from: RuntimeTarget): Plan | null => {
      const definition = this.options.resolve(callee, from)?.definition;
      if (!definition || !sameSprite(definition.target, caller)) return null;
      const {blockId, target} = definition;
      const known = plans.get(blockId) ?? found.get(blockId);
      if (known !== undefined) return known;
      if (plans.has(blockId)) return null;
      const plan = this.read(definition);
      if (!plan) return null;
      found.set(blockId, plan);
      this.used.set(`${target.id}/${callee}`, {target, name: callee, signature: signatureOf(definition)});
      return this.calleesIn(definition, plan).every((next) => next !== null && visit(next, definition.target)) ? plan : null;
    };
    const plan = visit(name, caller);
    if (plan) for (const [id, reached] of found) plans.set(id, reached);
    return plan;
  }

  private read(definition: FunctionDefinition): Plan | null {
    const {parameters, returns, runMode, anonymous, name} = definition;
    const {properties, required} = parameters as {properties?: Record<string, Record<string, unknown>>; required?: string[]};
    const entries = Object.entries(properties ?? {});
    if (anonymous || runMode !== 'instant' || hasFunctionType(parameters) || (returns && hasFunctionType(returns))) return null;
    if (!entries.every(([key, rule]) => required?.includes(key) && isSimple(rule.type))) return null;
    if (required?.some((key) => !Object.hasOwn(properties ?? {}, key))) return null;
    const names = entries.map(([key]) => key);
    const check = (value: unknown): unknown => {
      const errors = returns ? validateAgainstSchema(value, returns) : [];
      return errors.length === 0 ? value : new Failure(`Invalid return value for ${name}: ${errors.join('; ')}`);
    };
    return {
      definition,
      parameters: names,
      helpers: {
        valid: entries.map(([, rule]) => validator(rule)),
        invalid: (values) => {
          const given = Object.fromEntries(names.map((key, at) => [key, values[at]]));
          return new Failure(`Invalid arguments for ${name}: ${validateAgainstSchema(given, parameters).join('; ')}`);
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
  private calleesIn({blockId, target}: FunctionDefinition, plan: Plan): Array<string | null> {
    const blocks = target.blocks._blocks;
    const {opcodes} = this.options;
    const callees: Array<string | null> = [];
    const visit = (id: string | null | undefined): void => {
      for (let block = id ? blocks[id] : undefined; block; block = block.next ? blocks[block.next] : undefined) {
        const name = this.argumentOf(block, blocks);
        if (name !== undefined) {
          if (!plan.parameters.includes(name)) callees.push(null);
          continue;
        }
        if (block.opcode === opcodes.callWithInputs) callees.push(readCallShape({mutation: block.mutation}, undefined)?.name ?? null);
        else if (block.opcode === opcodes.map) callees.push(String(block.fields?.FUNCTION?.value ?? '').trim());
        else if (block.opcode !== opcodes.returnValue && !PLAIN_BLOCKS.has(block.opcode)) callees.push(null);
        for (const input of Object.values(block.inputs ?? {})) visit(input.block);
      }
    };
    visit(blocks[blockId]?.next);
    return callees;
  }

  /** A change in another sprite can give a name, or a schema given by its name, another meaning. */
  private dropOutdated(): void {
    for (const [key, {target, name, signature}] of this.used) {
      const resolved = this.options.runtime.targets.includes(target) ? this.options.resolve(name, target) : undefined;
      if (resolved && signatureOf(resolved.definition) === signature) continue;
      this.used.delete(key);
      resetCode(target);
    }
  }
}

const signatureOf = ({blockId, target, parameters, returns, scope, runMode}: FunctionDefinition): string =>
  JSON.stringify([target.id, blockId, scope, runMode, parameters, returns]);
const variantOf = ({definition: {blockId}}: Plan): string => `W${PREFIX}${blockId}`;
const blockIdOf = (variant: string): string | null =>
  variant.startsWith(`W${PREFIX}`) ? variant.slice(PREFIX.length + 1) : null;
const resetCode = ({blocks}: RuntimeTarget): void => (blocks as {resetCache?(): void}).resetCache?.();
const isLate = (runtime: RuntimeLike): boolean =>
  (runtime as unknown as {sequencer: {timer: {timeElapsed(): number}}}).sequencer.timer.timeElapsed() > SLICE_MS;
const nextFrame = (runtime: RuntimeLike): void => {
  const thread = (runtime as unknown as {sequencer: {activeThread: {status: number} | null}}).sequencer.activeThread;
  if (thread) thread.status = STATUS_YIELD_TICK;
};
const toBoolean = (value: unknown): boolean =>
  typeof value === 'string' ? value !== '' && value !== '0' && value.toLowerCase() !== 'false' : Boolean(value);
const isSimple = (type: unknown): type is Exclude<CallParameterType, 'function'> =>
  type === 'number' || type === 'integer' || type === 'string' || type === 'boolean';
/** A block placed before the definition changed keeps its own shape. */
const fits = (shape: CallShape, {parameters}: Plan): boolean =>
  shape.parameters.length === parameters.length && shape.parameters.every(({name}, at) => name === parameters[at]);

function validator(rule: Record<string, unknown>): (value: unknown) => boolean {
  if (Object.keys(rule).some((key) => !['type', 'title', 'description'].includes(key))) {
    return (value) => validateAgainstSchema(value, rule).length === 0;
  }
  switch (rule.type) {
    case 'number': return (value) => typeof value === 'number' && Number.isFinite(value);
    case 'integer': return Number.isInteger;
    default: return (value) => typeof value === rule.type;
  }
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

/** Finds the plan a function's variant was made from. */
function findPlan(variant: string, target: RuntimeTarget, runtime: RuntimeLike): {plan: Plan; calls: CompiledCalls} | null {
  const blockId = blockIdOf(variant);
  if (blockId === null) return null;
  for (const calls of linksOf(runtime)) {
    const plan = calls.plan(blockId, target);
    if (plan) return {plan, calls};
  }
  throw new Error('The function of a compiled call is gone.');
}

/** Blocks → tree. */
function extendTree({ScriptTreeGenerator, IntermediateInput, IntermediateStackBlock, InputOpcode, StackOpcode, InputType}: CompilerParts): void {
  override(ScriptTreeGenerator, {
    descendInput(self, original, block, preserveStrings) {
      const {script, blocks, target, runtime} = self;
      // Blocks in the palette have a container of their own, without the definitions.
      if (blocks !== target.blocks) return original(block, preserveStrings);
      for (const calls of linksOf(runtime)) {
        if (blockIdOf(script.procedureVariant) !== null) {
          const name = calls.argumentOf(block, blocks._blocks);
          if (name !== undefined) {
            return new IntermediateInput(InputOpcode.PROCEDURE_ARGUMENT, InputType.ANY, {index: script.arguments.indexOf(name)});
          }
        }
        const call = calls.callOf(block, target);
        if (!call) continue;
        const {inputs, ...named} = call;
        // The items can take long.
        if (named.map) script.yields = true;
        if (!script.dependedProcedures.includes(named.variant)) script.dependedProcedures.push(named.variant);
        // Without `variant`, the optimizer assumes nothing about the variables after the call.
        return new IntermediateInput(InputOpcode.PROCEDURE_CALL, InputType.ANY, {
          named, arguments: inputs.map((input) => self.descendInputOfBlock(block, input, true))
        });
      }
      return original(block, preserveStrings);
    },
    descendStackedBlock(self, original, block) {
      if (blockIdOf(self.script.procedureVariant) !== null &&
        linksOf(self.runtime).some(({options}) => options.opcodes.returnValue === block.opcode)) {
        return new IntermediateStackBlock(StackOpcode.PROCEDURE_RETURN, {value: self.descendInputOfBlock(block, 'VALUE')});
      }
      return original(block);
    },
    setProcedureVariant(self, original, variant) {
      const found = findPlan(variant, self.target, self.runtime);
      if (!found) return original(variant);
      Object.assign(self.script, {
        procedureVariant: variant,
        procedureCode: `${PREFIX}${found.plan.definition.name}`,
        isProcedure: true,
        // A loop gives way when it takes long.
        warpTimer: true,
        arguments: found.plan.parameters
      });
    },
    generate(self, original, topBlockId) {
      const {script, blocks} = self;
      if (blockIdOf(script.procedureVariant) === null) return original(topBlockId);
      blocks.populateProcedureCache();
      script.topBlockId = topBlockId;
      const first = blocks._blocks[topBlockId]?.next;
      if (first) script.stack = self.walkStack(first);
      return script;
    }
  });
}

/** Which scripts a script needs, and which can wait. */
function extendDependencies({IRGenerator}: CompilerParts): void {
  override(IRGenerator, {
    addProcedureDependencies(self, original, variants) {
      for (const variant of variants) {
        const blockId = blockIdOf(variant);
        if (blockId === null || Object.hasOwn(self.procedures, variant) || self.compilingProcedures.has(variant)) continue;
        self.proceduresToCompile.set(variant, blockId);
      }
      original(variants.filter((variant) => blockIdOf(variant) === null));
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

/** A function that can call itself, directly or through others, is a generator run by `drive`. */
function markRecursive(procedures: Record<string, Script>): void {
  const own = Object.keys(procedures).filter((variant) => blockIdOf(variant) !== null);
  for (const start of own) {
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

/** Tree → JavaScript. */
function extendCode({JSGenerator}: CompilerParts): void {
  const link = (self: JSGenerator, calls: CompiledCalls, member: string) =>
    self.evaluateOnce(`runtime.${LINKS}[${JSON.stringify(calls.id)}].${member}`);
  /** `helpers` of the function being compiled. */
  const helper = (self: JSGenerator, member: string): string | null => {
    const found = findPlan(self.script.procedureVariant, self.target, self.target.runtime);
    if (!found) return null;
    const blockId = JSON.stringify(blockIdOf(self.script.procedureVariant));
    return link(self, found.calls, `plan(${blockId}, target).helpers.${member}`);
  };

  override(JSGenerator, {
    descendInput(self, original, input) {
      const named = input.inputs.named;
      if (!named) return original(input);
      const {calls} = findPlan(named.variant, self.target, self.target.runtime)!;
      const callee = self.ir.procedures[named.variant]!;
      const fn = self.evaluateOnce(`getProcedure(${JSON.stringify(named.variant)})`);
      const args = (input.inputs as unknown as {arguments: Array<Parameters<JSGenerator['descendInput']>[0]>}).arguments
        .map((argument, at) => named.map ? self.descendInput(argument) : `${link(self, calls, `convert.${named.convert[at]!}`)}(${self.descendInput(argument)})`);
      const finish = link(self, calls, 'finish');
      const nested = recursive.has(self.script);
      const deep = recursive.has(callee);
      if (named.map) {
        const how = deep ? 'recursive' : callee.yields ? 'yields' : 'plain';
        const map = self.evaluateOnce(`((c) => c.map.bind(c))(runtime.${LINKS}[${JSON.stringify(calls.id)}])`);
        const values = `runtime, ${fn}, "${how}", ${JSON.stringify(named.map)}, ${args[0]!}`;
        return deep && !nested ? `${finish}((yield* ${link(self, calls, 'drive')}(runtime, ${map}, [${values}])))` : `${finish}((yield* ${map}(${values})))`;
      }
      if (!deep) return callee.yields ? `${finish}((yield* ${fn}(${args.join(', ')})))` : `${finish}(${fn}(${args.join(', ')}))`;
      return nested
        ? `${finish}((yield new ${link(self, calls, 'Call')}(${fn}, [${args.join(', ')}])))`
        : `${finish}((yield* ${link(self, calls, 'drive')}(runtime, ${fn}, [${args.join(', ')}])))`;
    },
    stopScript(self, original) {
      const end = helper(self, 'end');
      if (end === null) return original();
      self.source += `return ${end}();\n`;
    },
    stopScriptAndReturn(self, original, value) {
      const give = helper(self, 'give');
      if (give === null) return original(value);
      self.source += `return ${give}(${value});\n`;
    },
    compile(self, original) {
      const found = findPlan(self.script.procedureVariant, self.target, self.target.runtime);
      if (!found) return original();
      const names = found.plan.parameters.map((_, at) => `p${at}`);
      if (names.length > 0) {
        const checks = names.map((name, at) => `${helper(self, `valid[${at}]`)!}(${name})`);
        self.source += `if (!(${checks.join(' && ')})) return ${helper(self, 'invalid')!}([${names.join(', ')}]);\n`;
      }
      const factory = original();
      const {scope, target: home} = found.plan.definition;
      if (scope === 'sprite') return factory;
      // A function for all sprites runs as the sprite that defines it, also when a clone calls it.
      const compiled = (self.target.blocks as unknown as {
        _cache: {compiledProcedures: Map<string, {getFunction(target: RuntimeTarget): unknown}>};
      })._cache.compiledProcedures;
      return (_target, _getProcedure, setFunction) =>
        factory(home, (variant) => compiled.get(variant)!.getFunction(home), setFunction);
    }
  });
}
