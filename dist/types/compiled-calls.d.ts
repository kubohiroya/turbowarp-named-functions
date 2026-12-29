import { type ResolvedFunction } from './function-registry.js';
import type { RuntimeLike, RuntimeTarget, SerializedBlock } from './runtime-types.js';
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
interface ScriptGenerator {
    script: Script;
    target: RuntimeTarget;
    blocks: RuntimeTarget['blocks'] & {
        populateProcedureCache(): void;
    };
    runtime: RuntimeLike;
    descendInputOfBlock(block: SerializedBlock, input: string, preserveStrings?: boolean): unknown;
    descendInput(block: SerializedBlock, preserveStrings?: boolean): unknown;
    descendStackedBlock(block: SerializedBlock): unknown;
    setProcedureVariant(variant: string): void;
    generate(topBlockId: string): Script;
    walkStack(blockId: string): unknown;
}
interface IRGenerator {
    thread: {
        target: RuntimeTarget;
    };
    procedures: Record<string, Script>;
    compilingProcedures: Map<string, unknown>;
    proceduresToCompile: Map<string, unknown>;
    addProcedureDependencies(variants: string[]): void;
    analyzeScript(script: Script): boolean;
}
type Factory = (target: RuntimeTarget, getProcedure: (variant: string) => unknown, setFunction: (fn: unknown) => void) => void;
interface JSGenerator {
    script: Script;
    ir: {
        procedures: Record<string, Script>;
    };
    target: RuntimeTarget & {
        runtime: RuntimeLike;
    };
    source: string;
    descendInput(input: {
        inputs: {
            named?: CallNode;
        };
    }): string;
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
        PROCEDURE_RETURN: string;
    };
    InputType: {
        ANY: number;
    };
}
/** A call in the compiler's tree. */
interface CallNode {
    variant: string;
    convert: string[];
    /** For `map`: the argument that gets the item, and the one that gets its number. */
    map?: number[];
}
export interface CompiledCallsOptions {
    runtime: RuntimeLike;
    parts: CompilerParts;
    /** Opcodes in the project. */
    opcodes: {
        callWithInputs: string;
        map: string;
        returnValue: string;
        argumentPath: string;
        argumentNamed: string;
    };
    resolve(name: string, caller: RuntimeTarget): ResolvedFunction | undefined;
    error: {
        last: string;
    };
}
/** Offers compiled calls to the scripts of a runtime. The returned function withdraws them. */
export declare function offerCompiledCalls(options: CompiledCallsOptions): () => void;
export {};
