/**
 * The methods of a JavaScript array that take a function, with a named function as the callback.
 *
 * Items are never handled at the same time, so a function that changes a variable gives the same
 * result on every VM. While the calls settle at once, so does the whole array.
 */
import type {FunctionDefinition} from './function-registry.js';
import type {CallOutcome} from './function-dispatcher.js';

/** The same limit as `for each` of Structured Data. */
export const MAX_LIST_ITEMS = 1000;

export type ArrayOperation =
  | 'map' | 'flatMap' | 'filter' | 'find' | 'findIndex' | 'findLast' | 'findLastIndex' | 'some' | 'every'
  | 'forEach' | 'groupBy' | 'toSorted' | 'reduce' | 'reduceRight';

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

/** One call: its arguments in order, and what it is for, to name in an error. */
interface Call {
  values: [unknown, unknown];
  where: string;
}
/** Yields each call it needs and is resumed with the result, now or later. */
type Method = Generator<Call, unknown, unknown>;

/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
export function applyToList(request: ArrayFunctionRequest): CallOutcome {
  const items = parseList(request.list, request.previousError, MAX_LIST_ITEMS);
  const names = argumentNames(request);
  return run(methodFor(request, items), ({values}) =>
    // Not a literal: an argument may be called `__proto__`.
    request.call(Object.fromEntries(names.map((name, at) => [name, values[at]]))), request.isCallerRunning);
}

function methodFor({operation, initial, definition: {name}}: ArrayFunctionRequest, items: readonly unknown[]): Method {
  const expected = (what: string, value: unknown) =>
    new Error(`${operation} needs ${what} from ${name}, not ${JSON.stringify(value ?? null)}.`);
  const forItem = (index: number): Call => ({values: [items[index], index], where: `Item ${index} (from 0)`});
  const test = function* (index: number): Generator<Call, boolean, unknown> {
    const result = yield forItem(index);
    if (typeof result !== 'boolean') throw expected('true or false', result);
    return result;
  };
  /** The number of the first item, in the given direction, for which the function returns `wanted`, or -1. */
  const search = function* (wanted: boolean, backwards = false): Generator<Call, number, unknown> {
    for (let count = 0; count < items.length; count++) {
      const index = backwards ? items.length - 1 - count : count;
      if ((yield* test(index)) === wanted) return index;
    }
    return -1;
  };
  const compare = function* (left: unknown, right: unknown): Generator<Call, number, unknown> {
    const result = yield {values: [left, right], where: `Comparing ${JSON.stringify(left)} and ${JSON.stringify(right)}`};
    if (typeof result !== 'number') throw expected('a number', result);
    return result;
  };

  const methods: Record<ArrayOperation, () => Method> = {
    *map() {
      const results: unknown[] = [];
      for (const index of items.keys()) results.push((yield forItem(index)) ?? null);
      return results;
    },
    *flatMap() {
      const results: unknown[] = [];
      for (const index of items.keys()) {
        const result = (yield forItem(index)) ?? null;
        if (Array.isArray(result)) results.push(...(result as unknown[]));
        else results.push(result);
      }
      return results;
    },
    *filter() {
      const results: unknown[] = [];
      for (const index of items.keys()) if (yield* test(index)) results.push(items[index]);
      return results;
    },
    *find() {
      return items[yield* search(true)];
    },
    *findIndex() {
      return yield* search(true);
    },
    *findLast() {
      return items[yield* search(true, true)];
    },
    *findLastIndex() {
      return yield* search(true, true);
    },
    *some() {
      return (yield* search(true)) !== -1;
    },
    *every() {
      return (yield* search(false)) === -1;
    },
    *forEach() {
      for (const index of items.keys()) yield forItem(index);
      return undefined;
    },
    *groupBy() {
      const groups = new Map<string, unknown[]>();
      for (const index of items.keys()) {
        const result = yield forItem(index);
        if (typeof result === 'object' || result === undefined) throw expected('text, a number, true or false', result);
        const key = String(result);
        const group = groups.get(key);
        if (group) group.push(items[index]);
        else groups.set(key, [items[index]]);
      }
      return Object.fromEntries(groups);
    },
    *toSorted() {
      // A stable merge sort: the sort of JavaScript cannot wait for a function.
      let sorted = [...items];
      for (let width = 1; width < sorted.length; width *= 2) {
        const merged: unknown[] = [];
        for (let start = 0; start < sorted.length; start += 2 * width) {
          const left = sorted.slice(start, start + width);
          const right = sorted.slice(start + width, start + 2 * width);
          let l = 0;
          let r = 0;
          while (l < left.length && r < right.length) {
            merged.push((yield* compare(left[l], right[r])) > 0 ? right[r++] : left[l++]);
          }
          merged.push(...left.slice(l), ...right.slice(r));
        }
        sorted = merged;
      }
      return sorted;
    },
    *reduce() {
      let result = initial;
      for (const index of items.keys()) result = yield {...forItem(index), values: [result, items[index]]};
      return result;
    },
    *reduceRight() {
      let result = initial;
      for (let index = items.length - 1; index >= 0; index--) {
        result = yield {...forItem(index), values: [result, items[index]]};
      }
      return result;
    }
  };
  return methods[operation]();
}

