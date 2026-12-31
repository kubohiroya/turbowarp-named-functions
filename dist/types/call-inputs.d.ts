/**
 * The saved shape of a `call` block that has one input per argument.
 *
 * Every such block has the same opcode. What it calls, and which input holds which argument, travels
 * in the block's own mutation (`mutation.blockInfo`), so a project keeps working and keeps its shape
 * without looking at the function definition.
 */
import { type FunctionRef } from './function-reference.js';
import type { ScratchApi } from './runtime-api.js';
import type { FunctionDefinition } from './function-registry.js';
import type { BlockUtilityLike } from './runtime-types.js';
declare const PARAMETER_TYPES: readonly ["number", "integer", "string", "boolean", "function"];
export type CallParameterType = (typeof PARAMETER_TYPES)[number];
export interface CallParameter {
    /** Name of the block input. Never derived from the argument name, which can be any JSON key. */
    input: string;
    /** Key in the arguments object. */
    name: string;
    type: CallParameterType;
}
export interface CallShape {
    /** Of the function that is called, when it has one. The name is then only for people to read. */
    id?: string;
    name: string;
    parameters: CallParameter[];
}
/**
 * The shape for calling a function, or null when a block cannot express it yet: every argument must
 * be required and a function or of a single number, integer, string, or boolean type.
 */
export declare function callShapeOf(definition: Pick<FunctionDefinition, 'name' | 'parameters' | 'id'>): CallShape | null;
/** Inputs are named by position: an argument name can be any JSON key. */
export declare const inputName: (index: number) => string;
/** Block text such as `call add a [ARG1] b [ARG2]`. `after` is for languages with words after the name. */
export declare function callBlockText(shape: CallShape, before: string, after?: string): string;
/** The `mutation.blockInfo` of the running dynamic block. */
export declare function savedBlockInfo(args: Record<string, unknown>, util: BlockUtilityLike | undefined): Record<string, unknown> | null;
/** Reads the shape of the running block, or null when the block carries none. */
export declare function readCallShape(args: Record<string, unknown>, util: BlockUtilityLike | undefined): CallShape | null;
/** Builds the arguments object. A value that does not fit its type is kept, so validation reports it. */
export declare function collectArguments(shape: CallShape, args: Record<string, unknown>, cast: ScratchApi['Cast'], 
/** The value of a function given by its name. */
reference: (name: string) => FunctionRef): Record<string, unknown>;
/** Block text treats `[NAME]` as an input and `%1` as a placeholder; a name must be neither. */
export declare function label(text: string): string;
export {};
