/**
 * The methods of a JavaScript array that take no function. They work on JSON values: nothing changes the
 * given array, and two objects or arrays are the same when their contents are.
 */
import {parseJsonOrText, toScratchValue} from './function-dispatcher.js';

export type PlainArrayMethod = 'length' | 'toReversed' | 'toSorted' | 'keys' | 'entries';
export type ValueArrayMethod = 'at' | 'concat' | 'flat' | 'indexOf' | 'join' | 'lastIndexOf';

export function plainMethod(items: readonly unknown[], method: string): unknown {
  switch (method as PlainArrayMethod) {
    case 'length':
      return items.length;
    case 'toReversed':
      return [...items].reverse();
    case 'toSorted':
      // Without a function, JavaScript compares items as text: [1, 10, 9].
      return [...items].sort();
    case 'keys':
      return [...items.keys()];
    case 'entries':
      return [...items.entries()];
    default:
      throw new Error(`Unknown array method: ${method}`);
  }
}

/** `text` is the value as the block holds it. */
export function valueMethod(items: readonly unknown[], method: string, text: string): unknown {
  switch (method as ValueArrayMethod) {
    case 'at':
      return items.at(integer(text, 'at needs the number of an item'));
    case 'concat':
      return items.concat(parseJsonOrText(text));
    case 'flat':
      return (items as unknown[]).flat(text.trim() === 'Infinity' ? Infinity : integer(text, 'flat needs a depth', 1));
    case 'indexOf':
      return items.findIndex(sameAs(text));
    case 'lastIndexOf':
      return lastIndex(items, sameAs(text));
    case 'join':
      // The separator is text as it is: a space must stay one.
      return items.map((item) => String(toScratchValue(item))).join(text);
    default:
      throw new Error(`Unknown array method: ${method}`);
  }
}

export function includes(items: readonly unknown[], text: string): boolean {
  return items.some(sameAs(text));
}

/** An empty `end` means the end of the array. */
export function slice(items: readonly unknown[], start: string, end: string): unknown[] {
  return items.slice(
    integer(start, 'slice needs a start', 0),
    integer(end, 'slice needs an end', items.length)
  );
}

/** `inserted` is a JSON array of the items to put in; empty for none. */
export function toSpliced(items: readonly unknown[], start: string, count: string, inserted: string): unknown[] {
  const added = inserted.trim() === '' ? [] : parseJsonOrText(inserted);
  if (!Array.isArray(added)) throw new Error('The items to insert must be a JSON array, such as ["a"].');
  const result = [...items];
  result.splice(integer(start, 'splice needs a start'), integer(count, 'splice needs how many items to remove'), ...(added as unknown[]));
  return result;
}

/** `with` of JavaScript: a copy in which one item is replaced. */
export function withItem(items: readonly unknown[], index: string, value: string): unknown[] {
  const given = integer(index, 'with needs the number of an item');
  const at = given < 0 ? items.length + given : given;
  if (at < 0 || at >= items.length) throw new Error(`There is no item ${given}; the list has ${items.length} (from 0).`);
  const result = [...items];
  result[at] = parseJsonOrText(value);
  return result;
}

function lastIndex(items: readonly unknown[], matches: (item: unknown) => boolean): number {
  let index = items.length - 1;
  while (index >= 0 && !matches(items[index])) index--;
  return index;
}

function sameAs(text: string): (item: unknown) => boolean {
  const wanted = canonical(parseJsonOrText(text));
  return (item) => canonical(item) === wanted;
}

/** JSON text in which the order of an object's keys does not matter. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const entries = Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`);
  return `{${entries.sort().join(',')}}`;
}

/** A whole number, cut off as JavaScript does. Text that is not a number is an error, not 0. */
function integer(text: string, problem: string, whenEmpty?: number): number {
  if (text.trim() === '' && whenEmpty !== undefined) return whenEmpty;
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) throw new Error(`${problem}, not ${JSON.stringify(text)}.`);
  return Math.trunc(value);
}
