import type {DefinitionValues} from './definition-block.js';
import type {RuntimeLike} from './runtime-types.js';

/**
 * Where an editor finds, on the VM's runtime, how to make the hats that show their arguments as blocks.
 * A placed hat keeps the shape it was made with, so changing what it defines means making it again.
 */
export const DEFINITION_BLOCKS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/definition-blocks/v1');

export interface DefinitionBlock {
  /** `mutation.blockInfo` of the hat. Its `namedDefinition` holds the values. */
  info: Record<string, unknown>;
  /** For each input of the hat, the `mutation.blockInfo` of the argument block that is its shadow. */
  arguments: {input: string; name: string; info: Record<string, unknown>}[];
}

export interface DefinitionBlocksPort {
  /** Opcodes as saved in a project, with the extension id. */
  readonly hatOpcode: string;
  readonly argumentOpcode: string;
  definitionBlock(values: DefinitionValues): DefinitionBlock;
  /**
   * XML of the hat of a new function with a unique id and no arguments, for an editor to put in this sprite or
   * stage. The blocks in it have no block ids. Missing in versions before functions had unique ids.
   */
  newDefinition?(targetId: string, name: string): string;
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerDefinitionBlocks(runtime: RuntimeLike, port: DefinitionBlocksPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[DEFINITION_BLOCKS_PORT] = port;
  return () => {
    if (holder[DEFINITION_BLOCKS_PORT] === port) delete holder[DEFINITION_BLOCKS_PORT];
  };
}
