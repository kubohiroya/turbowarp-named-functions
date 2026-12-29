/** Shows texts on the blocks of the code area, with the warning icon that the block editor has. */
export interface BlockWarnings {
    /** Reads the warnings again soon. One edit can report several changes. */
    schedule(): void;
    dispose(): void;
}
/** `read` gives the texts for the sprite that is edited, by block id. */
export declare function showBlockWarnings(blockly: unknown, read: () => ReadonlyMap<string, string>): BlockWarnings;
