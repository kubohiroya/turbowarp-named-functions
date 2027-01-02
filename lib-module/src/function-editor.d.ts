import { type MenuGroup } from '@kubohiroya/turbowarp-runtime-adapter/block-editor';
import { type CallShape } from './call-inputs.js';
import { type DefinitionValues } from './definition-block.js';
import type { DefinitionBlock } from './definition-block-port.js';
import { type FunctionTexts } from './function-dialog.js';
import { type FunctionDefinition } from './function-registry.js';
import type { RuntimeTarget } from './runtime-types.js';
type Info = Record<string, unknown>;
type Renames = readonly (readonly [string, string])[];
export interface FunctionEditorHost {
    /** `calls` are the blocks with one input per argument, each with the words around the name of its function. */
    opcodes: {
        hat: string;
        calls: readonly string[];
        argument: string;
    };
    /** The menus that hold a function: the block and its field. */
    menus: {
        opcode: string;
        field: string;
    }[];
    icon: string;
    texts(): FunctionTexts;
    targets(): readonly RuntimeTarget[];
    editedTarget(): RuntimeTarget | undefined;
    /** Every function of the project, and those that `target` can call. */
    functions(target?: RuntimeTarget): readonly FunctionDefinition[];
    callInfo(opcode: string, shape: CallShape): Info;
    callWords(opcode: string): readonly [before: string, after: string];
    definitionBlock(values: DefinitionValues): DefinitionBlock;
}
export interface FunctionEditor {
    make(): void;
    /** Gives a copy an id of its own as soon as it is made. What undo brings back is left to `follow`, as it can come in parts. */
    separateCopies(): void;
    /** Once an edit is complete, makes every call follow its function. False when it has to be tried again, during a drag. */
    follow(): boolean;
    dispose(): void;
}
/** What a menu offers in a sprite, by owner. Every function that is not only for this sprite is under the one that defines it. */
export declare function functionGroups(host: FunctionEditorHost, target: RuntimeTarget): MenuGroup[];
/** What a block shows for the function it names. */
export declare function functionLabel(host: FunctionEditorHost, key: string, target: RuntimeTarget | undefined): string;
export declare function installFunctionEditor(blockly: unknown, host: FunctionEditorHost, document: Document): FunctionEditor;
/** The wanted shape, with the inputs of the old one for the arguments that it already had. */
export declare function keepInputs(old: CallShape, wanted: CallShape, renames?: Renames): CallShape;
export {};
