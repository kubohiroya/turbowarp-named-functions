import type { FunctionRunMode, FunctionScope } from './function-registry.js';
import type { BlockUtilityLike } from './runtime-types.js';
/** The values of a definition, as text: the same ones the inputs of `define function` hold. */
export interface DefinitionValues {
    /** Only a function made in the editor has one. Calls find it by this, whatever its name. */
    id?: string;
    name: string;
    scope: FunctionScope;
    description: string;
    /** JSON Schema text, or the name of a `define schema` hat. */
    schema: string;
    /** As `schema`; empty when the function does not declare what it returns. */
    returns: string;
    exportAs: 'tool' | 'none';
    /** Left out by blocks and editors from before run modes: `instant`. */
    runMode?: FunctionRunMode;
}
export interface ShownArgument {
    input: string;
    name: string;
    boolean: boolean;
}
/** The arguments a hat shows: every property of the schema, whatever its type. */
export declare function definitionArguments(schema: Record<string, unknown> | undefined): ShownArgument[];
/**
 * The new name of each renamed argument, for an edit that did not follow the names. Only a name that gave way
 * to a new one in the same place, with every other argument staying where it was, counts as renamed.
 */
export declare function renamedArguments(before: readonly string[], after: readonly string[]): [string, string][];
/** What the form knows about renamed arguments, kept for the blocks that call the function. */
export declare class ArgumentRenames {
    private readonly known;
    note(name: string, before: readonly string[], after: readonly string[], renames: readonly (readonly [string, string])[]): void;
    /** From the last edit in the form between these arguments, or else from their places. */
    find(name: string, before: readonly string[], after: readonly string[]): readonly (readonly [string, string])[];
    /** A call may list the arguments in another order than the definition. */
    private key;
}
/** Block text such as `define add [ARG1] [ARG2]`. `after` is for languages with words after the name. */
export declare function definitionBlockText(name: string, parameters: readonly ShownArgument[], before: string, after?: string): string;
/** The definition values in a block's mutation, or null when it has none, such as a `define function` hat. */
export declare function readDefinitionValues(mutation: unknown): DefinitionValues | null;
/** The function the running hat defines. */
export declare function readRunningDefinition(args: Record<string, unknown>, util: BlockUtilityLike | undefined): string | null;
/** The argument the running argument block stands for. */
export declare function readArgumentName(args: Record<string, unknown>, util: BlockUtilityLike | undefined): string | null;
/** XML of a hat with its argument blocks, as the palette and an editor take it. */
export declare function definitionBlockXml(hat: {
    type: string;
    info: Record<string, unknown>;
}, parameters: readonly {
    input: string;
    type: string;
    info: Record<string, unknown>;
}[]): string;
