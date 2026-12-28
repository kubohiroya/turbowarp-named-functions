/**
 * `map`, `filter`, and `reduce`: a named function applied to every item of an array, in order.
 *
 * Items are never handled at the same time, so a function that changes a variable gives the same
 * result on every VM. While the calls settle at once, so does the whole array, unless that takes longer
 * than `SLICE_MS`; the rest then runs on later frames. The number of items is not limited.
 */
import type { FunctionDefinition } from './function-registry.js';
import type { CallOutcome } from './function-dispatcher.js';
/**
 * How long items are handled before the project gets a frame, so that the stage is redrawn and the stop
 * button works. The VM gives a script that runs without screen refresh the same time.
 */
export declare const SLICE_MS = 500;
export type ArrayOperation = 'map' | 'filter' | 'reduce';
export interface ArrayFunctionRequest {
    operation: ArrayOperation;
    /** JSON text of the array. */
    list: string;
    /** `last function error` before this block: the likely reason for a list that is empty text. */
    previousError?: string;
    /** Where `reduce` starts. */
    initial?: unknown;
    definition: Pick<FunctionDefinition, 'name' | 'parameters'>;
    call(args: Record<string, unknown>): CallOutcome;
    /** Resolves after the next frame. */
    nextFrame(): Promise<void>;
    /** Asked after waiting for a call or a frame: false when the calling script is gone, so no further item runs. */
    isCallerRunning?(): boolean;
}
/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
export declare function applyToList(request: ArrayFunctionRequest): CallOutcome;
