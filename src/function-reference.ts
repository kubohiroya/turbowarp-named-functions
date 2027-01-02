/**
 * Functions as values.
 *
 * A function value is a reference, `{"$function": "add"}`, so it can be kept in a variable, a list, or a
 * saved project as JSON text. A reference to a function of one sprite also names that sprite, because
 * another sprite may have a different function of the same name. What a function takes and returns is
 * read from its definition, never from the reference.
 *
 * JSON Schema has no type for functions. A schema says that a value must be one with the keyword
 * `x-function`, which validators that do not know it ignore:
 *
 *   {"x-function": {"args": [{"type": "number"}], "returns": {"type": "number"}}}
 *
 * `args` is a list because functions are matched by position: `compare(a, b)` and `compare(x, y)` fit
 * the same signature.
 */
import {anonymousReferenceName} from './anonymous-functions.js';
import type {Awaited} from './await-branches.js';
import {functionKey, readFunctionKey} from './function-id.js';
import {resolveFunction, sameSprite, type FunctionDefinition, type ResolvedFunction} from './function-registry.js';
import type {RuntimeTarget} from './runtime-types.js';
import {FUNCTION_TYPE_KEYWORD} from './schema-validator.js';

type Schema = Record<string, unknown>;

export interface FunctionRef {
  $function: string;
  /** The sprite that defines the function, when only that sprite can call it. */
  sprite?: string;
  /** What a function without a name keeps from the script that made it. */
  with?: Captured;
}

/** Values from around a function without a name, as they were when its block ran. */
export interface Captured {
  /** Arguments of the functions around it, by name. */
  args?: Record<string, unknown>;
  /** `current item` and its number. */
  item?: readonly [value: unknown, number: number];
  /** `awaited result` or `reason of the failure`. */
  awaited?: Awaited;
  /** Variables of the scopes of Named Values around it, by name. */
  scope?: Record<string, unknown>;
}

export function toFunctionRef(
  definition: Pick<FunctionDefinition, 'name' | 'scope' | 'targetName'> & Partial<Pick<FunctionDefinition, 'anonymous' | 'id'>>
): FunctionRef {
  if (definition.anonymous) {
    return {$function: anonymousReferenceName(definition.anonymous.id), sprite: definition.targetName};
  }
  if (definition.id !== undefined) return {$function: functionKey(definition)};
  return definition.scope === 'global'
    ? {$function: definition.name}
    : {$function: definition.name, sprite: definition.targetName};
}

