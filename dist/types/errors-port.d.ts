/**
 * Lets `try` catch what fails in the blocks of other extensions.
 *
 * A block that throws, or whose promise is rejected, needs to know nothing of this. An extension that handles its
 * failures itself, and only keeps them for a block such as `last error`, asks the port first: where an error would be
 * caught, it throws the error and does nothing else about it.
 */
import type { RuntimeLike, RuntimeThread } from './runtime-types.js';
export declare const ERRORS_PORT: unique symbol;
export interface ErrorsPort {
    /** Whether an error of a block that this script runs now would be caught, by it or by a script that waits for it. */
    catches(thread: object | undefined): boolean;
}
export interface ErrorCatcher extends ErrorsPort {
    /** Takes the error to where it is caught. What the block gives the VM instead of its result, if the VM needs one. */
    fail(thread: RuntimeThread, error: unknown, waited: boolean): unknown;
}
/** Offers the port, and watches the blocks of every extension but the one with this prefix. */
export declare function catchErrors(runtime: RuntimeLike, ownPrefix: string, catcher: ErrorCatcher): () => void;
