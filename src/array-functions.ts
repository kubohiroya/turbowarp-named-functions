/**
 * The methods of a JavaScript array that take a function, with a named function as the callback.
 *
 * Items are never handled at the same time, so a function that changes a variable gives the same
 * result on every VM. While the calls settle at once, so does the whole array, unless that takes longer
 * than `SLICE_MS`; the rest then runs on later frames. The number of items is not limited.
 */
import {CallFailure} from './call-result.js';
import type {FunctionDefinition} from './function-registry.js';
import type {CallOutcome} from './function-dispatcher.js';

/**
 * How long items are handled before the project gets a frame, so that the stage is redrawn and the stop
 * button works. The VM gives a script that runs without screen refresh the same time.
 */
export const SLICE_MS = 500;

export type ArrayOperation =
  | 'map' | 'flatMap' | 'filter' | 'find' | 'findIndex' | 'findLast' | 'findLastIndex' | 'some' | 'every'
  | 'forEach' | 'groupBy' | 'toSorted' | 'reduce' | 'reduceRight';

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
export function applyToList(request: ArrayFunctionRequest): CallOutcome {
  const items = parseList(request.list, request.previousError);
  const names = argumentNames(request.operation, request.definition);
  return run(methodFor(request, items), ({values}) =>
    // Not a literal: an argument may be called `__proto__`.
    request.call(Object.fromEntries(names.map((name, at) => [name, values[at]]))), request);
}

/** Two values to compare with a function that returns true when they are the same. */
export type CompareRequest = Omit<ArrayFunctionRequest, 'operation' | 'list' | 'previousError' | 'initial'> & {
  left: unknown;
  right: unknown;
};

/**
 * Gives the function the items of two arrays in pairs, up to the first pair that differs. Arrays of different
 * lengths, and an array and another value, differ without a call. Two other values are given as they are.
 */
export function compareWith(request: CompareRequest): CallOutcome {
  const {left, right, definition} = request;
  const names = argumentNames('equals', definition);
  const method = function* (): Method {
    const lists = Array.isArray(left) && Array.isArray(right);
    if (!lists && (Array.isArray(left) || Array.isArray(right))) return false;
    const pairs = lists ? [left as unknown[], right as unknown[]] : [[left], [right]];
    if (pairs[0]!.length !== pairs[1]!.length) return false;
    for (const [index, item] of pairs[0]!.entries()) {
      const result = yield {values: [item, pairs[1]![index]], where: lists ? `Item ${index} (from 0)` : ''};
      if (typeof result !== 'boolean') {
        throw new Error(`equals needs true or false from ${definition.name}, not ${JSON.stringify(result ?? null)}.`);
      }
      if (!result) return false;
    }
    return true;
  };
  return run(method(), ({values}) => request.call(Object.fromEntries(names.map((name, at) => [name, values[at]]))), request);
}

export function methodFor(
  request: Pick<ArrayFunctionRequest, 'operation' | 'initial'> & {definition: {name: string}},
  items: readonly unknown[]
): Method {
  const {operation, initial, definition: {name}} = request;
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

  const reduce = function* (order: number[]): Method {
    let result = initial;
    if (!Object.hasOwn(request, 'initial')) {
      if (order.length === 0) throw new Error(`${operation} of an empty array needs an initial value.`);
      result = items[order.shift()!];
    }
    for (const index of order) result = yield {...forItem(index), values: [result, items[index]]};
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
        // Not `push(...result)`: a long array does not fit in the arguments of one call.
        if (Array.isArray(result)) for (const item of result as unknown[]) results.push(item);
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
          while (l < left.length) merged.push(left[l++]);
          while (r < right.length) merged.push(right[r++]);
        }
        sorted = merged;
      }
      return sorted;
    },
    reduce: () => reduce([...items.keys()]),
    reduceRight: () => reduce([...items.keys()].reverse())
  };
  return methods[operation]();
}

/** Makes the calls of a method one after another, and returns at once unless a call or a frame has to be waited for. */
function run(
  method: Method,
  call: (request: Call) => CallOutcome,
  {nextFrame, isCallerRunning}: Pick<ArrayFunctionRequest, 'nextFrame' | 'isCallerRunning'>
): CallOutcome {
  let step: IteratorResult<Call, unknown>;
  let where = '';
  const take = (value?: unknown): void => {
    step = method.next(value);
  };
  const fail = (error: unknown): never => {
    // Whoever catches what a function threw wants it as it was.
    if (error instanceof CallFailure && error.code === 'THROWN') throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(where ? `${where}: ${message}` : message);
  };

  /** Makes calls until something has to be waited for. Throws when one fails. */
  const advance = (): (() => Promise<void>) | null => {
    const started = performance.now();
    while (!step.done) {
      try {
        where = step.value.where;
        const outcome = call(step.value);
        if (outcome.state === 'pending') return () => outcome.promise.then(take).catch(fail);
        if (outcome.state === 'rejected') throw outcome.error;
        take(outcome.value);
      } catch (error) {
        fail(error);
      }
      // Asked after a call, so that every turn makes progress.
      if (!step.done && performance.now() - started > SLICE_MS) return nextFrame;
    }
    return null;
  };
  const finish = async (first: () => Promise<void>): Promise<unknown> => {
    for (let wait: (() => Promise<void>) | null = first; wait; wait = advance()) {
      await wait();
      if (isCallerRunning && !isCallerRunning()) throw new Error('The calling script was stopped.');
    }
    return step.value;
  };

  try {
    take();
    const wait = advance();
    return wait ? {state: 'pending', promise: finish(wait)} : {state: 'fulfilled', value: step!.value};
  } catch (error) {
    return {state: 'rejected', error: error as Error};
  }
}

const EMPTY_LIST = 'The list is empty text. The function error before this was: ';

/** Reads a JSON array from block text. */
export function parseList(text: string, previousError = ''): unknown[] {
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
  return list;
}

const GIVEN: Partial<Record<ArrayOperation | 'equals', [number, string]>> = {
  reduce: [2, 'the result so far and an item'],
  reduceRight: [2, 'the result so far and an item'],
  toSorted: [2, 'two items to compare'],
  equals: [2, 'two values to compare']
};

/** The first two arguments of the function, in the order of its definition. */
export function argumentNames(operation: ArrayOperation | 'equals', {name, parameters}: ArrayFunctionRequest['definition']): string[] {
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
