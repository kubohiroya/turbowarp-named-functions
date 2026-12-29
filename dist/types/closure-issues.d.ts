import type { SerializedBlock } from './runtime-types.js';
export interface ClosureIssue {
    kind: 'custom-block-argument' | 'assigned-argument';
    blockId: string;
    /** Of the argument. */
    name: string;
}
/** `argumentsOf` gives the arguments that a hat defines. */
export declare function closureIssues(blocks: Record<string, SerializedBlock>, anonymousFunctionOpcode: string, argumentsOf: (hat: SerializedBlock) => readonly string[]): ClosureIssue[];
/** Lines, as the bubble of a block does not wrap its text. */
export declare function closureIssueText({ kind, name }: ClosureIssue, japanese: boolean): string;
