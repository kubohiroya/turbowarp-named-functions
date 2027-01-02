// Runs recursive functions on a real headless VM, called from a script, with and without the compiler.
// Also covers how a function runs: all at once or frame by frame, and compiled on demand or not.
// See vm-integration.test.ts for SCRATCH_VM_PATH. Without the thread execution port of the Plus VM, as on stock
// TurboWarp, the results are the same and arrive on later frames.
import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {CALL_BLOCKS_PORT, type CallBlocksPort} from '../src/call-block-port.js';
import {DEFINITION_BLOCKS_PORT, type DefinitionBlock, type DefinitionBlocksPort} from '../src/definition-block-port.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import {readDefinitionValues} from '../src/definition-block.js';
import type {RuntimeLike, SerializedBlock} from '../src/runtime-types.js';

const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';

type Block = Record<string, unknown>;
interface VM {
  runtime: RuntimeLike & {
    greenFlag(): void;
    stopAll(): void;
    _step(): void;
    requestRedraw(): void;
    getSpriteTargetByName(name: string): {
      id: string;
      setXY(x: number, y: number, force?: boolean): void;
      lookupVariableByNameAndType(name: string, type: string): {value: unknown};
    };
    getThreadExecutionPort?: unknown;
  };
  extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
  setCompilerOptions(options: {enabled: boolean}): void;
  loadProject(project: unknown): Promise<void>;
  quit(): void;
}

const createVM = () => new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
const hasPort = () => {
  if (!vmPath) return false;
  const vm = createVM();
  const found = typeof vm.runtime.getThreadExecutionPort === 'function';
  vm.quit();
  return found;
};

/** A block to nest in an input: its opcode, inputs, and optional statement inputs. */
interface Node {
  opcode: string;
  inputs: Record<string, Node | string>;
  branches?: Record<string, Node[]>;
  fields?: Record<string, unknown>;
  mutation?: Record<string, unknown>;
}

const node = (opcode: string, inputs: Node['inputs'] = {}, rest: Partial<Node> = {}): Node => ({opcode, inputs, ...rest});
const n = () => node(`${ID}_functionArgument`, {PATH: 'n'});
const minus = (amount: string) => node('operator_subtract', {NUM1: n(), NUM2: amount});
const add = (a: Node | string, b: Node | string) => node('operator_add', {NUM1: a, NUM2: b});
const multiply = (a: Node | string, b: Node | string) => node('operator_multiply', {NUM1: a, NUM2: b});
const join = (a: Node | string, b: Node | string) => node('operator_join', {STRING1: a, STRING2: b});
const call = (name: string, value: Node | string) =>
  node(`${ID}_callFunction`, {NAME: name, ARGS: join('{"n":', join(value, '}'))});
const giveBack = (value: Node | string) => node(`${ID}_returnValue`, {VALUE: value});
const when = (below: string, base: Node | string) =>
  node('control_if', {}, {
    branches: {
      SUBSTACK: [giveBack(base)],
      CONDITION: [node('operator_lt', {OPERAND1: n(), OPERAND2: below})]
    }
  });
const setVariable = (name: string, value: Node) =>
  node('data_setvariableto', {VALUE: value}, {fields: {VARIABLE: [name, `v-${name}`]}});

const functions: Record<string, Node[]> = {
  sum: [when('1', '0'), giveBack(add(n(), call('sum', minus('1'))))],
  fact: [when('2', '1'), giveBack(multiply(n(), call('fact', minus('1'))))],
  fib: [when('2', n()), giveBack(add(call('fib', minus('1')), call('fib', minus('2'))))],
  // Two functions that call each other, each with a value to keep during the call.
  ping: [when('1', '0'), giveBack(add(n(), call('pong', minus('1'))))],
  pong: [when('1', '0'), giveBack(add(multiply(n(), '100'), call('ping', minus('1'))))],
  endless: [giveBack(call('endless', n()))],
  walk: [
    node('control_repeat', {TIMES: n()}, {branches: {SUBSTACK: [node('motion_movesteps', {STEPS: '10'})]}}),
    giveBack(node('motion_xposition'))
  ]
};

