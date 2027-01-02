/**
 * Lets another extension offer the blocks for arrays as its own. The blocks run here, so a project that has those
 * of this extension and one that has the others work alike, and calls in both are compiled into the script.
 */
import type {BlockUtilityLike, RuntimeLike} from './runtime-types.js';

export const ITEM_BLOCKS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/item-blocks/v1');

export interface ItemBlocksPort {
  /** Runs the block of this extension with that opcode. */
  run(opcode: string, args: Record<string, unknown>, util?: BlockUtilityLike): unknown;
  /** The items of the menus `functionValues` and `listNames`. */
  menu(name: string, targetId?: string | null): Array<{text: string; value: string}>;
  /** Treats saved blocks as those of this extension; `opcodeOf` gives the saved opcode. The returned function undoes it. */
  adopt(opcodeOf: (opcode: string) => string): () => void;
}

export function offerItemBlocks(runtime: RuntimeLike, port: ItemBlocksPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[ITEM_BLOCKS_PORT] = port;
  return () => {
    if (holder[ITEM_BLOCKS_PORT] === port) delete holder[ITEM_BLOCKS_PORT];
  };
}
