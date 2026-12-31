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
import {scanFunctionDefinitions, type FunctionDefinition, type FunctionScan} from './function-registry.js';
import type {RuntimeLike, RuntimeTarget} from './runtime-types.js';
import {
  resolveSchemaReference,
  scanSchemaDefinitions,
  type SchemaBlockOpcodes,
  type SchemaScan
} from './schema-builder.js';

/** Shared by every use until the project changes: do not change it or hand it out. */
export interface Definitions {
  readonly functions: FunctionScan;
  readonly schemas: SchemaScan;
  /** The functions of each name, in the order of `functions`: a global one, or one per sprite. */
  readonly byName: ReadonlyMap<string, readonly FunctionDefinition[]>;
  /** Those with an id, by it. */
  readonly byId: ReadonlyMap<string, FunctionDefinition>;
}

/** A sprite or the stage as it was when its blocks were read. */
interface ReadTarget {
  target: RuntimeTarget;
  name: string | undefined;
  blocks: object;
  version: object;
}

const CHANGE_EVENTS = ['PROJECT_CHANGED', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'] as const;

export class DefinitionCatalog {
  private kept: {definitions: Definitions; from: readonly ReadTarget[]} | null = null;
  private readonly forget = () => {
    this.kept = null;
  };

  public constructor(
    private readonly runtime: RuntimeLike,
    private readonly hatOpcodes: readonly string[],
    private readonly schemaOpcodes?: SchemaBlockOpcodes
  ) {
    for (const event of CHANGE_EVENTS) {
      // Ahead of listeners that were there first, such as an editor that asks for the new definitions.
      if (runtime.prependListener) runtime.prependListener(event, this.forget);
      else runtime.on(event, this.forget);
    }
  }

  /** The definitions of the project as it is now. */
  public current(): Definitions {
    if (this.kept && isUnchanged(this.kept.from, this.runtime.targets)) return this.kept.definitions;
    const from = readTargets(this.runtime.targets);
    const definitions = this.read();
    this.kept = from && {definitions, from};
    return definitions;
  }

  public release(): void {
    for (const event of CHANGE_EVENTS) this.runtime.off?.(event, this.forget);
    this.forget();
  }

  private read(): Definitions {
    const {targets} = this.runtime;
    const schemas = this.schemaOpcodes ? scanSchemaDefinitions(targets, this.schemaOpcodes) : {schemas: [], errors: []};
    const functions = scanFunctionDefinitions(targets, this.hatOpcodes, this.schemaOpcodes
      ? {resolveSchema: (reference, label) => resolveSchemaReference(schemas.schemas, reference, label)}
      : {});
    const byName = new Map<string, FunctionDefinition[]>();
    const byId = new Map<string, FunctionDefinition>();
    for (const definition of functions.functions) {
      if (definition.id !== undefined && !byId.has(definition.id)) byId.set(definition.id, definition);
      const named = byName.get(definition.name);
      if (named) named.push(definition);
      else byName.set(definition.name, [definition]);
    }
    return {functions, schemas, byName, byId};
  }
}

/** What to compare later, or null when a block table has no version. Clones share the blocks of their sprite. */
function readTargets(targets: readonly RuntimeTarget[]): ReadTarget[] | null {
  const read: ReadTarget[] = [];
  for (const target of targets) {
    if (target.isOriginal === false) continue;
    const version = target.blocks._cache?.scripts;
    if (!version) return null;
    read.push({target, name: target.getName?.(), blocks: target.blocks._blocks, version});
  }
  return read;
}

function isUnchanged(read: readonly ReadTarget[], targets: readonly RuntimeTarget[]): boolean {
  let index = 0;
  for (const target of targets) {
    if (target.isOriginal === false) continue;
    const before = read[index++];
    if (
      before?.target !== target ||
      before.version !== target.blocks._cache?.scripts ||
      before.blocks !== target.blocks._blocks ||
      before.name !== target.getName?.()
    ) return false;
  }
  return index === read.length;
}