/** Makes the calls of a method one after another, and returns at once unless one has to be waited for. */
function run(method: Method, call: (request: Call) => CallOutcome, isCallerRunning?: () => boolean): CallOutcome {
  let where = '';
  const failed = (error: unknown): Error => {
    const message = error instanceof Error ? error.message : String(error);
    return new Error(where ? `${where}: ${message}` : message);
  };
  const advance = (given?: unknown): CallOutcome => {
    try {
      for (let step = method.next(given); ; ) {
        if (step.done) return {state: 'fulfilled', value: step.value};
        where = step.value.where;
        const outcome = call(step.value);
        if (outcome.state === 'pending') return {state: 'pending', promise: outcome.promise.then(resume, fail)};
        if (outcome.state === 'rejected') throw outcome.error;
        step = method.next(outcome.value);
      }
    } catch (error) {
      return {state: 'rejected', error: failed(error)};
    }
  };
  const fail = (error: unknown): never => {
    throw failed(error);
  };
  const resume = (value: unknown): unknown => {
    if (isCallerRunning && !isCallerRunning()) throw new Error('The calling script was stopped.');
    const outcome = advance(value);
    if (outcome.state === 'fulfilled') return outcome.value;
    if (outcome.state === 'rejected') throw outcome.error;
    return outcome.promise;
  };
  return advance();
}

const EMPTY_LIST = 'The list is empty text. The function error before this was: ';

/** Reads a JSON array from block text. */
export function parseList(text: string, previousError = '', limit = Infinity): unknown[] {
  // A block that failed reports empty text. The error may also be an older one, so it is only quoted.
  if (text === '' && previousError !== '') {
    throw new Error(previousError.startsWith(EMPTY_LIST) ? previousError : EMPTY_LIST + previousError);
  }
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    // Reported below, like any other value that is not an array.
  }
  if (!Array.isArray(list)) throw new Error('The list must be a JSON array, such as [1,2,3].');
  if (list.length > limit) {
    throw new Error(`The list has ${list.length} items; the limit is ${limit}.`);
  }
  return list;
}

const GIVEN: Partial<Record<ArrayOperation, [number, string]>> = {
  reduce: [2, 'the result so far and an item'],
  reduceRight: [2, 'the result so far and an item'],
  toSorted: [2, 'two items to compare']
};

/** The first two arguments of the function, in the order of its definition. */
function argumentNames({operation, definition: {name, parameters}}: ArrayFunctionRequest): string[] {
  const {properties, required} = parameters as {properties?: unknown; required?: unknown};
  const names = typeof properties === 'object' && properties !== null ? Object.keys(properties) : [];
  const [needed, given] = GIVEN[operation] ?? [1, 'an item and its number'];
  if (names.length < needed) {
    throw new Error(`${operation} gives a function ${given}, but ${name} has ${names.length || 'no'} argument${names.length === 1 ? '' : 's'}.`);
  }
  const missing = names.slice(2).filter((argument) => Array.isArray(required) && required.includes(argument));
  if (missing.length > 0) {
    throw new Error(`${operation} gives a function ${given}, but ${name} also needs ${missing.join(', ')}.`);
  }
  return names.slice(0, 2);
}
