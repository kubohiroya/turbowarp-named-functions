/**
 * The methods of a JavaScript array that take a function, with a named function as the callback.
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
export type ArrayOperation = 'map' | 'flatMap' | 'filter' | 'find' | 'findIndex' | 'findLast' | 'findLastIndex' | 'some' | 'every' | 'forEach' | 'groupBy' | 'toSorted' | 'reduce' | 'reduceRight';
export interface ArrayFunctionRequest {
    operation: ArrayOperation;
    /** JSON text of the array. */
    list: string;
    /** `last function error` before this block: the likely reason for a list that is empty text. */
    previousError?: string;
    /** Where `reduce` and `reduceRight` start. Left out, they start with their first item. */
    initial?: unknown;
    definition: Pick<FunctionDefinition, 'name' | 'parameters'>;
    call(args: Record<string, unknown>): CallOutcome;
    /** Resolves after the next frame. */
    nextFrame(): Promise<void>;
    /** Asked after waiting for a call or a frame: false when the calling script is gone, so no further item runs. */
    isCallerRunning?(): boolean;
}
/** One call: its arguments in order, and what it is for, to name in an error. */
interface Call {
    values: [unknown, unknown];
    where: string;
}
/** Yields each call it needs and is resumed with the result, now or later. */
type Method = Generator<Call, unknown, unknown>;
/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
export declare function applyToList(request: ArrayFunctionRequest): CallOutcome;
/** Two values to compare with a function that returns true when they are the same. */
export type CompareRequest = Omit<ArrayFunctionRequest, 'operation' | 'list' | 'previousError' | 'initial'> & {
    left: unknown;
    right: unknown;
};
/**
 * Gives the function the items of two arrays in pairs, up to the first pair that differs. Arrays of different
 * lengths, and an array and another value, differ without a call. Two other values are given as they are.
 */
export declare function compareWith(request: CompareRequest): CallOutcome;
export declare function methodFor(request: Pick<ArrayFunctionRequest, 'operation' | 'initial'> & {
    definition: {
        name: string;
    };
}, items: readonly unknown[]): Method;
/** Reads a JSON array from block text. */
export declare function parseList(text: string, previousError?: string): unknown[];
/** The first two arguments of the function, in the order of its definition. */
export declare function argumentNames(operation: ArrayOperation | 'equals', { name, parameters }: ArrayFunctionRequest['definition']): string[];
export {};
