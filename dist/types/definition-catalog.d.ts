/**
 * Keeps what the `define function` and `define schema` hats of the project say, so that a call does not
 * read every block again.
 *
 * What is kept is used only while the project is known to be unchanged. Before each use, the sprites are
 * compared with the ones that were read: which they are, their order and names, their block tables, and the
 * version of each table. The VM replaces `blocks._cache.scripts` with a new object at every change of a
 * block (`Blocks.resetCache`), at once, and also where it reports no change; that object is the version.
 * The comparison takes time for each sprite and clone, and none for blocks.
 *
 * `PROJECT_CHANGED` alone is not enough: the VM adds a duplicated sprite, and the sprites of a project
 * being loaded, without it. It is still followed, because the VM reports a changed field before it resets
 * its cache, and for tools that write a block themselves and then only report it.
 *
 * Where block tables have no version, nothing is kept.
 */
import { type FunctionDefinition, type FunctionScan } from './function-registry.js';
import type { RuntimeLike } from './runtime-types.js';
import { type SchemaBlockOpcodes, type SchemaScan } from './schema-builder.js';
/** Shared by every use until the project changes: do not change it or hand it out. */
export interface Definitions {
    readonly functions: FunctionScan;
    readonly schemas: SchemaScan;
    /** The functions of each name, in the order of `functions`: a global one, or one per sprite. */
    readonly byName: ReadonlyMap<string, readonly FunctionDefinition[]>;
    /** Those with an id, by it. */
    readonly byId: ReadonlyMap<string, FunctionDefinition>;
}
export declare class DefinitionCatalog {
    private readonly runtime;
    private readonly hatOpcodes;
    private readonly schemaOpcodes?;
    private kept;
    private readonly forget;
    constructor(runtime: RuntimeLike, hatOpcodes: readonly string[], schemaOpcodes?: SchemaBlockOpcodes | undefined);
    /** The definitions of the project as it is now. */
    current(): Definitions;
    release(): void;
    private read;
}
