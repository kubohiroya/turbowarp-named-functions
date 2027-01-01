/**
 * Functions without a name, written where they are used.
 *
 * The block holds the script of the function and reports a function value for it, like the `function`
 * block does for a named one: `{"$function": "#<id>", "sprite": "Cat"}`. A name never contains `#`,
 * so the two cannot be confused. The value stands for the block, not for a copy of its script: it is
 * found again by the id it keeps (see `anonymous-id.ts`) on every call, and stops working when the block is deleted.
 * What the script reads from the functions around it is in the value too; see `closures.ts`.
 */
import {anonymousFunctionIdOf, findAnonymousFunction} from './anonymous-id.js';
import {readLiteralInput} from './block-literals.js';
import {sameSprite, type FunctionDefinition, type ResolvedFunction} from './function-registry.js';
import type {BlockUtilityLike, RuntimeTarget, SerializedBlock} from './runtime-types.js';

const PREFIX = '#';
/** The input with the script of the function. */
export const ANONYMOUS_BODY = 'SUBSTACK';
/** Stands in messages where another function has its name. */
const SHOWN_NAME = 'anonymous function';

export const anonymousFunctionId = (name: string): string | null =>
  name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null;

/** What `$function` holds in the value of the function with this id. */
export const anonymousReferenceName = (id: string): string => PREFIX + id;

/** The arguments of the block, typed as `x, y`. */
export function anonymousParameters(block: SerializedBlock, blocks: Record<string, SerializedBlock>): string[] {
  const names = readLiteralInput(block, blocks, 'PARAMETERS').split(/[,、，]/u).map((name) => name.trim()).filter((name) => name !== '');
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) throw new Error(`An anonymous function has two arguments called ${repeated}.`);
  return names;
}

const nameOf = (target: RuntimeTarget): string => target.getName?.() ?? (target.isStage ? 'Stage' : 'sprite');

/** Throws when the arguments cannot be read. */
export function readAnonymousFunction(target: RuntimeTarget, block: SerializedBlock): FunctionDefinition {
  const blocks = target.blocks._blocks;
  return {
    name: SHOWN_NAME,
    scope: 'sprite',
    description: '',
    // As in JavaScript, a call may leave arguments out and may give more. They have no declared types.
    parameters: {
      type: 'object',
      properties: Object.fromEntries(anonymousParameters(block, blocks).map((name) => [name, {}]))
    },
    exportAs: 'none',
    runMode: 'instant',
    targetName: nameOf(target),
    target,
    blockId: block.id,
    anonymous: {id: anonymousFunctionIdOf(block, target.blocks), firstBlockId: block.inputs?.[ANONYMOUS_BODY]?.block ?? null}
  };
}

/**
 * Finds the function by its value. Any sprite that was given the value can call it. It runs as the sprite
 * that holds the block, or as the caller when that is a clone of the same sprite.
 */
export function resolveAnonymousFunction(
  targets: readonly RuntimeTarget[],
  opcode: string,
  id: string,
  sprite: string | undefined,
  caller: RuntimeTarget | undefined
): ResolvedFunction | undefined {
  for (const target of targets) {
    if (target.isOriginal === false) continue;
    if (sprite !== undefined && nameOf(target) !== sprite) continue;
    const block = findAnonymousFunction(id, target.blocks, opcode);
    if (!block) continue;
    const definition = readAnonymousFunction(target, block);
    return {definition, runAs: caller && sameSprite(target, caller) ? caller : target};
  }
  return undefined;
}

/** The slice of the interpreter's cache that tells which block an arguments object belongs to. */
interface ExecuteCache {
  _cache?: {_executeCached?: Record<string, {_argValues?: unknown} | undefined>};
}

/**
 * The anonymous function block that is running. Compiled code puts the id of this very block on the stack.
 * The interpreter leaves the statement there, which may hold several of these blocks; its arguments
 * object, one per block, then tells them apart.
 */
export function runningAnonymousBlock(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined,
  opcode: string
): SerializedBlock | undefined {
  const thread = util?.thread;
  const container = thread?.target?.blocks;
  const running = thread?.peekStack?.();
  if (!container || !running) return undefined;
  const blocks = container._blocks;
  const found: SerializedBlock[] = [];
  const visit = (id: string | null | undefined): void => {
    const block = id ? blocks[id] : undefined;
    if (!block) return;
    if (block.opcode === opcode) found.push(block);
    for (const [name, input] of Object.entries(block.inputs ?? {})) {
      // The scripts inside a block do not run as part of it.
      if (!name.startsWith(ANONYMOUS_BODY)) visit(input.block);
    }
  };
  visit(running);
  if (found.length < 2 || blocks[running]?.opcode === opcode) return found[0];
  const cached = (container as ExecuteCache)._cache?._executeCached;
  return found.find(({id}) => cached?.[id]?._argValues === args);
}
