export type PlainArrayMethod = 'length' | 'toReversed' | 'toSorted' | 'keys' | 'entries';
export type ValueArrayMethod = 'at' | 'concat' | 'flat' | 'indexOf' | 'join' | 'lastIndexOf';
export declare function plainMethod(items: readonly unknown[], method: string): unknown;
/** `text` is the value as the block holds it. */
export declare function valueMethod(items: readonly unknown[], method: string, text: string): unknown;
export declare function includes(items: readonly unknown[], text: string): boolean;
/** An empty `end` means the end of the array. */
export declare function slice(items: readonly unknown[], start: string, end: string): unknown[];
/** `inserted` is a JSON array of the items to put in; empty for none. */
export declare function toSpliced(items: readonly unknown[], start: string, count: string, inserted: string): unknown[];
/** `with` of JavaScript: a copy in which one item is replaced. */
export declare function withItem(items: readonly unknown[], index: string, value: string): unknown[];
