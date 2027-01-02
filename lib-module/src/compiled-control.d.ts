/**
 * `break`, `continue` and `try` in compiled scripts, as the statements of JavaScript that they are named after.
 *
 * It extends the VM's compiler as `compiled-calls.ts` does, and only there. Without the parts of the compiler, and for
 * what has no such statement, such as a `break` outside a loop, the script is left to the interpreter, where the blocks
 * themselves do the work (`loop-control.ts`, `try-catch.ts`) and say what is wrong.
 *
 * The VM guesses the type of variables from the blocks before. A jump or an error skips blocks, so nothing may be
 * guessed from the end of a body it can leave: `FORGET` stands there, which has no code of its own.
 */
import type { CompilerParts, GeneratorOf, JSGenerator } from './compiled-calls.js';
import type { RuntimeLike, RuntimeThread } from './runtime-types.js';
export interface ControlOptions {
    opcodes: {
        breakLoop: string;
        continueLoop: string;
        tryCatch: string;
        caughtError: string;
    };
    /** The loops of this extension, which also keep the item. */
    itemLoops(): ReadonlySet<string>;
    /** Ends the loops for items in which these blocks were. */
    endItemLoops(thread: RuntimeThread, states: readonly Record<string, unknown>[]): void;
    /** For the code of `try`: before its first blocks, for an error in them, and after them. */
    enter(thread: RuntimeThread): unknown;
    caught(entered: unknown, reason: unknown): object;
    leave(entered: unknown): void;
    partOf(caught: object, part: string): string | number | boolean;
}
/** A loop in the tree, and how it is left. */
interface Loop {
    kind: 'loop';
    items?: ControlOptions;
    breaks: boolean;
    continues: boolean;
    /** In the code. */
    name?: string;
    frame?: string;
}
export type ControlNode = {
    kind: 'jump';
    how: 'break' | 'continue';
    loop: Loop;
} | {
    kind: 'try';
    control: ControlOptions;
} | {
    kind: 'caught';
    control: ControlOptions;
    part: string;
} | {
    kind: 'forget';
};
/** The loops of Control. */
export declare const LOOPS: ReadonlySet<string>;
interface Tools {
    override: GeneratorOf['override'];
    use(self: JSGenerator, value: unknown): string;
    controlsOf(runtime: RuntimeLike): ControlOptions[];
}
export declare function extendControl(parts: CompilerParts, { override, use, controlsOf }: Tools): void;
export {};
