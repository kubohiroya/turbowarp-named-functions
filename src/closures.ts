/**
 * What a function without a name keeps from the script around it.
 *
 * An anonymous function runs as a script of its own, later and maybe in another sprite. So its value
 * carries a copy of what its blocks read from outside: the arguments of the functions around it,
 * `current item`, and what an `await` around it gave. No block can change those, so a copy cannot be told from the original. With Named Values,
 * it also has the variables of the scopes around it, as they were when the block ran; see `closures-port.ts`.
 * The value is still JSON text, and nothing has to be freed.
 *
 * The script that runs the block is the one written around it, so its arguments, and what it captured
 * itself, are what the blocks inside mean by those names.
 */
import {ANONYMOUS_BODY, anonymousParameters} from './anonymous-functions.js';
import {isBranchInput, type Awaited} from './await-branches.js';
import {readLiteralInput} from './block-literals.js';
import {readArgumentPath} from './function-dispatcher.js';
import {readFunctionRef, type Captured} from './function-reference.js';
import type {SerializedBlock} from './runtime-types.js';

type Blocks = Record<string, SerializedBlock>;

/** Opcodes in the project. */
export interface ClosureOpcodes {
  anonymousFunction: string;
  argumentPath: string;
  argumentNamed: string;
  /** Each can be a block of several extensions. */
  forEachItem: ReadonlySet<string>;
  currentItem: ReadonlySet<string>;
  awaitBranches: string;
  /** `awaited result` and `reason of the failure`. */
  awaited: ReadonlySet<string>;
}

interface FreeReads {
  /** Names of the arguments that are read, but belong to a function further out. */
  names: ReadonlySet<string>;
  /** An argument is chosen by a block, so any of them may be read. */
  any: boolean;
  /** `current item` or its number, outside a loop of the function. */
  item: boolean;
  /** What was awaited, outside an `await` of the function. */
  awaited: boolean;
}

/** What the blocks inside an anonymous function read from outside it, at any depth. */
export function freeReads(block: SerializedBlock, blocks: Blocks, opcodes: ClosureOpcodes): FreeReads {
  const names = new Set<string>();
  let any = false;
  let item = false;
  let awaited = false;
  const visit = (id: string | null | undefined, bound: ReadonlySet<string>, inLoop: boolean, inAwait: boolean): void => {
    for (let at = id ? blocks[id] : undefined; at; at = at.next ? blocks[at.next] : undefined) {
      const {opcode} = at;
      if (opcode === opcodes.argumentPath || opcode === opcodes.argumentNamed) {
        const name = opcode === opcodes.argumentNamed ? shownName(at) : literalName(at, blocks);
        if (name === undefined) any = true;
        // Without a name, the block reads the arguments of the function it is in, as one object.
        else if (name !== '' && !bound.has(name)) names.add(name);
      } else if (!inLoop && opcodes.currentItem.has(opcode)) {
        item = true;
      } else if (!inAwait && opcodes.awaited.has(opcode)) {
        awaited = true;
      }
      const inner = opcode === opcodes.anonymousFunction ? new Set([...bound, ...parametersOf(at, blocks)]) : bound;
      for (const [name, input] of Object.entries(at.inputs ?? {})) {
        const body = name === ANONYMOUS_BODY;
        visit(input.block, body ? inner : bound, inLoop || (body && opcodes.forEachItem.has(opcode)),
          inAwait || (isBranchInput(name) && opcode === opcodes.awaitBranches));
      }
    }
  };
  visit(block.inputs?.[ANONYMOUS_BODY]?.block, new Set(parametersOf(block, blocks)), false, false);
  return {names, any, item, awaited};
}

/** What the script around an anonymous function has when it runs the block. */
export interface Surroundings {
  /** Undefined when the script is not a function. */
  args: unknown;
  captured: Captured | undefined;
  /** The innermost loop of the script. */
  item: readonly [value: unknown, number: number] | undefined;
  /** Of the innermost `await` of the script. */
  awaited: Awaited | undefined;
}

/** Picks what is read out of what is there. Undefined when that is nothing. */
export function capture({names, any, item, awaited}: FreeReads, around: Surroundings): Captured | undefined {
  const outer = asRecord(around.captured?.args);
  const own = asRecord(around.args);
  const wanted = any ? new Set([...names, ...Object.keys(outer), ...Object.keys(own)]) : names;
  const args = [...wanted].flatMap((name) => {
    const holder = Object.hasOwn(own, name) ? own : outer;
    const value = Object.hasOwn(holder, name) ? holder[name] : undefined;
    // As text, a function in a function would have its quotes escaped once more at each level, and double in size.
    return value === undefined ? [] : [[name, readFunctionRef(value) ?? value] as const];
  });
  const loop = item ? around.item ?? around.captured?.item : undefined;
  const settled = awaited ? around.awaited ?? around.captured?.awaited : undefined;
  if (args.length === 0 && !loop && !settled) return undefined;
  return {
    ...(args.length > 0 ? {args: Object.fromEntries(args)} : {}),
    ...(loop ? {item: [loop[0] ?? null, loop[1]]} : {}),
    // JSON leaves out undefined, and with it that there is a result.
    ...(settled ? {awaited: 'error' in settled ? settled : {value: readFunctionRef(settled.value) ?? settled.value ?? null}} : {})
  };
}

/** Reads an argument of the function, or one it captured. Its own ones hide the others. */
export function readVisibleArgument(args: unknown, captured: Captured | undefined, path: string): unknown {
  const name = path.trim().split('.')[0]!;
  const outer = asRecord(captured?.args);
  return readArgumentPath(Object.hasOwn(outer, name) && !Object.hasOwn(asRecord(args), name) ? outer : args, path);
}

/** The argument that a `function argument` block names; undefined when another block chooses it. */
function literalName(block: SerializedBlock, blocks: Blocks): string | undefined {
  try {
    return readLiteralInput(block, blocks, 'PATH').trim().split('.')[0]!;
  } catch {
    return undefined;
  }
}

/** The argument that a block of its own stands for. */
function shownName(block: SerializedBlock): string {
  const name = (block.mutation as {blockInfo?: {argumentName?: unknown}} | undefined)?.blockInfo?.argumentName;
  return typeof name === 'string' ? name : '';
}

/** No arguments while they cannot be read, such as during an edit. */
export function parametersOf(block: SerializedBlock, blocks: Blocks): string[] {
  try {
    return anonymousParameters(block, blocks);
  } catch {
    return [];
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
