import type {RuntimeLike} from './runtime-types.js';

/**
 * Where another extension finds, on the VM's runtime, the JSON Schema that a name or JSON text stands for, as in the
 * `args schema` of a function. Named Values reads the schema declared for the items of a list this way.
 */
export const SCHEMAS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/schemas/v1');

export interface SchemasPort {
  /** The schema of a `define schema` name (`Player` or `Player@1.0.0`) or of JSON text. Throws with the reason without one. */
  schema(text: string): Record<string, unknown>;
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerSchemas(runtime: RuntimeLike, port: SchemasPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[SCHEMAS_PORT] = port;
  return () => {
    if (holder[SCHEMAS_PORT] === port) delete holder[SCHEMAS_PORT];
  };
}