/** Reads a reference from JSON or from its text; null for anything else, such as a plain function name. */
export function readFunctionRef(value: unknown): FunctionRef | null {
  let candidate = value;
  if (typeof value === 'string') {
    // A function name never starts with a brace.
    if (!value.trimStart().startsWith('{')) return null;
    try {
      candidate = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  const {$function: name, sprite, with: kept} = asRecord(candidate) ?? {};
  if (typeof name !== 'string' || (sprite !== undefined && typeof sprite !== 'string')) return null;
  const captured = readCaptured(kept);
  return {$function: name, ...(sprite === undefined ? {} : {sprite}), ...(captured ? {with: captured} : {})};
}

function readCaptured(value: unknown): Captured | undefined {
  const {args, item, awaited, scope} = asRecord(value) ?? {};
  const named = asRecord(args);
  const variables = asRecord(scope);
  const loop = Array.isArray(item) && typeof item[1] === 'number' ? [item[0] as unknown, item[1]] as const : undefined;
  const settled = readAwaited(awaited);
  return named || loop || settled || variables
    ? {...(named ? {args: named} : {}), ...(loop ? {item: loop} : {}), ...(settled ? {awaited: settled} : {}), ...(variables ? {scope: variables} : {})}
    : undefined;
}

function readAwaited(value: unknown): Awaited | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  if (typeof record.error === 'string') return {error: record.error};
  return Object.hasOwn(record, 'value') ? {value: record.value} : undefined;
}

/** As `resolveFunction`, for a reference: it never finds another sprite's function of the same name. */
export function resolveFunctionRef(
  functions: readonly FunctionDefinition[],
  ref: FunctionRef,
  caller?: RuntimeTarget
): ResolvedFunction | undefined {
  if (ref.sprite !== undefined) {
    const own = functions.find((definition) =>
      definition.scope === 'sprite' && definition.name === ref.$function && definition.targetName === ref.sprite
    );
    if (own) return caller && sameSprite(own.target, caller) ? {definition: own, runAs: caller} : undefined;
  }
  // The function may have been made available to all sprites after the reference was stored.
  const found = resolveFunction(functions, ref.$function, readFunctionKey(ref.$function) ? caller : undefined);
  return found && (ref.sprite === undefined || found.definition.targetName === ref.sprite) ? found : undefined;
}

/** Turns arguments given as a list into named ones, in the order of the definition. Extra ones are dropped. */
export function namedArguments(args: unknown, {parameters}: Pick<FunctionDefinition, 'parameters'>): unknown {
  const names = Object.keys(asRecord(parameters.properties) ?? {});
  // Without declared arguments there is no order, and the list is refused like any other wrong value.
  if (!Array.isArray(args) || (names.length === 0 && args.length > 0)) return args;
  // Not a literal: an argument may be called `__proto__`.
  return Object.fromEntries(names.slice(0, args.length).map((name, index) => [name, args[index] as unknown]));
}

/** Whether a schema asks for a function anywhere. */
export function hasFunctionType(schema: unknown): boolean {
  const rule = asRecord(schema);
  if (!rule) return false;
  return rule[FUNCTION_TYPE_KEYWORD] !== undefined ||
    hasFunctionType(rule.items) ||
    Object.values(asRecord(rule.properties) ?? {}).some(hasFunctionType);
}

/**
 * Checks every function inside a value against the signature its schema asks for. `resolve` finds a
 * function as the script that receives the value would.
 */
export function checkFunctionValues(
  value: unknown,
  schema: Schema,
  resolve: (ref: FunctionRef) => FunctionDefinition | string,
  path = '$'
): string[] {
  const expected = asRecord(schema[FUNCTION_TYPE_KEYWORD]);
  if (expected) {
    const ref = readFunctionRef(typeof value === 'string' ? null : value);
    if (!ref) return [`${path} must be a function, such as {"$function":"add"}`];
    const definition = resolve(ref);
    if (typeof definition === 'string') return [`${path}: ${definition}`];
    const issue = signatureIssue(signatureOf(definition), expected);
    return issue ? [`${path}: function ${definition.name} does not fit: ${issue}`] : [];
  }
  if (Array.isArray(value)) {
    const items = asRecord(schema.items);
    return items ? value.flatMap((item, index) => checkFunctionValues(item, items, resolve, `${path}[${index}]`)) : [];
  }
  const object = asRecord(value);
  const properties = asRecord(schema.properties);
  if (!object || !properties) return [];
  return Object.entries(properties).flatMap(([name, rule]) =>
    Object.hasOwn(object, name) ? checkFunctionValues(object[name], rule as Schema, resolve, `${path}.${name}`) : []
  );
}

interface Signature {
  parameters: {name: string; schema: Schema; required: boolean}[];
  returns: Schema | undefined;
  /** Set where the result cannot be declared, so that lacking a declaration says nothing. */
  undeclared?: boolean;
}

function signatureOf({parameters, returns, anonymous}: Pick<FunctionDefinition, 'parameters' | 'returns' | 'anonymous'>): Signature {
  const required = Array.isArray(parameters.required) ? parameters.required : [];
  return {
    parameters: Object.entries(asRecord(parameters.properties) ?? {})
      .map(([name, schema]) => ({name, schema: schema as Schema, required: required.includes(name)})),
    returns,
    undeclared: anonymous !== undefined
  };
}

function signatureOfType(type: Schema): Signature {
  return {
    parameters: ((type.args as Schema[] | undefined) ?? [])
      .map((schema, index) => ({name: String(index + 1), schema, required: true})),
    returns: asRecord(type.returns) ?? undefined
  };
}

/** Why a function cannot be used where `expected` is asked for, or null when nothing speaks against it. */
function signatureIssue(actual: Signature, expected: Schema): string | null {
  const given = expected.args as Schema[] | undefined;
  if (given) {
    const missing = actual.parameters.slice(given.length).filter(({required}) => required);
    if (missing.length > 0) {
      return `it is given ${given.length} argument${given.length === 1 ? '' : 's'}, but also needs ${missing.map(({name}) => name).join(', ')}`;
    }
    for (const [index, {name, schema}] of actual.parameters.slice(0, given.length).entries()) {
      // Each call checks its arguments, so only a declared mismatch is refused here.
      const issue = typeIssue(given[index]!, schema, `argument ${name}`, false);
      if (issue) return issue;
    }
  }
  const returns = asRecord(expected.returns);
  return returns && !actual.undeclared ? typeIssue(actual.returns ?? {}, returns, 'its result', true) : null;
}

/**
 * Why a value described by `from` may not suit `to`. Types are compared, not limits or allowed values.
 * With `strict`, a type that `from` leaves out is an issue too, because nothing checks it later.
 */
function typeIssue(from: Schema, to: Schema, what: string, strict: boolean): string | null {
  const wanted = asRecord(to[FUNCTION_TYPE_KEYWORD]);
  const offered = asRecord(from[FUNCTION_TYPE_KEYWORD]);
  if (wanted) {
    if (offered) {
      const issue = signatureIssue(signatureOfType(offered), wanted);
      return issue && `${what}: ${issue}`;
    }
    return from.type === undefined && !strict ? null : `${what} must be declared as a function`;
  }
  if (to.type === undefined) return null;
  const fromTypes = offered ? ['object'] : typesOf(from);
  if (fromTypes.length === 0) return strict ? `${what} has no declared type, but must be ${typesOf(to).join(' or ')}` : null;
  const accepted = typesOf(to);
  const refused = fromTypes.filter((type) => !accepted.includes(type) && !(type === 'integer' && accepted.includes('number')));
  if (refused.length > 0) return `${what} is ${refused.join(' or ')}, but must be ${accepted.join(' or ')}`;

  const items = asRecord(to.items);
  if (items && fromTypes.includes('array')) {
    const issue = typeIssue(asRecord(from.items) ?? {}, items, `an item of ${what}`, strict);
    if (issue) return issue;
  }
  if (!fromTypes.includes('object') || offered) return null;
  const properties = asRecord(from.properties) ?? {};
  const always = Array.isArray(from.required) ? from.required : [];
  for (const name of strict && Array.isArray(to.required) ? to.required as string[] : []) {
    if (!always.includes(name)) return `${what} may lack ${name}`;
  }
  for (const [name, rule] of Object.entries(asRecord(to.properties) ?? {})) {
    if (!Object.hasOwn(properties, name)) continue;
    const issue = typeIssue(properties[name] as Schema, rule as Schema, `${name} of ${what}`, strict);
    if (issue) return issue;
  }
  return null;
}

function typesOf({type}: Schema): string[] {
  return type === undefined ? [] : Array.isArray(type) ? type as string[] : [type as string];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
