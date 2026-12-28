import {argumentBlockText, argumentShapesOf, argumentValue, readArgumentShape, type ArgumentShape} from './argument-blocks.js';
import {callBlockText, callShapeOf, collectArguments, readCallShape, type CallShape} from './call-inputs.js';
import {offerCallBlocks} from './call-block-port.js';
import {createFixedInputEditorDefinitions, registerFixedInputEditors} from './fixed-input-editors.js';
import {hasNameConflict, sameSprite} from './function-registry.js';
import {isJapanese, japaneseLabels, japaneseMenuTexts} from './japanese-labels.js';
import {jsonInputEditorDefinitions, registerJsonInputEditors} from './json-input-editors.js';
import {extensionConfig} from './config';
import definitions from './block-definitions.json';
import {
  createNamedFunctions,
  type CallOutcome,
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
  /** The text and arguments are an example; the palette has one block for each function or argument. */
  dynamic?: boolean;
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
/** Opcode of the call blocks with one input per argument. */
export const CALL_WITH_INPUTS_OPCODE = `${extensionConfig.id}_callFunctionWithInputs`;
/** Opcode of the blocks that report one argument and show its name. */
export const NAMED_ARGUMENT_OPCODE = `${extensionConfig.id}_namedArgument`;
const callBlockDefinition = blockDefinitions.find(({opcode}) => opcode === 'callFunctionWithInputs')!;

const PALETTE_REFRESH_DELAY_MS = 100;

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
  /** The call and argument blocks the palette was last built with, to rebuild it only on a change. */
  private paletteShapes = '';
  private paletteTimer: ReturnType<typeof setTimeout> | null = null;
  /** Editing a definition changes the palette. One edit can report several changes, so wait for the last. */
  private readonly schedulePaletteRefresh = () => {
    if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
    this.paletteTimer = setTimeout(() => {
      this.paletteTimer = null;
      if (this.shapesKey() === this.paletteShapes) return;
      this.runtime.extensionManager?.refreshBlocks?.(extensionConfig.id)?.catch(() => undefined);
    }, PALETTE_REFRESH_DELAY_MS);
  };
  private readonly withdrawCallBlocks: () => void;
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
    this.withdrawCallBlocks = offerCallBlocks(this.runtime, {
      opcode: CALL_WITH_INPUTS_OPCODE,
      callBlocks: (targetId) => {
        const target = this.runtime.getTargetById?.(targetId);
        return target ? this.callShapes(target).map((shape) => this.toCallBlock(callBlockDefinition, shape)) : [];
      }
    });
    this.upgradeScopes();
    this.runtime.on('PROJECT_LOADED', this.upgradeScopes);
    this.runtime.on('PROJECT_CHANGED', this.upgradeScopes);
    this.runtime.on('PROJECT_LOADED', this.schedulePaletteRefresh);
    this.runtime.on('PROJECT_CHANGED', this.schedulePaletteRefresh);
    this.runtime.on('RUNTIME_DISPOSED', this.releaseFixedInputEditors);
    this.runtime.on('PROJECT_LOADED', this.restoreFixedInputEditors);
  }

  public dispose(): void {
    this.withdrawCallBlocks();
    this.runtime.off?.('PROJECT_LOADED', this.upgradeScopes);
    this.runtime.off?.('PROJECT_CHANGED', this.upgradeScopes);
    this.runtime.off?.('PROJECT_LOADED', this.schedulePaletteRefresh);
    this.runtime.off?.('PROJECT_CHANGED', this.schedulePaletteRefresh);
    if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
    this.runtime.off?.('RUNTIME_DISPOSED', this.releaseFixedInputEditors);
    this.runtime.off?.('PROJECT_LOADED', this.restoreFixedInputEditors);
    this.fixedInputEditorsReleased = false;
    this.unregisterFixedInputEditors();
  }

  public getInfo(): Record<string, unknown> {
    const shapes = this.callShapes();
    const argumentShapes = this.argumentShapes();
    this.paletteShapes = this.shapesKey(shapes, argumentShapes);
    return {
      id: extensionConfig.id,
      name: Scratch.translate(definitions.extensionName),
      docsURI: extensionConfig.docsURI,
      blockIconURI: extensionConfig.blockIconURI,
      blocks: blockDefinitions.flatMap((block) =>
        {
        if (!block.dynamic) return [this.toScratchBlock(block)];
        return block === callBlockDefinition
          ? this.toCallBlocks(block, shapes)
          : this.toArgumentBlocks(block, argumentShapes);
      }
      ),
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

  /** One block per argument of the edited sprite's functions. See `argument-blocks.ts`. */
  public namedArgument(args: Args, util?: Util): string | number | boolean {
    const shape = readArgumentShape(args, util);
    return this.guard<string | number | boolean>(shape?.boolean ? false : '', () => {
      if (!shape) throw new Error('This block does not say which argument it reports.');
      return argumentValue(shape, this.functions.argumentsFor(util?.thread));
    });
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

  /** One block per function, with an input for each argument. See `call-inputs.ts`. */
  public callFunctionWithInputs(
    args: Args,
    util?: Util
  ): string | number | boolean | Promise<string | number | boolean> {
    return this.settleCall(() => {
      const shape = readCallShape(args, util);
      if (!shape) throw new Error('This call block does not say which function it calls.');
      return this.functions.callNow(
        shape.name,
        collectArguments(shape, args),
        util?.thread ? {caller: util.thread} : {}
      );
    });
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
    return this.settleCall(() =>
      this.functions.callNow(
        Scratch.Cast.toString(nameArg),
        parseArguments(Scratch.Cast.toString(argsArg)),
        util?.thread ? {caller: util.thread} : {}
      )
    );
  }

  private settleCall(call: () => CallOutcome): string | number | boolean | Promise<string | number | boolean> {
    const succeed = (result: unknown) => {
      this.lastErrorMessage = '';
      return toScratchValue(result);
    };
    const fail = (error: unknown) => {
      this.lastErrorMessage = messageOf(error);
      return '';
    };
    try {
      const outcome = call();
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

  /** The functions a sprite, by default the edited one, can call through a block with one input per argument. */
  private callShapes(target = this.runtime.getEditingTarget?.() ?? undefined): CallShape[] {
    try {
      return this.functions
        .visible(target)
        .flatMap((definition) => callShapeOf(definition) ?? []);
    } catch {
      // A broken definition must not break the block palette.
      return [];
    }
  }

  /** The arguments of the functions that the edited sprite defines: only their scripts can use them. */
  private argumentShapes(): ArgumentShape[] {
    const target = this.runtime.getEditingTarget?.() ?? undefined;
    if (!target) return [];
    try {
      return argumentShapesOf(
        this.functions.visible(target).filter((definition) => sameSprite(definition.target, target))
      );
    } catch {
      // A broken definition must not break the block palette.
      return [];
    }
  }

  private shapesKey(calls = this.callShapes(), args = this.argumentShapes()): string {
    return JSON.stringify([calls, args]);
  }

  private toArgumentBlocks(block: BlockDefinition, shapes: readonly ArgumentShape[]): Record<string, unknown>[] {
    return [
      {...this.toArgumentBlock(block, {name: '', boolean: false}), hideFromPalette: true},
      ...shapes.map((shape) => this.toArgumentBlock(block, shape))
    ];
  }

  private toArgumentBlock(block: BlockDefinition, shape: ArgumentShape): Record<string, unknown> {
    return {
      opcode: block.opcode,
      blockType: shape.boolean ? Scratch.BlockType.BOOLEAN : Scratch.BlockType.REPORTER,
      isDynamic: true,
      disableMonitor: true,
      text: argumentBlockText(shape),
      arguments: {},
      namedArgument: shape
    };
  }

  /**
   * The VM and the editor learn an opcode from the palette, so a hidden block always declares it.
   * Without that, a project whose functions are not callable from the edited sprite could not run.
   */
  private toCallBlocks(block: BlockDefinition, shapes: readonly CallShape[]): Record<string, unknown>[] {
    return [
      {...this.toCallBlock(block, {name: '', parameters: []}), hideFromPalette: true},
      ...shapes.map((shape) => this.toCallBlock(block, shape))
    ];
  }

  private toCallBlock(block: BlockDefinition, shape: CallShape): Record<string, unknown> {
    return {
      opcode: block.opcode,
      blockType: Scratch.BlockType[block.blockType],
      isDynamic: true,
      disableMonitor: true,
      text: isJapanese(Scratch.translate)
        ? callBlockText(shape, '関数', 'を呼び出す')
        : callBlockText(shape, Scratch.translate('call')),
      arguments: Object.fromEntries(
        shape.parameters.map(({input, type}) => [
          input,
          type === 'boolean'
            ? {type: Scratch.ArgumentType.BOOLEAN}
            : type === 'string'
              ? {type: Scratch.ArgumentType.STRING, defaultValue: ''}
              : {type: Scratch.ArgumentType.NUMBER, defaultValue: 0}
        ])
      ),
      namedFunction: shape
    };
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
