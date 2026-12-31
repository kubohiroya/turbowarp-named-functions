import type { RuntimeLike, RuntimeThread } from './runtime-types.js';
/**
 * How the variables of the `scope` blocks of Named Values (`kubohiroya/turbowarp-named-values`) get into anonymous
 * functions. Named Values knows which variables a block means, and this extension keeps them in the value of the
 * function. Each offers one half on the VM's runtime. Without the other half, a function has none of them.
 */
export declare const CLOSURES_PORT: unique symbol;
/** Offered by Named Values. */
export declare const SCOPES_PORT: unique symbol;
export interface ClosuresPort {
    /** What `capture` gave for the function that this thread runs. */
    scopeVariables(thread: object): Record<string, unknown> | undefined;
}
export interface ScopesPort {
    /** The variables around an anonymous function that the blocks in it use. `thread` runs the block of the function. */
    capture(functionBlockId: string, thread: object): Record<string, unknown> | undefined;
}
/** Offers the port on the runtime; the returned function withdraws it. */
export declare function offerClosures(runtime: RuntimeLike, port: ClosuresPort): () => void;
/** Looked up at each use, as the other extension can be loaded later. The values are ready to be written as JSON. */
export declare function captureScopes(runtime: RuntimeLike, blockId: string, thread: RuntimeThread): Record<string, unknown> | undefined;
export declare const readScopes: (kept: Record<string, unknown> | undefined) => Record<string, unknown> | undefined;
