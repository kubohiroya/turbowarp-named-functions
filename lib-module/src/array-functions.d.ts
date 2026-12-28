/**
 * The methods of a JavaScript array that take a function, with a named function as the callback.
 *
 * Items are never handled at the same time, so a function that changes a variable gives the same
 * result on every VM. While the calls settle at once, so does the whole array.
 */
import type { FunctionDefinition } from './function-registry.js';
import type { CallOutcome } from './function-dispatcher.js';
/** The same limit as `for each` of Structured Data. */
export declare const MAX_LIST_ITEMS = 1000;
export type ArrayOperation = 'map' | 'flatMap' | 'filter' | 'find' | 'findIndex' | 'findLast' | 'findLastIndex' | 'some' | 'every' | 'forEach' | 'groupBy' | 'toSorted' | 'reduce' | 'reduceRight';
export interface ArrayFunctionRequest {
    operation: ArrayOperation;
    /** JSON text of the array. */
    list: string;
    /** `last function error` before this block: the likely reason for a list that is empty text. */
    previousError?: string;
    /** Where `reduce` and `reduceRight` start. */
    initial?: unknown;
    definition: Pick<FunctionDefinition, 'name' | 'parameters'>;
    call(args: Record<string, unknown>): CallOutcome;
    /** Asked after waiting for a call: false when the calling script is gone, so no further item runs. */
    isCallerRunning?(): boolean;
}
/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
export declare function applyToList(request: ArrayFunctionRequest): CallOutcome;
/** Reads a JSON array from block text. */
export declare function parseList(text: string, previousError?: string, limit?: number): unknown[];
