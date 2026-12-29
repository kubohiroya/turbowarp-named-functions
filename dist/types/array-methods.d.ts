export type PlainArrayMethod = 'length' | 'toReversed' | 'toSorted' | 'keys' | 'values' | 'entries' | 'pop' | 'shift' | 'toString' | 'toLocaleString';
export type ValueArrayMethod = 'at' | 'concat' | 'push' | 'unshift' | 'flat' | 'indexOf' | 'join' | 'lastIndexOf';
export declare function plainMethod(items: readonly unknown[], method: string): unknown;
/** `text` is the value as the block holds it. */
export declare function valueMethod(items: readonly unknown[], method: string, text: string): unknown;
/** `indexOf` and `lastIndexOf` with the number of the item to start at; empty for the usual end. */
export declare function searchFrom(items: readonly unknown[], method: string, text: string, start: string): number;
export declare function fill(items: readonly unknown[], value: string, start: string, end: string): unknown[];
export declare function copyWithin(items: readonly unknown[], target: string, start: string, end: string): unknown[];
/**
 * `Array.from`: the characters of a text, or the items of an array or of an object such as {"length":3}.
 * A block cannot tell the number 123 from the text, so it has three characters too.
 */
export declare function arrayFrom(text: string): unknown[];
export declare function isArray(text: string): boolean;
export declare function includes(items: readonly unknown[], text: string): boolean;
/** An empty `end` means the end of the array. */
export declare function slice(items: readonly unknown[], start: string, end: string): unknown[];
/** `inserted` is a JSON array of the items to put in; empty for none. */
export declare function toSpliced(items: readonly unknown[], start: string, count: string, inserted: string): unknown[];
/** `with` of JavaScript: a copy in which one item is replaced. */
export declare function withItem(items: readonly unknown[], index: string, value: string): unknown[];
