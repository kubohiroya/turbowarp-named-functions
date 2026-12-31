import {readFunctionRef} from './function-reference.js';
import type {RuntimeLike, RuntimeThread} from './runtime-types.js';

/**
 * How the variables of the `scope` blocks of Named Values (`kubohiroya/turbowarp-named-values`) get into anonymous
 * functions. Named Values knows which variables a block means, and this extension keeps them in the value of the
 * function. Each offers one half on the VM's runtime. Without the other half, a function has none of them.
 */
export const CLOSURES_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/closures/v1');
/** Offered by Named Values. */
export const SCOPES_PORT = Symbol.for('@kubohiroya/turbowarp-named-values/scopes/v1');

export interface ClosuresPort {
  /** What `capture` gave for the function that this thread runs. */
  scopeVariables(thread: object): Record<string, unknown> | undefined;
}
export interface ScopesPort {
  /** The variables around an anonymous function that the blocks in it use. `thread` runs the block of the function. */
  capture(functionBlockId: string, thread: object): Record<string, unknown> | undefined;
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerClosures(runtime: RuntimeLike, port: ClosuresPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[CLOSURES_PORT] = port;
  return () => {
    if (holder[CLOSURES_PORT] === port) delete holder[CLOSURES_PORT];
  };
}

/** Looked up at each use, as the other extension can be loaded later. The values are ready to be written as JSON. */
export function captureScopes(runtime: RuntimeLike, blockId: string, thread: RuntimeThread): Record<string, unknown> | undefined {
  const port = (runtime as unknown as Record<symbol, ScopesPort | undefined>)[SCOPES_PORT];
  const values = port?.capture(blockId, thread);
  return values && mapValues(values, toJsonValue);
}

export const readScopes = (kept: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
  kept && mapValues(kept, (value) => (readFunctionRef(value) ? JSON.stringify(value) : value));

/** JSON has no NaN, Infinity or -0, but as text they mean the same to every block. A function is not kept as text; see `capture`. */
function toJsonValue(value: unknown): unknown {
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : Number.isFinite(value) ? value : String(value);
  return readFunctionRef(value) ?? value;
}

const mapValues = (values: Record<string, unknown>, change: (value: unknown) => unknown): Record<string, unknown> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, change(value)]));