const schema = '{"type":"object","properties":{"n":{"type":"number"}},"required":["n"]}';

/** The blocks that show the arguments, in place of the ones that take their names as text. */
interface ShownBlocks {
  definitions: DefinitionBlocksPort;
  callOpcode: string;
  callInfo: Record<string, unknown>[];
}

function shownBlocks(vm: VM): ShownBlocks {
  const ports = vm.runtime as unknown as Record<symbol, unknown>;
  const calls = ports[CALL_BLOCKS_PORT] as CallBlocksPort;
  return {
    definitions: ports[DEFINITION_BLOCKS_PORT] as DefinitionBlocksPort,
    callOpcode: calls.opcode,
    callInfo: calls.callBlocks(vm.runtime.getSpriteTargetByName('S').id)
  };
}

const mutation = (blockInfo: unknown) => ({mutation: {tagName: 'mutation', children: [], blockInfo}});

interface RunOptions {
  /** Functions that run frame by frame. */
  frames?: string[];
  /** Functions the VM fails to compile. */
  uncompilable?: string[];
  compileFunctions?: boolean;
  /** Presses the stop button after this many frames. */
  stopAfter?: number;
}

function buildProject(expression: Node, slow: string[], shown?: ShownBlocks) {
  const runMode = (name: string) => (slow.includes(name) ? 'frames' : 'instant');
  const define = (name: string): DefinitionBlock => shown!.definitions.definitionBlock({
    name, scope: 'global', description: name, schema, returns: '', exportAs: 'none', runMode: runMode(name)
  });
  /** The same expression with an argument block, or a call block with an input for `n`. */
  const show = (item: Node): Node => {
    if (item.opcode === `${ID}_functionArgument`) {
      return node(shown!.definitions.argumentOpcode, {}, mutation(define('any').arguments[0]!.info));
    }
    if (item.opcode === `${ID}_callFunction`) {
      const value = ((item.inputs.ARGS as Node).inputs.STRING2 as Node).inputs.STRING1!;
      const info = shown!.callInfo.find((entry) => (entry.namedFunction as {name: string}).name === item.inputs.NAME);
      return node(shown!.callOpcode, {ARG1: value}, mutation(info));
    }
    return item;
  };
  const blocks: Record<string, Block> = {};
  let count = 0;
  const place = (given: Node, parent: string | null, extra: Block = {}): string => {
    const item = shown ? show(given) : given;
    const id = `b${count++}`;
    const inputs: Record<string, unknown> = {};
    blocks[id] = {
      opcode: item.opcode, next: null, parent, inputs, fields: item.fields ?? {}, shadow: false, topLevel: false,
      ...(item.mutation ? {mutation: item.mutation} : {}), ...extra
    };
    for (const [name, value] of Object.entries(item.inputs)) {
      inputs[name] = typeof value === 'string' ? [1, [10, value]] : [3, place(value, id), [10, '']];
    }
    for (const [name, stack] of Object.entries(item.branches ?? {})) inputs[name] = [2, placeStack(stack, id)];
    return id;
  };
  const placeStack = (stack: Node[], parent: string): string => {
    const ids = stack.map((item) => place(item, parent));
    ids.forEach((id, index) => {
      blocks[id]!.next = ids[index + 1] ?? null;
      if (index > 0) blocks[id]!.parent = ids[index - 1];
    });
    return ids[0]!;
  };
  const script = (hat: Node, body: Node[]) => {
    const id = place(hat, null, {topLevel: true, x: 0, y: 0});
    blocks[id]!.next = placeStack(body, id);
  };
  for (const [name, body] of Object.entries(functions)) {
    if (shown) {
      const made = define(name);
      const {input, info} = made.arguments[0]!;
      const hat = place(node(shown.definitions.hatOpcode, {}, mutation(made.info)), null, {topLevel: true, x: 0, y: 0});
      const argument = place(node(shown.definitions.argumentOpcode, {}, mutation(info)), hat, {shadow: true});
      blocks[hat]!.inputs = {[input]: [1, argument]};
      blocks[hat]!.next = placeStack(body, hat);
      continue;
    }
    script(node(`${ID}_defineFunction`, {NAME: name, DESCRIPTION: name, SCHEMA: schema}, {fields: {EXPORT: ['none', null], RUN: [runMode(name), null]}}), body);
  }
  script(node('event_whenflagclicked'), [
    setVariable('result', expression),
    setVariable('error', node(`${ID}_lastError`))
  ]);
  const base = {
    variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
    costumes: [{name: 'c', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
  };
  return {
    targets: [
      {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
      {
        ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
        draggable: false, rotationStyle: 'all around',
        variables: {'v-result': ['result', 'unset'], 'v-error': ['error', 'unset']}
      }
    ],
    monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
  };
}

/** Makes the VM fail to compile the scripts of these functions, as it does for blocks it cannot compile. */
function failToCompile(names: string[]): () => void {
  if (names.length === 0) return () => undefined;
  interface CompilingThread {
    topBlock: string;
    triedToCompile: boolean;
    target: {blocks: {_blocks: Record<string, SerializedBlock>}};
    tryCompile(): void;
  }
  const threads = createRequire(vmPath as string)('./engine/thread') as {prototype: CompilingThread};
  const compile = threads.prototype.tryCompile;
  threads.prototype.tryCompile = function (this: CompilingThread) {
    const blocks = this.target.blocks._blocks;
    const hat = blocks[this.topBlock];
    const text = blocks[hat?.inputs?.NAME?.block ?? '']?.fields?.TEXT?.value;
    const name = readDefinitionValues(hat?.mutation)?.name ?? text;
    if (names.includes(String(name))) this.triedToCompile = true;
    else compile.call(this);
  };
  return () => {
    threads.prototype.tryCompile = compile;
  };
}

const ports = hasPort() ? [true, false] : [false];
const cases = ports.flatMap((port) => [true, false].flatMap((compiler) =>
  ['as text', 'as blocks'].map((style) => ({port, compiler, style}))));

describe.skipIf(!vmPath).each(cases)(
  'recursion on a real VM (execution port: $port, compiler: $compiler, arguments $style)',
  ({port, compiler, style}) => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Clicks the green flag and counts the frames until the script has finished. */
    async function run(expression: Node, {frames: slow = [], uncompilable = [], compileFunctions, stopAfter}: RunOptions = {}) {
      vi.stubGlobal('Scratch', {
        BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional'},
        ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
        Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
        translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
      });
      const vm = createVM();
      vm.setCompilerOptions({enabled: compiler});
      if (!port) (vm.runtime as {getThreadExecutionPort?: unknown}).getThreadExecutionPort = undefined;
      const extension = new NamedFunctionsExtension({
        runtime: vm.runtime, ...(port && compileFunctions !== false ? compilerOf(vm) : {}), ...(compileFunctions === undefined ? {} : {compileFunctions})
      });
      const restoreCompiler = failToCompile(uncompilable);
      vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
      try {
        await vm.loadProject(buildProject(expression, slow));
        // The call blocks are made from the functions of the project just loaded.
        if (style === 'as blocks') await vm.loadProject(buildProject(expression, slow, shownBlocks(vm)));
        const sprite = vm.runtime.getSpriteTargetByName('S');
        // Without a renderer, moving does not ask for the redraw that ends a frame.
        const move = sprite.setXY.bind(sprite);
        sprite.setXY = (...position) => {
          move(...position);
          vm.runtime.requestRedraw();
        };
        const read = (name: string) => sprite.lookupVariableByNameAndType(name, '').value;
        vm.runtime.greenFlag();
        let frames = 0;
        while (read('error') === 'unset' && frames < 2000) {
          vm.runtime._step();
          frames += 1;
          if (frames === stopAfter) {
            const running = vm.runtime.threads.length;
            vm.runtime.stopAll();
            vm.runtime._step();
            return {result: read('result'), error: read('error'), frames, running, left: vm.runtime.threads.length};
          }
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return {result: read('result'), error: read('error'), frames};
      } finally {
        restoreCompiler();
        extension.dispose();
        vm.quit();
      }
    }

    it.each([
      ['a value kept on the left of the call', call('fact', '5'), 120],
      ['deeper recursion', call('fact', '10'), 3628800],
      ['two calls in one expression', call('fib', '10'), 55],
      ['functions that call each other', call('ping', '6'), 6 + 500 + 4 + 300 + 2 + 100],
      ['a call as the argument of another call', call('fact', call('fact', '3')), 720],
      ['two calls in the calling script', add(call('fact', '4'), call('fact', '3')), 30]
    ])('keeps the values of the outer call: %s', async (_name, expression, expected) => {
      const {result, error, frames} = await run(expression);
      expect({result: Number(result), error}).toEqual({result: expected, error: ''});
      // Compiled code keeps values in local variables, so the result arrives in the same frame.
      if (port) expect(frames).toBe(1);
      else expect(frames).toBeGreaterThan(1);
    });

    it.each([
      ['one deep recursion', call('sum', '500'), 125250, {}],
      ['one after another', add(call('sum', '200'), call('sum', '200')), 40200, {}],
      ['functions the VM cannot compile', call('sum', '200'), 20100, {uncompilable: ['sum']}]
    ])('takes a few frames for deep recursion, not one for each level: %s', async (_name, expression, expected, options) => {
      const {result, error, frames} = await run(expression, options);
      expect({result: Number(result), error}).toEqual({result: expected, error: ''});
      if (port) expect(frames).toBeLessThan(20);
    });

    it('goes on until it is stopped when a function never stops calling itself', async () => {
      const {error, running, left} = await run(call('endless', '1'), {stopAfter: 40});
      // Compiled calls run in the thread of the calling script.
      const compiledCalls = port && style === 'as blocks' && compilerOf(createVM()).compiler !== undefined;
      expect(running).toBeGreaterThan(compiledCalls ? 0 : 40);
      expect({error, left}).toEqual({error: 'unset', left: 0});
    });

    it.each([
      ['one of two that call each other', ['ping'], call('ping', '6'), 912],
      ['one that calls itself', ['fact'], add(call('fact', '5'), call('fact', '3')), 126],
      ['every function', ['ping', 'pong', 'fact', 'fib'], call('fib', '6'), 8]
    ])('keeps the values when some cannot be compiled: %s', async (_name, uncompilable, expression, expected) => {
      const {result, error} = await run(expression, {uncompilable});
      expect({result: Number(result), error}).toEqual({result: expected, error: ''});
    });

    it('does not compile when told not to', async () => {
      const {result, frames} = await run(call('fact', '5'), {compileFunctions: false});
      expect(Number(result)).toBe(120);
      if (compiler && port) expect(frames).toBe(1);
      else expect(frames).toBeGreaterThan(1);
    });

    it.runIf(port)('draws the way only when the function runs frame by frame', async () => {
      expect(await run(call('walk', '5'))).toEqual({result: 50, error: '', frames: 1});
      const slow = await run(call('walk', '5'), {frames: ['walk']});
      expect(slow).toMatchObject({result: 50, error: ''});
      expect(slow.frames).toBeGreaterThanOrEqual(5);
    });

    it('lets functions of both modes call each other', async () => {
      const {result, error} = await run(call('ping', '6'), {frames: ['pong']});
      expect({result: Number(result), error}).toEqual({result: 912, error: ''});
    });
  }
);
