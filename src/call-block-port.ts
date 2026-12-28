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
   * The `mutation.blockInfo` of a new block for every function that scripts of this sprite or stage
   * can call. A function whose arguments a block cannot express yet, or whose definition is broken
   * at the moment, is left out.
   */
  callBlocks(targetId: string): Record<string, unknown>[];
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerCallBlocks(runtime: RuntimeLike, port: CallBlocksPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[CALL_BLOCKS_PORT] = port;
  return () => {
    if (holder[CALL_BLOCKS_PORT] === port) delete holder[CALL_BLOCKS_PORT];
  };
}
