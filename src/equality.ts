/**
 * Whether two values of blocks are the same.
 *
 * A project cannot see whether a value is the number 3 or the text "3", and the VM changes one into the other
 * on its own, so numbers, true and false are compared by the text they show. That text has to be the same to
 * the letter: "Apple" is not "apple", and "1.0" is not "1".
 */
import {parseJsonOrText} from './function-dispatcher.js';

/** An array or an object from JSON text; anything else stays the text it is. */
function readCompared(text: string): unknown {
  const value = parseJsonOrText(text);
  return isNested(value) ? value : text;
}

/**
 * An item of a Scratch list as an array holds it. Only text that a number shows itself becomes one, so that
 * "007" and the digits of a long identification number stay as they are.
 */
export function readItem(text: string): unknown {
  const value = parseJsonOrText(text);
  return isNested(value) || typeof value === 'boolean' || (typeof value === 'number' && String(value) === text) ? value : text;
}

/** Compares arrays and objects at every depth. The order of the keys of an object does not matter. */
export function deepEqual(left: string, right: string): boolean {
  return sameDeep(readCompared(left), readCompared(right));
}

/**
 * Compares one level of arrays and objects. As in JavaScript, where two arrays made separately are not the
 * same, an array or object inside is never equal to another: JSON text has no identity to compare.
 */
export function shallowEqual(left: string, right: string): boolean {
  return sameContents(readCompared(left), readCompared(right), sameText);
}

function sameDeep(left: unknown, right: unknown): boolean {
  return sameContents(left, right, sameDeep);
}

function sameContents(left: unknown, right: unknown, same: (left: unknown, right: unknown) => boolean): boolean {
  if (!isNested(left) || !isNested(right)) return sameText(left, right);
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length && left.every((item, index) => same(item, right[index]));
  }
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && same(left[key], right[key]));
}

function sameText(left: unknown, right: unknown): boolean {
  if (isNested(left) || isNested(right)) return false;
  // `null` is not the text "null".
  if (left === null || right === null) return left === right;
  return String(left) === String(right);
}

function isNested(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
