/**
 * The id by which the value of a function without a name finds its block again.
 *
 * It is not the id of the block: saving a project gives its blocks new, short ids, so a value from before would
 * find nothing, or, after an edit, another function. The block keeps this id in its mutation, which the VM saves
 * and editors do not show.
 *
 * - The id is made from the block and the blocks in it. So a project that was saved without ids gives the same
 *   ones each time it is opened, and values kept outside the project still find their functions.
 * - Editors leave the mutation out when they copy a block, so the copy gets an id of its own. Copies made by
 *   the VM have it, and the later one in the sprite gets another.
 * - Editors also leave it out when deleting a block is undone. The block then gets its id back.
 */
import type { RuntimeTarget, SerializedBlock } from './runtime-types.js';
type Container = RuntimeTarget['blocks'];
/** The id of the function in this block. A block without one, or with that of another block, is given one. */
export declare function anonymousFunctionIdOf(block: SerializedBlock, container: Container): string;
/** Gives every function without a name its id, so that the project is saved with them. */
export declare function identifyAnonymousFunctions(targets: readonly RuntimeTarget[], opcode: string): void;
export declare function findAnonymousFunction(id: string, container: Container, opcode: string): SerializedBlock | undefined;
export {};
