/**
 * `map`, `filter`, and `reduce`: a named function applied to every item of an array, in order.
 *
 * Items are never handled at the same time, so a function that changes a variable gives the same
 * result on every VM. While the calls settle at once, so does the whole array.
 */
import type {FunctionDefinition} from './function-registry.js';
import type {CallOutcome} from './function-dispatcher.js';

/** The same limit as `for each` of Structured Data. */
export const MAX_LIST_ITEMS = 1000;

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
  /** Asked after waiting for a call: false when the calling script is gone, so no further item runs. */
  isCallerRunning?(): boolean;
}

/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
export function applyToList(request: ArrayFunctionRequest): CallOutcome {
  const {operation, call, isCallerRunning} = request;
  const items = parseList(request.list, request.previousError);
  const [first, second] = argumentNames(request);
  const results: unknown[] = [];
  let accumulated = request.initial;
  let index = 0;

  const argumentsForItem = (): Record<string, unknown> => {
    const values = operation === 'reduce' ? [accumulated, items[index]] : [items[index], index];
    // Not a literal: an argument may be called `__proto__`.
    return Object.fromEntries([first, second].flatMap((name, at) => (name === undefined ? [] : [[name, values[at]]])));
  };
  const take = (value: unknown): void => {
    if (operation === 'reduce') {
      accumulated = value;
    } else if (operation === 'map') {
      results.push(value ?? null);
    } else {
      if (typeof value !== 'boolean') {
        throw new Error(`filter needs true or false from ${request.definition.name}, not ${JSON.stringify(value ?? null)}.`);
      }
      if (value) results.push(items[index]);
    }
    index += 1;
  };
  const failed = (error: unknown): Error =>
    new Error(`Item ${index} (from 0): ${error instanceof Error ? error.message : String(error)}`);

  /** Handles items until a call has to be waited for. */
  const run = (): CallOutcome => {
    while (index < items.length) {
      try {
        const outcome = call(argumentsForItem());
        if (outcome.state === 'pending') return {state: 'pending', promise: outcome.promise.then(resume, fail)};
        if (outcome.state === 'rejected') throw outcome.error;
        take(outcome.value);
      } catch (error) {
        return {state: 'rejected', error: failed(error)};
      }
    }
    return {state: 'fulfilled', value: operation === 'reduce' ? accumulated : results};
  };
  const fail = (error: unknown): never => {
    throw failed(error);
  };
  const resume = (value: unknown): unknown => {
    try {
      take(value);
    } catch (error) {
      return fail(error);
    }
    if (isCallerRunning && !isCallerRunning()) throw new Error('The calling script was stopped.');
    const outcome = run();
    if (outcome.state === 'fulfilled') return outcome.value;
    if (outcome.state === 'rejected') throw outcome.error;
    return outcome.promise;
  };
  return run();
}

const EMPTY_LIST = 'The list is empty text. The function error before this was: ';

function parseList(text: string, previousError = ''): unknown[] {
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
  if (list.length > MAX_LIST_ITEMS) {
    throw new Error(`The list has ${list.length} items; the limit is ${MAX_LIST_ITEMS}.`);
  }
  return list;
}

/** The first two arguments of the function, in the order of its definition. */
function argumentNames({operation, definition: {name, parameters}}: ArrayFunctionRequest): string[] {
  const {properties, required} = parameters as {properties?: unknown; required?: unknown};
  const names = typeof properties === 'object' && properties !== null ? Object.keys(properties) : [];
  const [needed, given] = operation === 'reduce'
    ? [2, 'the result so far and an item']
    : [1, 'an item and its number'];
  if (names.length < needed) {
    throw new Error(`${operation} gives a function ${given}, but ${name} has ${names.length || 'no'} argument${names.length === 1 ? '' : 's'}.`);
  }
  const missing = names.slice(2).filter((argument) => Array.isArray(required) && required.includes(argument));
  if (missing.length > 0) {
    throw new Error(`${operation} gives a function ${given}, but ${name} also needs ${missing.join(', ')}.`);
  }
  return names.slice(0, 2);
}
