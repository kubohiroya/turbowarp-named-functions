import { type Awaited } from './await-branches.js';
import { type Captured } from './function-reference.js';
import type { SerializedBlock } from './runtime-types.js';
type Blocks = Record<string, SerializedBlock>;
/** Opcodes in the project. */
export interface ClosureOpcodes {
    anonymousFunction: string;
    argumentPath: string;
    argumentNamed: string;
    /** Each can be a block of several extensions. */
    forEachItem: ReadonlySet<string>;
    currentItem: ReadonlySet<string>;
    awaitBranches: string;
    /** `awaited result` and `reason of the failure`. */
    awaited: ReadonlySet<string>;
}
interface FreeReads {
    /** Names of the arguments that are read, but belong to a function further out. */
    names: ReadonlySet<string>;
    /** An argument is chosen by a block, so any of them may be read. */
    any: boolean;
    /** `current item` or its number, outside a loop of the function. */
    item: boolean;
    /** What was awaited, outside an `await` of the function. */
    awaited: boolean;
}
/** What the blocks inside an anonymous function read from outside it, at any depth. */
export declare function freeReads(block: SerializedBlock, blocks: Blocks, opcodes: ClosureOpcodes): FreeReads;
/** What the script around an anonymous function has when it runs the block. */
export interface Surroundings {
    /** Undefined when the script is not a function. */
    args: unknown;
    captured: Captured | undefined;
    /** The innermost loop of the script. */
    item: readonly [value: unknown, number: number] | undefined;
    /** Of the innermost `await` of the script. */
    awaited: Awaited | undefined;
}
/** Picks what is read out of what is there. Undefined when that is nothing. */
export declare function capture({ names, any, item, awaited }: FreeReads, around: Surroundings): Captured | undefined;
/** Reads an argument of the function, or one it captured. Its own ones hide the others. */
export declare function readVisibleArgument(args: unknown, captured: Captured | undefined, path: string): unknown;
/** No arguments while they cannot be read, such as during an edit. */
export declare function parametersOf(block: SerializedBlock, blocks: Blocks): string[];
export {};
