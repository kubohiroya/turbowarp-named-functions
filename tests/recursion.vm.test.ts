// Runs recursive functions on a real headless VM, called from a script, with and without the compiler.
// See vm-integration.test.ts for SCRATCH_VM_PATH. Needs the thread execution port of the Plus VM.
import {createRequire} from 'node:module';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {CALL_BLOCKS_PORT, type CallBlocksPort} from '../src/call-block-port.js';
import {DEFINITION_BLOCKS_PORT, type DefinitionBlock, type DefinitionBlocksPort} from '../src/definition-block-port.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {RuntimeLike} from '../src/runtime-types.js';

const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';

type Block = Record<string, unknown>;
interface VM {
  runtime: RuntimeLike & {
    greenFlag(): void;
    _step(): void;
    getSpriteTargetByName(name: string): {
      id: string;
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
  fact: [when('2', '1'), giveBack(multiply(n(), call('fact', minus('1'))))],
  fib: [when('2', n()), giveBack(add(call('fib', minus('1')), call('fib', minus('2'))))],
  // Two functions that call each other, each with a value to keep during the call.
  ping: [when('1', '0'), giveBack(add(n(), call('pong', minus('1'))))],
  pong: [when('1', '0'), giveBack(add(multiply(n(), '100'), call('ping', minus('1'))))]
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

function buildProject(expression: Node, shown?: ShownBlocks) {
  const define = (name: string): DefinitionBlock => shown!.definitions.definitionBlock({
    name, scope: 'global', description: name, schema, returns: '', exportAs: 'none'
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
    script(node(`${ID}_defineFunction`, {NAME: name, DESCRIPTION: name, SCHEMA: schema}, {fields: {EXPORT: ['none', null]}}), body);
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

describe.skipIf(!hasPort()).each([
  {compiler: true, arguments: 'as text'},
  {compiler: false, arguments: 'as text'},
  {compiler: true, arguments: 'as blocks'},
  {compiler: false, arguments: 'as blocks'}
])(
  'recursion on a real Plus VM (compiler: $compiler, arguments $arguments)',
  ({compiler, arguments: style}) => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Clicks the green flag and counts the frames until the script has finished. */
    async function run(expression: Node) {
      vi.stubGlobal('Scratch', {
        BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat'},
        ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
        Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
        translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
      });
      const vm = createVM();
      vm.setCompilerOptions({enabled: compiler});
      const extension = new NamedFunctionsExtension({runtime: vm.runtime});
      vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
      try {
        await vm.loadProject(buildProject(expression));
        // The call blocks are made from the functions of the project just loaded.
        if (style === 'as blocks') await vm.loadProject(buildProject(expression, shownBlocks(vm)));
        const sprite = vm.runtime.getSpriteTargetByName('S');
        const read = (name: string) => sprite.lookupVariableByNameAndType(name, '').value;
        vm.runtime.greenFlag();
        let frames = 0;
        while (read('error') === 'unset' && frames < 2000) {
          vm.runtime._step();
          frames += 1;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return {result: read('result'), error: read('error'), frames};
      } finally {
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
      // The compiler keeps values in local variables, so the result still arrives in the same frame.
      if (compiler) expect(frames).toBe(1);
    });
  }
);
