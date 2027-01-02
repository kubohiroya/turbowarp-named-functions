import { type CompilerParts } from './compiled-calls.js';
import { type NamedFunctionsOptions, type SchemaBlockOpcodes } from './composition.js';
import type { ScratchApi, TurboWarpExtension } from './runtime-api.js';
import type { BlockUtilityLike } from './runtime-types.js';
export declare const DEFINE_FUNCTION_OPCODE: string;
export declare const DEFINE_SCHEMA_OPCODE: string;
/** Opcode of the call blocks with one input per argument. */
export declare const CALL_WITH_INPUTS_OPCODE: string;
/** Opcode of the blocks that start a function, with one input per argument. */
export declare const START_WITH_INPUTS_OPCODE: string;
/** Opcode of the hat that shows the arguments of its function as blocks. */
export declare const DEFINE_WITH_ARGUMENTS_OPCODE: string;
/** Opcode of the blocks that stand for one argument, in that hat and in the script under it. */
export declare const NAMED_ARGUMENT_OPCODE: string;
/** Opcode of the block that reports a function as a value. */
export declare const FUNCTION_REFERENCE_OPCODE: string;
/** Opcode of the block that holds a function without a name and reports it as a value. */
export declare const ANONYMOUS_FUNCTION_OPCODE: string;
/** Opcode of the block that waits for a call and runs one of its two scripts. */
export declare const AWAIT_BRANCHES_OPCODE: string;
/** Every hat that defines a function. */
export declare const FUNCTION_HAT_OPCODES: readonly string[];
/** Opcodes of the blocks that make up a `define schema` stack. */
export declare const SCHEMA_BLOCK_OPCODES: SchemaBlockOpcodes;
export type NamedFunctionsExtensionDependencies = Omit<NamedFunctionsOptions, 'functionHatOpcode' | 'functionHatWithArgumentsOpcode' | 'anonymousFunctionOpcode'> & {
    /** What the host gives this extension. Without it, the page's own `Scratch`. */
    scratch?: ScratchApi;
    /** The VM's compiler (TurboWarp Plus). Without it, each call runs the function as a script of its own. */
    compiler?: CompilerParts;
};
type Args = Record<string, unknown>;
type Util = BlockUtilityLike & {
    stopThisScript?: () => void;
};
/** Block surface over the named-functions composition. */
export declare class NamedFunctionsExtension implements TurboWarpExtension {
    /** `last function error`. */
    private readonly error;
    /** The loops each script is inside, innermost last. */
    private readonly itemLoops;
    private readonly awaited;
    /**
     * Errors on their way to a `try` in a script further out, and the script each comes to next. Looking for the `try`
     * again at each function would take long.
     */
    private readonly passedOn;
    private readonly givenScratch;
    /** The page's `Scratch` is read on every use, and is absent where only the functions are used. */
    private get scratch();
    private readonly inProject;
    private readonly functions;
    private readonly runtime;
    private readonly scopeChecked;
    private readonly runModeChecked;
    /** Old hats can arrive with a project, an uploaded sprite, or this extension being added. */
    private readonly upgradeHats;
    /** The call and argument blocks the palette was last built with, to rebuild it only on a change. */
    private paletteShapes;
    private paletteTimer;
    /** Editing a definition changes the palette. One edit can report several changes, so wait for the last. */
    private readonly schedulePaletteRefresh;
    private disposed;
    private readonly withdrawCallBlocks;
    private readonly withdrawDefinitionBlocks;
    private readonly withdrawFunctionValues;
    private readonly withdrawSchemas;
    private readonly withdrawFunctionCalls;
    private readonly stopCatching;
    private readonly withdrawClosures;
    private readonly withdrawBlockNotes;
    private readonly withdrawCompiledCalls;
    private readonly withdrawItemBlocks;
    /** Other extensions whose blocks for arrays run here: the saved opcode of each block. */
    private readonly adopted;
    private showsMore;
    /** Absent where the editor has no editors for block inputs. */
    private readonly inputEditors;
    /** Whether the registered forms are in Japanese; their labels are fixed when they are registered. */
    private readonly argumentRenames;
    private formsInJapanese;
    private warnings;
    private givenVm;
    private readonly editorHost;
    private functionEditor;
    private settling;
    private readonly settleFunctions;
    private followTimer;
    /** An editor can deliver one edit or undo in parts, and the calls may be among them. */
    private readonly followFunctions;
    private spriteCount;
    private readonly settleNow;
    private readonly refreshWarnings;
    constructor({ scratch, ...deps }: NamedFunctionsExtensionDependencies);
    dispose(): void;
    getInfo(): Record<string, unknown>;
    /** Sections with headings. A block left out is declared hidden: the VM learns the blocks of saved projects from here. */
    private paletteBlocks;
    defineFunction(args: Args, util?: Util): boolean;
    /** The hat that shows its arguments. What it defines is in its mutation; see `definition-block.ts`. */
    defineFunctionWithArguments(args: Args, util?: Util): boolean;
    /** One argument by its exact name. Empty outside a running function, such as in a hat that is being tried. */
    namedArgument(args: Args, util?: Util): string | number | boolean;
    /**
     * A `define schema` stack is a declaration, not a script: the hat never activates, and the blocks
     * under it do nothing if a user clicks the stack.
     */
    defineSchema(): boolean;
    schemaProperty(): void;
    schemaPropertySchema(): void;
    schemaPropertyArraySchema(): void;
    schemaPropertyFunction(): void;
    schemaConstraint(): void;
    schemaAllowedValues(): void;
    schemaAdditionalProperties(): void;
    schemaJson(args: Args): string;
    /** Reads the `define schema` stacks of the project as they are now. */
    private withSchemas;
    isSchemaDefined(args: Args): boolean;
    functionArgument(args: Args, util?: Util): string | number | boolean;
    functionArgumentsJson(_args: Args, util?: Util): string;
    returnValue(args: Args, util?: Util): void;
    breakLoop(_args: Args, util?: Util): void;
    continueLoop(_args: Args, util?: Util): void;
    private leaveLoop;
    /** These blocks do not run again to do this themselves. */
    private endItemLoops;
    tryCatch(_args: Args, util: Util): void;
    /** What the code of a compiled `try` calls. */
    private compiledTry;
    throwError(args: Args, util?: Util): void;
    caughtError(args: Args, util?: Util): string | number | boolean;
    private catchAt;
    /** Whether this script, or one that waits for it, is in a `try`. */
    private isCaught;
    /** When a script that waits for this one has a `try`, ends this one with the error. */
    private passOn;
    /**
     * What a block reports whose call failed. A script without a `try` around the block goes on with empty text.
     * `waited` tells that the script waits for the block already.
     */
    private failed;
    /**
     * Returns the result itself when the call settled while it was made (TurboWarp Plus VM), so the
     * calling script continues in the same step. Otherwise returns a promise and the script waits.
     */
    callFunction(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    callFunctionFromMenu(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    /** One block per function, with an input for each argument. See `call-inputs.ts`. */
    callFunctionWithInputs(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    /** As `startFunction`, with an input for each argument. */
    startFunctionWithInputs(args: Args, util?: Util): string;
    private callWithInputs;
    /** Applies a function to every item of an array. See `array-functions.ts`. */
    mapList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    filterList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    reduceList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    /** Runs the blocks inside it once for each item. The VM runs this again after them, with the same stack frame. */
    forEachItem(args: Args, util: Util): void;
    currentItem(_args: Args, util?: Util): string | number | boolean;
    currentItemNumber(_args: Args, util?: Util): number | '';
    /** The item of the innermost loop of the script, or the one its function captured, and its number. */
    private itemAround;
    arrayWithFunction(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    arrayTest(args: Args, util?: Util): boolean | Promise<boolean>;
    arrayReduce(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean>;
    arrayForEach(args: Args, util?: Util): void | Promise<void>;
    arrayPlain(args: Args): string | number | boolean;
    arrayWithValue(args: Args): string | number | boolean;
    arrayIncludes(args: Args): boolean;
    arraySlice(args: Args): string;
    arraySplice(args: Args): string;
    arrayReplace(args: Args): string;
    arraySearchFrom(args: Args): number | '';
    arrayFill(args: Args): string;
    arrayCopyWithin(args: Args): string;
    arrayFromValue(args: Args): string;
    arrayIsArray(args: Args): boolean;
    shallowEquals(args: Args): boolean;
    deepEquals(args: Args): boolean;
    /** Compares with a function. Reports false, and the reason in `last function error`, when it fails. */
    equalsWithFunction(args: Args, util?: Util): boolean | Promise<boolean>;
    /** A Scratch list as a JSON array, which the blocks here take. */
    listAsArray(args: Args, util?: Util): string;
    /** The lists a script of the edited sprite can use. */
    listMenu(targetId?: string | null): Array<{
        text: string;
        value: string;
    }>;
    /** A function as a value: JSON text that a variable can hold and every block here can call. */
    functionReference(args: Args, util?: Util): string;
    /** The function whose script is inside this block, as a value. The script does not run here. */
    anonymousFunction(args: Args, util?: Util): string;
    /** Undefined for a script that is not a function. */
    private argumentsAround;
    private closureOpcodes;
    /** Lists the functions the edited sprite can call, for `call [FUNCTION] with [ARGS]`. */
    functionMenu(targetId?: string | null): Array<{
        text: string;
        value: string;
    }>;
    startFunction(args: Args, util?: Util): string;
    awaitResult(args: Args, util?: Util): Promise<string | number | boolean>;
    /** Waits for a call, then runs the first script in the block, or the second when it failed. See `await-branches.ts`. */
    awaitBranches(args: Args, util: Util): PromiseLike<number | undefined> | undefined;
    awaitedResult(_args: Args, util?: Util): string | number | boolean;
    awaitedError(_args: Args, util?: Util): string;
    private awaitedAround;
    awaitAll(args: Args, util?: Util): Promise<string>;
    isSettled(args: Args): boolean;
    isDefined(args: Args, util?: Util): boolean;
    lastError(): string;
    private offerCalls;
    makeFunction(): void;
    private readonly makeEditorHost;
    /** In an editor, makes functions in a dialog, and lets the blocks choose and follow them. */
    private extendEditor;
    /** In an editor, marks the blocks that ask an anonymous function for what it cannot do. */
    private showWarnings;
    /** By the block, for the sprite that is edited. */
    private warningTexts;
    private issuesOf;
    /** The editor reads the blocks again when its language changes, which is when the forms have to follow. */
    private followLanguage;
    private registerInputEditors;
    private callByName;
    private applyFunction;
    private itemOpcodes;
    private refreshPalette;
    /** The button under the blocks. */
    toggleMoreBlocks(): void;
    /** Runs a block that calls the function in its input FUNCTION once or more. */
    private withFunction;
    private nextFrame;
    private fromList;
    private settleCall;
    private guard;
    /** The functions a sprite, by default the edited one, can call through a block with one input per argument. */
    private callShapes;
    /**
     * The VM and the editor learn an opcode from the palette, so a hidden block always declares it.
     * Without that, a project whose functions are not callable from the edited sprite could not run.
     */
    private toCallBlocks;
    /** The definition of a block with one input per argument, by its opcode in the project. */
    private withInputs;
    /** What such a block says before and after the name of its function. */
    private callWords;
    private toCallBlock;
    /** The hat for these values, with its argument blocks. A schema that cannot be read shows no arguments. */
    private definitionBlock;
    /** The `mutation.blockInfo` of an argument block: the same in a hat, in the palette, and in a script. */
    private argumentInfo;
    /** The arguments of the functions the edited sprite defines, each name and shape once: only its scripts can use them. */
    private editedArguments;
    private paletteKey;
    /**
     * Both opcodes are declared hidden, for the VM. The palette has one hat, with its argument blocks in it,
     * and one argument block for each argument of the edited sprite's functions.
     */
    private toDefinitionBlocks;
    private toScratchBlock;
    /**
     * Where the VM offers its compiler (TurboWarp Plus), `compiled-control.ts` compiles these blocks. Elsewhere the loops of
     * a compiled script are loops in JavaScript, which a block cannot leave. That compiler looks a block up by its opcode,
     * takes the first it finds, and leaves a script to the interpreter when a value block stands among its commands. The
     * editor takes the last, which is the real one.
     */
    private withoutCompiler;
    private menuText;
}
export {};
