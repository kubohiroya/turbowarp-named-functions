import type { RuntimeLike } from './runtime-types.js';
/**
 * Where another extension finds, on the VM's runtime, the value of the function that a `function` block
 * names, without running the block. Named Values reads its constants this way.
 */
export declare const FUNCTION_VALUES_PORT: unique symbol;
export interface FunctionValuesPort {
    /** Opcode of the block as saved in a project, with the extension id. Its field FUNCTION is the name. */
    readonly opcode: string;
    /** JSON text for a function that scripts of this sprite or stage can call; undefined for any other. */
    functionValue(targetId: string, name: string): string | undefined;
}
/** Offers the port on the runtime; the returned function withdraws it. */
export declare function offerFunctionValues(runtime: RuntimeLike, port: FunctionValuesPort): () => void;
