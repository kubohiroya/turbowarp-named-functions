import {createFixedInputEditorDefinitions, registerFixedInputEditors} from './fixed-input-editors.js';
import {hasNameConflict} from './function-registry.js';
import {isJapanese, japaneseLabels, japaneseMenuTexts} from './japanese-labels.js';
import {jsonInputEditorDefinitions, registerJsonInputEditors} from './json-input-editors.js';
import {extensionConfig} from './config';
import definitions from './block-definitions.json';
import {
  createNamedFunctions,
  parseJsonOrText,
  readArgumentPath,
  resolveSchemaReference,
  toScratchValue,
  type NamedFunctions,
  type NamedFunctionsOptions,
  type SchemaBlockOpcodes,
  upgradeLegacyScopes
} from './composition.js';
import type {BlockUtilityLike, RuntimeLike, RuntimeTarget} from './runtime-types.js';

type BlockTypeName = 'COMMAND' | 'REPORTER' | 'BOOLEAN' | 'HAT';
type ArgumentTypeName = 'STRING' | 'NUMBER' | 'BOOLEAN';

interface DefinitionArgument {
  type: ArgumentTypeName;
  defaultValue: string;
  menu?: string;
}

interface BlockDefinition {
  opcode: string;
  blockType: BlockTypeName;
  text: string;
  arguments: Record<string, DefinitionArgument>;
}

interface MenuDefinition {
  acceptReporters: boolean;
  /** Fixed choices, or the name of the method that lists them when the menu opens. */
  items: Array<string | {text: string; value: string}> | string;
}

const blockDefinitions = definitions.blocks as readonly BlockDefinition[];
const menuDefinitions = definitions.menus as Record<string, MenuDefinition>;

export const DEFINE_FUNCTION_OPCODE = `${extensionConfig.id}_defineFunction`;
export const DEFINE_SCHEMA_OPCODE = `${extensionConfig.id}_defineSchema`;

/** Opcodes of the blocks that make up a `define schema` stack. */
export const SCHEMA_BLOCK_OPCODES: SchemaBlockOpcodes = {
  hat: DEFINE_SCHEMA_OPCODE,
  property: `${extensionConfig.id}_schemaProperty`,
  propertySchema: `${extensionConfig.id}_schemaPropertySchema`,
  propertyArraySchema: `${extensionConfig.id}_schemaPropertyArraySchema`,
  constraint: `${extensionConfig.id}_schemaConstraint`,
  allowedValues: `${extensionConfig.id}_schemaAllowedValues`,
  additionalProperties: `${extensionConfig.id}_schemaAdditionalProperties`
};

export type NamedFunctionsExtensionDependencies = Omit<NamedFunctionsOptions, 'functionHatOpcode'>;

type Args = Record<string, unknown>;
type Util = BlockUtilityLike & {stopThisScript?: () => void};

/** Block surface over the named-functions composition. */
export class NamedFunctionsExtension implements TurboWarpExtension {
  private lastErrorMessage = '';
  private readonly functions: NamedFunctions;
  private readonly runtime: RuntimeLike;
  private readonly scopeChecked = new WeakSet<RuntimeTarget>();
  /** Old hats can arrive with a project, an uploaded sprite, or this extension being added. */
  private readonly upgradeScopes = () => {
    upgradeLegacyScopes(this.runtime.targets, DEFINE_FUNCTION_OPCODE, this.scopeChecked);
  };
  private unregisterFixedInputEditors: () => void;
  /**
   * Loading a project disposes the runtime, which releases the editor registration, but the
   * extension stays loaded for the next project. Register again once that project has loaded.
   */
  private fixedInputEditorsReleased = false;
  private readonly releaseFixedInputEditors = () => {
    this.fixedInputEditorsReleased = true;
  };
  private readonly restoreFixedInputEditors = () => {
    if (!this.fixedInputEditorsReleased) return;
    this.fixedInputEditorsReleased = false;
    this.unregisterFixedInputEditors = this.registerEditors();
  };

  public constructor(deps: NamedFunctionsExtensionDependencies) {
    this.runtime = deps.runtime;
    this.unregisterFixedInputEditors = this.registerEditors();
    try {
      this.functions = createNamedFunctions({
        ...deps,
        functionHatOpcode: DEFINE_FUNCTION_OPCODE,
        schemaBlockOpcodes: SCHEMA_BLOCK_OPCODES
      });
    } catch (error) {
      this.unregisterFixedInputEditors();
      throw error;
    }
    this.upgradeScopes();
    this.runtime.on('PROJECT_LOADED', this.upgradeScopes);
    this.runtime.on('PROJECT_CHANGED', this.upgradeScopes);
    this.runtime.on('RUNTIME_DISPOSED', this.releaseFixedInputEditors);
    this.runtime.on('PROJECT_LOADED', this.restoreFixedInputEditors);
  }

