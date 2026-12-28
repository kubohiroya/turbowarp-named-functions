import { type NamedFunctionsOptions, type SchemaBlockOpcodes } from './composition.js';
import type { BlockUtilityLike } from './runtime-types.js';
export declare const DEFINE_FUNCTION_OPCODE: string;
export declare const DEFINE_SCHEMA_OPCODE: string;
/** Opcode of the call blocks with one input per argument. */
export declare const CALL_WITH_INPUTS_OPCODE: string;
/** Opcode of the blocks that report one argument and show its name. */
export declare const NAMED_ARGUMENT_OPCODE: string;
/** Opcodes of the blocks that make up a `define schema` stack. */
export declare const SCHEMA_BLOCK_OPCODES: SchemaBlockOpcodes;
export type NamedFunctionsExtensionDependencies = Omit<NamedFunctionsOptions, 'functionHatOpcode'>;
type Args = Record<string, unknown>;
type Util = BlockUtilityLike & {
    stopThisScript?: () => void;
};
/** Block surface over the named-functions composition. */
export declare class NamedFunctionsExtension implements TurboWarpExtension {
    private lastErrorMessage;
    private readonly functions;
    private readonly runtime;
    private readonly scopeChecked;
    /** Old hats can arrive with a project, an uploaded sprite, or this extension being added. */
    private readonly upgradeScopes;
    /** The call and argument blocks the palette was last built with, to rebuild it only on a change. */
    private paletteShapes;
    private paletteTimer;
    /** Editing a definition changes the palette. One edit can report several changes, so wait for the last. */
    private readonly schedulePaletteRefresh;
    private readonly withdrawCallBlocks;
    private unregisterFixedInputEditors;
    /**
     * Loading a project disposes the runtime, which releases the editor registration, but the
     * extension stays loaded for the next project. Register again once that project has loaded.
     */
    private fixedInputEditorsReleased;
    private readonly releaseFixedInputEditors;
    private readonly restoreFixedInputEditors;
    constructor(deps: NamedFunctionsExtensionDependencies);
    dispose(): void;
    getInfo(): Record<string, unknown>;
    defineFunction(args: Args, util?: Util): boolean;
    /**
     * A `define schema` stack is a declaration, not a script: the hat never activates, and the blocks
     * under it do nothing if a user clicks the stack.
     */
    defineSchema(): boolean;
    schemaProperty(): void;
    schemaPropertySchema(): void;
    schemaPropertyArraySchema(): void;
    schemaConstraint(): void;
    schemaAllowedValues(): void;
    schemaAdditionalProperties(): void;
    schemaJson(args: Args): string;
    isSchemaDefined(args: Args): boolean;
    functionArgument(args: Args, util?: Util): string | number | boolean;
    /** One block per argument of the edited sprite's functions. See `argument-blocks.ts`. */
    namedArgument(args: Args, util?: Util): string | number | boolean;
    functionArgumentsJson(_args: Args, util?: Util): string;
    returnValue(args: Args, util?: Util): void;
    /**
     * Returns the result itself when the call settled while it was made (TurboWarp Plus VM), so the
     * calling script continues in the same step. Otherwise returns a promise and the script waits.
     */
    callFunction(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    callFunctionFromMenu(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    /** One block per function, with an input for each argument. See `call-inputs.ts`. */
    callFunctionWithInputs(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    /** Lists the functions the edited sprite can call, for `call [FUNCTION] with [ARGS]`. */
    functionMenu(targetId?: string | null): Array<{
        text: string;
        value: string;
    }>;
    startFunction(args: Args, util?: Util): string;
    awaitResult(args: Args): Promise<string | number | boolean>;
    awaitAll(args: Args): Promise<string>;
    isSettled(args: Args): boolean;
    isDefined(args: Args, util?: Util): boolean;
    lastError(): string;
    /** Registers every data editor; the returned function removes them all. */
    private registerEditors;
    private callByName;
    private settleCall;
    private guard;
    /** The functions a sprite, by default the edited one, can call through a block with one input per argument. */
    private callShapes;
    /** The arguments of the functions that the edited sprite defines: only their scripts can use them. */
    private argumentShapes;
    private shapesKey;
    private toArgumentBlocks;
    private toArgumentBlock;
    /**
     * The VM and the editor learn an opcode from the palette, so a hidden block always declares it.
     * Without that, a project whose functions are not callable from the edited sprite could not run.
     */
    private toCallBlocks;
    private toCallBlock;
    private toScratchBlock;
}
export {};
