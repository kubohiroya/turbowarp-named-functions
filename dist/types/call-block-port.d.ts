import type { RuntimeLike } from './runtime-types.js';
/**
 * Where an editor finds, on the VM's runtime, the blocks that call each function with one input per
 * argument. A placed block keeps the shape it was made with, so an editor that wants placed blocks to
 * follow a changed definition compares them with these and makes them again.
 */
export declare const CALL_BLOCKS_PORT: unique symbol;
export interface CallBlocksPort {
    /** Opcode of the blocks as saved in a project, with the extension id. */
    readonly opcode: string;
    /**
     * The `mutation.blockInfo` of a new block for every function that scripts of this sprite or stage
     * can call. A function whose arguments a block cannot express yet, or whose definition is broken
     * at the moment, is left out.
     */
    callBlocks(targetId: string): Record<string, unknown>[];
    /**
     * The old and new name of each argument that was renamed when the arguments of a function changed from
     * `before` to `after`, so what a placed block holds for it can stay. Missing in versions before 0.16.0.
     */
    renamedArguments?(functionName: string, before: readonly string[], after: readonly string[]): readonly (readonly [string, string])[];
}
/** Offers the port on the runtime; the returned function withdraws it. */
export declare function offerCallBlocks(runtime: RuntimeLike, port: CallBlocksPort): () => void;
