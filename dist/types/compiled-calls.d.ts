import { type ArrayOperation } from './array-functions.js';
import type { ResolvedFunction } from './function-registry.js';
import type { RuntimeLike, RuntimeTarget, RuntimeThread, SerializedBlock } from './runtime-types.js';
import { type ControlNode, type ControlOptions } from './compiled-control.js';
/** The VM's `Blocks`: the blocks of a sprite and its clones, with the code compiled from them. */
type BlockTable = RuntimeTarget['blocks'] & {
    resetCache?(): void;
};
interface Script {
    arguments: string[];
    dependedProcedures: string[];
    isProcedure: boolean;
    isWarp: boolean;
    procedureCode: string;
    procedureVariant: string;
    stack: unknown;
    topBlockId: string;
    warpTimer: boolean;
    yields: boolean;
}
export interface ScriptGenerator {
    script: Script;
    target: RuntimeTarget;
    blocks: RuntimeTarget['blocks'] & {
        populateProcedureCache(): void;
    };
    runtime: RuntimeLike;
    descendInputOfBlock(block: SerializedBlock, input: string, preserveStrings?: boolean): unknown;
    descendInput(block: SerializedBlock, preserveStrings?: boolean): unknown;
    descendStackedBlock(block: SerializedBlock): unknown;
    descendSubstack(block: SerializedBlock, input: string): Stack;
    getBlockInfo(opcode: string): {
        info: {
            blockType: string;
        };
    } | null;
    setProcedureVariant(variant: string): void;
    generate(topBlockId: string): Script;
    walkStack(blockId: string): unknown;
}
interface IRGenerator {
    blocks: BlockTable;
    procedures: Record<string, Script>;
    compilingProcedures: Map<string, unknown>;
    proceduresToCompile: Map<string, unknown>;
    addProcedureDependencies(variants: string[]): void;
    analyzeScript(script: Script): boolean;
}
type Node = {
    inputs: {
        named?: CallNode | ArgumentNode | ControlNode;
        arguments?: Node[];
    };
};
interface Stack {
    blocks: StackNode[];
}
export interface StackNode {
    inputs: Node['inputs'] & {
        do?: Stack;
        substacks?: Record<number, Stack>;
    };
}
type Factory = (target: RuntimeTarget, getProcedure: (variant: string) => unknown, setFunction: (fn: unknown) => void) => void;
export interface JSGenerator {
    script: Script;
    ir: {
        procedures: Record<string, Script>;
    };
    target: RuntimeTarget & {
        runtime?: RuntimeLike;
    };
    source: string;
    descendInput(input: Node): string;
    descendStackedBlock(block: StackNode): void;
    currentFrame: {
        isLoop: boolean;
    } | null;
    descendStack(stack: Stack, frame: NonNullable<JSGenerator['currentFrame']>): void;
    generateCompatibilityLayerCall(node: object, setFlags: boolean, frameName?: string | null): string;
    evaluateOnce(source: string): string;
    stopScript(): void;
    stopScriptAndReturn(value: string): void;
    compile(): Factory;
}
interface Class<T> {
    prototype: T;
}
/** `VirtualMachine.getHostParts().compiler`. */
export interface CompilerParts {
    ScriptTreeGenerator: Class<ScriptGenerator>;
    IRGenerator: Class<IRGenerator>;
    JSGenerator: Class<JSGenerator>;
    IntermediateInput: new (opcode: string, type: number, inputs: object, yields?: boolean) => unknown;
    IntermediateStackBlock: new (opcode: string, inputs: object, yields?: boolean) => unknown;
    InputOpcode: {
        PROCEDURE_CALL: string;
        PROCEDURE_ARGUMENT: string;
    };
    StackOpcode: {
        PROCEDURE_CALL: string;
        PROCEDURE_RETURN: string;
        COMPATIBILITY_LAYER: string;
    };
    InputType: {
        ANY: number;
    };
}
/** A block that calls a function, in the compiler's tree. */
interface CallNode {
    kind: 'call';
    variant: string;
    /** Block types of the arguments, for `call` with an input for each. */
    types?: string[];
    /** For a block that calls the function for items: what it does, and the place of each value it gives. */
    each?: {
        operation: ArrayOperation;
        places: number[];
        hasInitial: boolean;
    };
    /** What the block reports: the result, or whether it is true. */
    test?: boolean;
}
/** A block that reads a part of an argument, or one that can be an object. */
interface ArgumentNode {
    kind: 'argument';
    index: number;
    path: string;
}
export interface CompiledCallsOptions {
    runtime: RuntimeLike;
    parts: CompilerParts;
    /** Opcodes in the project. */
    opcodes: {
        callWithInputs: string;
        returnValue: string;
        argumentPath: string;
        argumentNamed: string;
        functionReference: string;
        anonymousFunction: string;
        /** Blocks that call the function in FUNCTION for the items of LIST. Without an operation, METHOD names it. */
        each: Record<string, {
            operation?: ArrayOperation;
            test?: boolean;
        }>;
    };
    /** Which of them are commands. */
    commands: Set<string>;
    /** The menu of functions, as a block in the input it is in. */
    functionMenu: {
        opcode: string;
        field: string;
    };
    /** The same menu in the blocks of other extensions. */
    moreMenus: Set<string>;
    resolve(name: string, caller: RuntimeTarget): ResolvedFunction | undefined;
    /** `break`, `continue` and `try`. */
    control: ControlOptions;
    error: {
        last: string;
    };
    /** Ends the running script when a script that waits for it catches the error. Throws the error when the script itself does. */
    passOn(thread: RuntimeThread | undefined, error: Error): boolean;
}
/** What the VM throws, and ignores, to end a compiled script. */
export declare const RETIRE = 1;
/** Offers compiled calls to the scripts of a runtime. The returned function withdraws them. */
export declare function offerCompiledCalls(options: CompiledCallsOptions): () => void;
export interface GeneratorOf {
    override: typeof override;
}
/** Replaces methods; each new one gets the one it replaces. */
declare function override<T extends object>(type: Class<T>, methods: {
    [K in keyof T]?: T[K] extends (...args: infer A) => infer R ? (self: T, original: (...args: A) => R, ...args: A) => R : never;
}): void;
export {};
