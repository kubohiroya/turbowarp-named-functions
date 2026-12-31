/**
 * The unique id of a function that is made in the editor.
 *
 * The hat keeps it with the rest of what it defines, so the block is the definition. Whatever names such a function
 * names it by `id:name`: the id finds it, and the name is only for people to read when it is gone.
 */
export interface FunctionKey {
    id: string;
    name: string;
}
export declare const isFunctionId: (value: unknown) => value is string;
export declare function newFunctionId(): string;
/** How to name a function where one is called: by its id when it has one. */
export declare const functionKey: ({ id, name }: {
    id?: string | undefined;
    name: string;
}) => string;
/** Null for a plain name. A name with a colon cannot be taken for one, as names without an id have none. */
export declare function readFunctionKey(text: string): FunctionKey | null;
