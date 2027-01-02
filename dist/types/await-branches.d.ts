import type { BlockUtilityLike, RuntimeThread } from './runtime-types.js';
export type Awaited = {
    readonly value: unknown;
} | {
    readonly error: string;
};
/** The scripts of the block, by their number for the VM. */
export declare const ON_RESULT = 1;
export declare const ON_FAILURE = 2;
export declare const isBranchInput: (name: string) => boolean;
/**
 * Gives the VM what makes it wait, and then run the script with the number that `branch` resolves to.
 *
 * Compiled code takes the promise of the number. The interpreter does not: it would go on after the first
 * block of the script, as it takes the promise for that of a command. So it gets a thenable that starts the
 * script itself, and tells the VM only when there is none, which then goes on after the block.
 */
export declare function waitForBranch(util: BlockUtilityLike, branch: Promise<number>): PromiseLike<number | undefined>;
/** What each script has awaited, by the block that did. */
export declare class AwaitedResults {
    private readonly isAwait;
    private readonly isAnonymousFunction;
    private readonly byThread;
    constructor(isAwait: (opcode: string) => boolean, isAnonymousFunction: (opcode: string) => boolean);
    keep(thread: RuntimeThread, blockId: string, awaited: Awaited): void;
    /**
     * Of the innermost `await` that the running block is inside. Undefined when there is none in its function:
     * a function without a name has that in what it captured.
     */
    around(thread: RuntimeThread | undefined): Awaited | undefined;
}