  public dispose(): void {
    this.runtime.off?.('PROJECT_LOADED', this.upgradeScopes);
    this.runtime.off?.('PROJECT_CHANGED', this.upgradeScopes);
    this.runtime.off?.('RUNTIME_DISPOSED', this.releaseFixedInputEditors);
    this.runtime.off?.('PROJECT_LOADED', this.restoreFixedInputEditors);
    this.fixedInputEditorsReleased = false;
    this.unregisterFixedInputEditors();
  }

  public getInfo(): Record<string, unknown> {
    return {
      id: extensionConfig.id,
      name: Scratch.translate(definitions.extensionName),
      docsURI: extensionConfig.docsURI,
      blockIconURI: extensionConfig.blockIconURI,
      blocks: blockDefinitions.map((block) => this.toScratchBlock(block)),
      menus: Object.fromEntries(
        Object.entries(menuDefinitions).map(([id, menu]) => [
          id,
          {
            acceptReporters: menu.acceptReporters,
            items:
              typeof menu.items === 'string'
                ? menu.items
                : menu.items.map((item) =>
                    typeof item === 'string' ? item : {text: menuText(item.text), value: item.value}
                  )
          }
        ])
      )
    };
  }

  // ---- definition ---------------------------------------------------------------------------

  public defineFunction(args: Args, util?: Util): boolean {
    return this.functions.matchHat(Scratch.Cast.toString(args.NAME), util?.thread);
  }

  /**
   * A `define schema` stack is a declaration, not a script: the hat never activates, and the blocks
   * under it do nothing if a user clicks the stack.
   */
  public defineSchema(): boolean {
    return false;
  }

  public schemaProperty(): void {}

  public schemaPropertySchema(): void {}

  public schemaPropertyArraySchema(): void {}

  public schemaConstraint(): void {}

  public schemaAllowedValues(): void {}

  public schemaAdditionalProperties(): void {}

  public schemaJson(args: Args): string {
    return this.guard('', () => {
      const scan = this.functions.schemas();
      try {
        return JSON.stringify(
          resolveSchemaReference(scan.schemas, Scratch.Cast.toString(args.NAME), 'schema name')
        );
      } catch (error) {
        // A schema that failed to load is simply absent, so name the definition errors as well.
        if (scan.errors.length === 0) throw error;
        throw new Error(`${messageOf(error)} (invalid schema definitions: ${scan.errors.join('; ')})`);
      }
    });
  }

  public isSchemaDefined(args: Args): boolean {
    try {
      resolveSchemaReference(this.functions.schemas().schemas, Scratch.Cast.toString(args.NAME), 'schema name');
      return true;
    } catch {
      return false;
    }
  }

  public functionArgument(args: Args, util?: Util): string | number | boolean {
    return this.guard('', () =>
      toScratchValue(readArgumentPath(this.functions.argumentsFor(util?.thread), Scratch.Cast.toString(args.PATH)))
    );
  }

  public functionArgumentsJson(_args: Args, util?: Util): string {
    return this.guard('', () => JSON.stringify(this.functions.argumentsFor(util?.thread) ?? null));
  }

  public returnValue(args: Args, util?: Util): void {
    this.guard(undefined, () => {
      this.functions.returnFrom(util?.thread, parseJsonOrText(Scratch.Cast.toString(args.VALUE)));
      util?.stopThisScript?.();
    });
  }

  // ---- calls --------------------------------------------------------------------------------

  /**
   * Returns the result itself when the call settled while it was made (TurboWarp Plus VM), so the
   * calling script continues in the same step. Otherwise returns a promise and the script waits.
   */
  public callFunction(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.callByName(args.NAME, args.ARGS, util);
  }

  public callFunctionFromMenu(
    args: Args,
    util?: Util
  ): string | number | boolean | Promise<string | number | boolean> {
    return this.callByName(args.FUNCTION, args.ARGS, util);
  }

  /** Lists the functions the edited sprite can call, for `call [FUNCTION] with [ARGS]`. */
  public functionMenu(targetId?: string | null): Array<{text: string; value: string}> {
    const target = targetId ? this.runtime.getTargetById?.(targetId) : undefined;
    let names: string[] = [];
    try {
      names = this.functions.visible(target).map((definition) => definition.name);
    } catch {
      // A broken definition must not break the block palette.
    }
    if (names.length === 0) return [{text: menuText('(no functions)'), value: ''}];
    return names.map((name) => ({text: name, value: name}));
  }

  public startFunction(args: Args, util?: Util): string {
    return this.guard('', () => {
      const ref = this.functions.start(
        Scratch.Cast.toString(args.NAME),
        parseArguments(Scratch.Cast.toString(args.ARGS)),
        util?.thread ? {caller: util.thread} : {}
      );
      return JSON.stringify(ref);
    });
  }

  public async awaitResult(args: Args): Promise<string | number | boolean> {
    try {
      const result = await this.functions.await(parseJsonOrText(Scratch.Cast.toString(args.PROMISE)));
      this.lastErrorMessage = '';
      return toScratchValue(result);
    } catch (error) {
      this.lastErrorMessage = messageOf(error);
      return '';
    }
  }

