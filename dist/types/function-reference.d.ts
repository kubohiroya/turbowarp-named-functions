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
import { type FunctionDefinition, type ResolvedFunction } from './function-registry.js';
import type { RuntimeTarget } from './runtime-types.js';
type Schema = Record<string, unknown>;
export interface FunctionRef {
    $function: string;
    /** The sprite that defines the function, when only that sprite can call it. */
    sprite?: string;
}
export declare function toFunctionRef(definition: Pick<FunctionDefinition, 'name' | 'scope' | 'targetName'>): FunctionRef;
/** Reads a reference from JSON or from its text; null for anything else, such as a plain function name. */
export declare function readFunctionRef(value: unknown): FunctionRef | null;
/** As `resolveFunction`, for a reference: it never finds another sprite's function of the same name. */
export declare function resolveFunctionRef(functions: readonly FunctionDefinition[], ref: FunctionRef, caller?: RuntimeTarget): ResolvedFunction | undefined;
/** Turns arguments given as a list into named ones, in the order of the definition. Extra ones are dropped. */
export declare function namedArguments(args: unknown, { parameters }: Pick<FunctionDefinition, 'parameters'>): unknown;
/** Whether a schema asks for a function anywhere. */
export declare function hasFunctionType(schema: unknown): boolean;
/**
 * Checks every function inside a value against the signature its schema asks for. `resolve` finds a
 * function as the script that receives the value would.
 */
export declare function checkFunctionValues(value: unknown, schema: Schema, resolve: (ref: FunctionRef) => FunctionDefinition | string, path?: string): string[];
export {};
