import type {RuntimeLike} from './runtime-types.js';

/**
 * Where another extension finds, on the VM's runtime, the value of the function that a `function` block
 * names, without running the block. Named Values reads its constants this way.
 */
export const FUNCTION_VALUES_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/function-values/v1');

export interface FunctionValuesPort {
  /** Opcode of the block as saved in a project, with the extension id. Its field FUNCTION is the name. */
  readonly opcode: string;
  /** JSON text for a function that scripts of this sprite or stage can call; undefined for any other. */
  functionValue(targetId: string, name: string): string | undefined;
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerFunctionValues(runtime: RuntimeLike, port: FunctionValuesPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[FUNCTION_VALUES_PORT] = port;
  return () => {
    if (holder[FUNCTION_VALUES_PORT] === port) delete holder[FUNCTION_VALUES_PORT];
  };
}