  public async awaitAll(args: Args): Promise<string> {
    try {
      const results = await this.functions.awaitAll(parseJsonOrText(Scratch.Cast.toString(args.PROMISES)));
      this.lastErrorMessage = '';
      return JSON.stringify(results);
    } catch (error) {
      this.lastErrorMessage = messageOf(error);
      return '';
    }
  }

  public isSettled(args: Args): boolean {
    return this.functions.isSettled(parseJsonOrText(Scratch.Cast.toString(args.PROMISE)));
  }

  public isDefined(args: Args, util?: Util): boolean {
    return this.functions.isDefined(Scratch.Cast.toString(args.NAME), util?.thread?.target);
  }

  public lastError(): string {
    return this.lastErrorMessage;
  }

  // ---- internals ----------------------------------------------------------------------------

  /** Registers every data editor; the returned function removes them all. */
  private registerEditors(): () => void {
    const scratch = typeof Scratch === 'undefined' ? {} : Scratch;
    const removers: (() => void)[] = [];
    const unregister = () => {
      for (const remove of removers.splice(0).reverse()) remove();
    };
    try {
      removers.push(registerFixedInputEditors(
        scratch,
        createFixedInputEditorDefinitions((where, name, scope) => {
          const target = this.runtime.getTargetById?.(where.targetId);
          return target !== undefined &&
            hasNameConflict(this.runtime.targets, DEFINE_FUNCTION_OPCODE, {target, blockId: where.blockId, name, scope});
        }, {
          list: () => schemaNames(this.functions.schemas().schemas),
          resolve: (reference, label) => resolveSchemaReference(this.functions.schemas().schemas, reference, label)
        }),
        this.runtime
      ));
      // Called only while a dialog is open, after the constructor has created the functions.
      removers.push(registerJsonInputEditors(
        scratch,
        jsonInputEditorDefinitions((targetId) => this.functions.visible(this.runtime.getTargetById?.(targetId))),
        this.runtime
      ));
    } catch (error) {
      unregister();
      throw error;
    }
    return unregister;
  }

  private callByName(
    nameArg: unknown,
    argsArg: unknown,
    util?: Util
  ): string | number | boolean | Promise<string | number | boolean> {
    const succeed = (result: unknown) => {
      this.lastErrorMessage = '';
      return toScratchValue(result);
    };
    const fail = (error: unknown) => {
      this.lastErrorMessage = messageOf(error);
      return '';
    };
    try {
      const outcome = this.functions.callNow(
        Scratch.Cast.toString(nameArg),
        parseArguments(Scratch.Cast.toString(argsArg)),
        util?.thread ? {caller: util.thread} : {}
      );
      if (outcome.state === 'fulfilled') return succeed(outcome.value);
      if (outcome.state === 'rejected') return fail(outcome.error);
      return outcome.promise.then(succeed, fail);
    } catch (error) {
      return fail(error);
    }
  }

  private guard<T>(fallback: T, action: () => T): T {
    try {
      const result = action();
      this.lastErrorMessage = '';
      return result;
    } catch (error) {
      this.lastErrorMessage = messageOf(error);
      return fallback;
    }
  }

  private toScratchBlock(block: BlockDefinition): Record<string, unknown> {
    const scratchBlock: Record<string, unknown> = {
      opcode: block.opcode,
      blockType: Scratch.BlockType[block.blockType],
      text: (isJapanese(Scratch.translate) ? japaneseLabels[block.opcode] : undefined) ?? Scratch.translate(block.text),
      arguments: Object.fromEntries(
        Object.entries(block.arguments).map(([name, argument]) => [
          name,
          {
            type: Scratch.ArgumentType[argument.type],
            defaultValue: argument.defaultValue,
            ...(argument.menu ? {menu: argument.menu} : {})
          }
        ])
      )
    };
    if (block.blockType === 'HAT') scratchBlock.isEdgeActivated = false;
    return scratchBlock;
  }
}

function menuText(text: string): string {
  return (isJapanese(Scratch.translate) ? japaneseMenuTexts[text] : undefined) ?? Scratch.translate(text);
}

/** `Name`, or `Name@version` for every version of a name defined more than once. */
function schemaNames(schemas: readonly {name: string; version: string}[]): string[] {
  const counts = new Map<string, number>();
  for (const schema of schemas) counts.set(schema.name, (counts.get(schema.name) ?? 0) + 1);
  const names = schemas.map((schema) => counts.get(schema.name)! > 1 ? `${schema.name}@${schema.version}` : schema.name);
  return [...new Set(names)].sort();
}

/** ARGS text: empty means `{}`; otherwise it must be JSON. */
function parseArguments(text: string): unknown {
  if (text.trim().length === 0) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('ARGS must be JSON text, for example {"a":1}.');
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
