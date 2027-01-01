import { type EditorLifetime, type InputEditors } from '@kubohiroya/turbowarp-runtime-adapter/block-editor';
import type { SchemaBundleEditorOptions } from '@kubohiroya/turbowarp-extension-data-editor/rjsf';
import type { SchemaJsonObject } from '@kubohiroya/turbowarp-extension-data-editor/schema';
import type { BlockSnapshot, JsonValue, ValidationIssue } from '@kubohiroya/turbowarp-extension-data-editor';
import type { FunctionDefinition } from './function-registry.js';
/** Lists the functions the sprite with this id can call. */
export type FunctionLookup = (targetId: string) => readonly FunctionDefinition[];
/**
 * The part of a function's args schema that calls are checked against, plus its labels. A call
 * ignores every other keyword, such as `format` or `$ref`, so the form must not refuse a value, or
 * fail to open, because of one.
 */
export declare function formSchema(rule: Record<string, unknown>): SchemaJsonObject;
/** The input naming the function to call. */
type FunctionInput = 'NAME' | 'FUNCTION';
/** Checks call arguments against the schema of the function the block names in `input`. */
export declare function validateCallArguments(data: JsonValue, snapshot: BlockSnapshot, input: FunctionInput, functions: FunctionLookup): ValidationIssue[];
export declare function jsonInputEditorDefinitions(functions: FunctionLookup): SchemaBundleEditorOptions[];
/** Registers the editors when the GUI offers schema bundle editors; otherwise does nothing. */
export declare const registerJsonInputEditors: (scratch: unknown, definitions: readonly SchemaBundleEditorOptions[] | (() => readonly SchemaBundleEditorOptions[]), runtime?: EditorLifetime) => InputEditors;
export {};
