import type { Awaited } from './await-branches.js';
import { type FunctionDefinition, type ResolvedFunction } from './function-registry.js';
import type { RuntimeTarget } from './runtime-types.js';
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
export declare function toFunctionRef(definition: Pick<FunctionDefinition, 'name' | 'scope' | 'targetName'> & Partial<Pick<FunctionDefinition, 'anonymous' | 'id'>>): FunctionRef;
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
