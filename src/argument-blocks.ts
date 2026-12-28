/**
 * Blocks that report one argument of the running function and show its name, such as `a`.
 *
 * Like the call blocks in `call-inputs.ts`, all of them have one opcode, and the argument each one
 * reports travels in the block's own mutation (`mutation.blockInfo`).
 */
import {blockLabel, readBlockInfo} from './call-inputs.js';
import type {FunctionDefinition} from './function-registry.js';
import {toScratchValue} from './function-dispatcher.js';
import type {BlockUtilityLike} from './runtime-types.js';

export interface ArgumentShape {
  /** Key in the arguments object. Not a path: a dot in it is part of the name. */
  name: string;
  /** A Boolean argument is a hexagonal block, which fits the condition of an `if`. */
  boolean: boolean;
}

/** The arguments of these functions, each name and shape once, in the order of the definitions. */
export function argumentShapesOf(definitions: readonly Pick<FunctionDefinition, 'parameters'>[]): ArgumentShape[] {
  const shapes = new Map<string, ArgumentShape>();
  for (const {parameters} of definitions) {
    const properties = parameters.properties;
    if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) continue;
    for (const [name, rule] of Object.entries(properties as Record<string, unknown>)) {
      // A block without any text could not be told from an empty one.
      if (name.trim() === '') continue;
      const boolean = (rule as {type?: unknown} | null)?.type === 'boolean';
      shapes.set(JSON.stringify([name, boolean]), {name, boolean});
    }
  }
  return [...shapes.values()];
}

export function argumentBlockText(shape: ArgumentShape): string {
  return blockLabel(shape.name);
}

/** Reads which argument the running block reports, or null when the block does not say. */
export function readArgumentShape(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined
): ArgumentShape | null {
  const saved = readBlockInfo(args, util)?.namedArgument as Partial<ArgumentShape> | null | undefined;
  return typeof saved?.name === 'string' ? {name: saved.name, boolean: saved.boolean === true} : null;
}

/** The value of an argument for a Scratch block. One that the caller left out is empty, or false. */
export function argumentValue(shape: ArgumentShape, args: unknown): string | number | boolean {
  const value = typeof args === 'object' && args !== null && Object.hasOwn(args, shape.name)
    ? (args as Record<string, unknown>)[shape.name]
    : undefined;
  return shape.boolean ? value === true : toScratchValue(value);
}
