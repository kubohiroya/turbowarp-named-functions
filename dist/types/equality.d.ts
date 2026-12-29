/**
 * An item of a Scratch list as an array holds it. Only text that a number shows itself becomes one, so that
 * "007" and the digits of a long identification number stay as they are.
 */
export declare function readItem(text: string): unknown;
/** Compares arrays and objects at every depth. The order of the keys of an object does not matter. */
export declare function deepEqual(left: string, right: string): boolean;
/**
 * Compares one level of arrays and objects. As in JavaScript, where two arrays made separately are not the
 * same, an array or object inside is never equal to another: JSON text has no identity to compare.
 */
export declare function shallowEqual(left: string, right: string): boolean;
