/** The dialog that makes or changes a function: its name, its arguments, and who can call it. */
import type { FunctionScope } from './function-registry.js';
import type { CallParameterType } from './call-inputs.js';
export interface EnteredArgument {
    /** The name before this dialog; undefined for a new argument. */
    was?: string;
    name: string;
    type: CallParameterType;
}
export interface EnteredFunction {
    name: string;
    scope: FunctionScope;
    parameters: EnteredArgument[];
}
export declare const functionTexts: (japanese: boolean) => {
    make: string;
    makeTitle: (where: string) => string;
    change: string;
    changeTitle: (name: string) => string;
    name: string;
    parameters: string;
    parameter: (at: number) => string;
    type: (at: number) => string;
    noParameters: string;
    add: string;
    remove: (name: string) => string;
    removeShort: string;
    move: (name: string) => string;
    onlyDigits: string;
    types: Record<CallParameterType, string>;
    scope: string;
    global: string;
    sprite: string;
    stageScope: string;
    ok: string;
    cancel: string;
    empty: string;
    taken: (name: string) => string;
    emptyParameter: string;
    takenParameter: (name: string) => string;
    call: readonly ["関数", "を呼び出す"];
    define: readonly ["関数", "引数"];
    stage: string;
    within: (owner: string, name: string) => string;
    missing: (name: string) => string;
    missingGroup: string;
    argument: string;
} | {
    make: string;
    makeTitle: (where: string) => string;
    change: string;
    changeTitle: (name: string) => string;
    name: string;
    parameters: string;
    parameter: (at: number) => string;
    type: (at: number) => string;
    noParameters: string;
    add: string;
    remove: (name: string) => string;
    removeShort: string;
    move: (name: string) => string;
    onlyDigits: string;
    types: Record<CallParameterType, string>;
    scope: string;
    global: string;
    sprite: string;
    stageScope: string;
    ok: string;
    cancel: string;
    empty: string;
    taken: (name: string) => string;
    emptyParameter: string;
    takenParameter: (name: string) => string;
    call: readonly ["call", ""];
    define: readonly ["function", "arguments"];
    stage: string;
    within: (owner: string, name: string) => string;
    missing: (name: string) => string;
    missingGroup: string;
    argument: string;
};
export type FunctionTexts = ReturnType<typeof functionTexts>;
export interface FunctionDialogOptions {
    document: Document;
    texts: FunctionTexts;
    title: string;
    initial: EnteredFunction;
    isStage: boolean;
    isTaken(name: string): boolean;
}
export declare function openFunctionDialog({ document, texts, title, initial, isStage, isTaken }: FunctionDialogOptions, onEntered: (entered: EnteredFunction) => void): void;
