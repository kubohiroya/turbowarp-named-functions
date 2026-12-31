import type { FixedInputEditorOptions } from '@kubohiroya/turbowarp-extension-data-editor';
import { type FunctionScope } from './function-registry.js';
import { ArgumentRenames, type DefinitionValues } from './definition-block.js';
import type { DefinitionBlock } from './definition-block-port.js';
/** The `define schema` hats a SCHEMA or RETURNS input can name. */
export interface SchemaNames {
    /** `Name`, or `Name@1.0.0` for each version when a name has several. */
    list(): readonly string[];
    /** Resolves a name the way a running project does; throws when it cannot. */
    resolve(reference: string, label: string): Record<string, unknown>;
}
/** Reports whether another `define function` hat already uses `name` within `scope`. */
export type NameConflictCheck = (where: {
    targetId: string;
    blockId: string;
}, name: string, scope: FunctionScope) => boolean;
/**
 * The dialog of a hat that defines a function: every input in one save. NAME is validated against the
 * scope chosen in the dialog, so a name already used in that scope disables Save. SCHEMA and RETURNS are
 * edited by name, in a form, or as JSON text. The hat that shows its arguments keeps the same values in
 * its mutation, and `definitionBlock` makes that block from them.
 */
export declare function createFixedInputEditorDefinitions(conflicts: NameConflictCheck, schemas: SchemaNames, definitionBlock: (values: DefinitionValues) => DefinitionBlock, japanese?: boolean, inProject?: (opcode: string) => string, argumentRenames?: ArgumentRenames, 
/** Whether the hat may have any name, as calls find it by its id. */
anyName?: (where: {
    targetId: string;
    blockId: string;
}) => boolean): readonly FixedInputEditorOptions[];
interface RuntimeLifetime {
    on?: (event: string, listener: () => void) => void;
    off?: (event: string, listener: () => void) => void;
}
/** Register metadata only; the GUI startup capability owns editor activation. */
export declare function registerFixedInputEditors(scratch: unknown, definitions: readonly FixedInputEditorOptions[], runtimeOverride?: RuntimeLifetime): () => void;
export {};
