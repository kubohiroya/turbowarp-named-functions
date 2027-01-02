import type {RuntimeLike} from './runtime-types.js';

/**
 * Where an editor finds, on the VM's runtime, the blocks that call each function with one input per
 * argument. A placed block keeps the shape it was made with, so an editor that wants placed blocks to
 * follow a changed definition compares them with these and makes them again.
 */
export const CALL_BLOCKS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/call-blocks/v1');

export interface CallBlocksPort {
  /** Opcode of the blocks as saved in a project, with the extension id. */
  readonly opcode: string;
  /**
   * Every kind of block with one input per argument: `opcode`, and the blocks that start a function without waiting.
   * Missing in versions before 0.36.1.
   */
  readonly opcodes?: readonly string[];
  /**
   * The `mutation.blockInfo` of a new block for every function that scripts of this sprite or stage
   * can call. A function whose arguments a block cannot express yet, or whose definition is broken
   * at the moment, is left out. `opcode` is one of `opcodes`, and that of the port when left out.
   */
  callBlocks(targetId: string, opcode?: string): Record<string, unknown>[];
  /**
   * The old and new name of each argument that was renamed when the arguments of a function changed from
   * `before` to `after`, so what a placed block holds for it can stay. Missing in versions before 0.16.0.
   */
  renamedArguments?(functionName: string, before: readonly string[], after: readonly string[]): readonly (readonly [string, string])[];
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerCallBlocks(runtime: RuntimeLike, port: CallBlocksPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[CALL_BLOCKS_PORT] = port;
  return () => {
    if (holder[CALL_BLOCKS_PORT] === port) delete holder[CALL_BLOCKS_PORT];
  };
}
