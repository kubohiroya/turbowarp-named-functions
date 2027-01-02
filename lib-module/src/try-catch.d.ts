/**
 * `try` and the errors it catches. A script that holds `try` runs without the compiler, so its stack can be
 * taken back to the `try`, which the VM then runs again, for its other blocks.
 */
import { CallFailure } from './call-result.js';
import type { RuntimeThread } from './runtime-types.js';
type BlockState = Record<string, unknown>;
/** What `throw` throws. */
export declare class ThrownError extends CallFailure {
    readonly value: unknown;
    constructor(value: unknown);
}
/** The number of the blocks to run now: 1 to try, 2 after an error. The VM goes on after them by itself. */
export declare function enterTry(blockState: BlockState): 1 | 2;
/** The place on the stack of the innermost `try` that would catch an error now, or -1. Custom blocks let errors through. */
export declare function findTry(thread: RuntimeThread): number;
/** Leaves everything inside the `try` at this place, which runs next. Returns the states of the blocks that were left. */
export declare function catchError(thread: RuntimeThread, at: number, error: unknown): BlockState[];
/** One part of the error that the blocks around the running one handle. */
export declare function caughtPart(thread: RuntimeThread | undefined, part: string): unknown;
export {};
