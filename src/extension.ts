import {isJapanese} from '@kubohiroya/turbowarp-runtime-adapter/extension';
import {registerBlockEditors, type BlockEditorRegistration} from '@kubohiroya/turbowarp-extension-data-editor';
import {offerCompiledCalls, RETIRE, type CompiledCallsOptions, type CompilerParts} from './compiled-calls.js';
import {applyToList, compareWith, parseList, type ArrayFunctionRequest, type ArrayOperation} from './array-functions.js';
import {
  arrayFrom, copyWithin, fill, includes, isArray, plainMethod, searchFrom, slice, toSpliced, valueMethod, withItem
} from './array-methods.js';
import {callBlockText, callShapeOf, collectArguments, label, readCallShape, type CallShape} from './call-inputs.js';
import {offerCallBlocks} from './call-block-port.js';
import {
  ArgumentRenames,
  definitionArguments,
  definitionBlockText,
  definitionBlockXml,
  readArgumentName,
  readDefinitionValues,
  readRunningDefinition,
  type ShownArgument,
  type DefinitionValues
} from './definition-block.js';
import {leaveLoop} from './loop-control.js';
import {
  catchError, caughtPart, enterCompiledTry, enterTry, findTry, isTrying, leaveCompiledTry, readPart, resumeWithError, ThrownError
} from './try-catch.js';
import {deepEqual, readItem, shallowEqual} from './equality.js';
import {offerDefinitionBlocks, type DefinitionBlock} from './definition-block-port.js';
import {offerFunctionCalls, readArgumentBlock} from './function-calls-port.js';
import {offerFunctionValues} from './function-value-port.js';
import {offerItemBlocks} from './item-blocks-port.js';
import {ITEM_BLOCKS, PALETTE} from './palette.js';
import {catchErrors} from './errors-port.js';
import {offerSchemas} from './schema-port.js';
import {functionTexts} from './function-dialog.js';
import {functionLabel, installFunctionEditor, type FunctionEditor, type FunctionEditorHost} from './function-editor.js';
import {functionKey, newFunctionId, readFunctionKey} from './function-id.js';
import {createFixedInputEditorDefinitions} from './fixed-input-editors.js';
import {hasNameConflict, parseSchema, sameSprite} from './function-registry.js';
import {projectOpcode} from './project-opcode.js';
import {japaneseLabels, japaneseMenuTexts} from './japanese-labels.js';
import {jsonInputEditorDefinitions} from './json-input-editors.js';
import {extensionConfig} from './config';
import definitions from './block-definitions.json';
import {
  createNamedFunctions,
  type CallOutcome,
  parseJsonOrText,
  resolveSchemaReference,
  toScratchValue,
  type NamedFunctions,
  type NamedFunctionsOptions,
  type SchemaBlockOpcodes,
  upgradeLegacyRunModes,
  upgradeLegacyScopes
} from './composition.js';
import type {ScratchApi, TurboWarpExtension} from './runtime-api.js';
import {runningAnonymousBlock} from './anonymous-functions.js';
import {identifyAnonymousFunctions} from './anonymous-id.js';
import {offerBlockNotes} from './block-notes-port.js';
import {AwaitedResults, ON_FAILURE, ON_RESULT, waitForBranch, type Awaited} from './await-branches.js';
import {showBlockWarnings, type BlockWarnings} from './block-warnings.js';
import {closureIssueMessage, closureIssues, closureIssueText, isClosureError, type ClosureIssue} from './closure-issues.js';
import {captureScopes, offerClosures, readScopes} from './closures-port.js';
import {capture, freeReads, parametersOf, readVisibleArgument, type ClosureOpcodes} from './closures.js';
import {CallFailure, resultOf} from './call-result.js';
import {readFunctionRef, type FunctionRef} from './function-reference.js';
import type {BlockUtilityLike, RuntimeLike, RuntimeTarget, RuntimeThread} from './runtime-types.js';

type BlockTypeName = 'COMMAND' | 'REPORTER' | 'BOOLEAN' | 'HAT' | 'LOOP' | 'CONDITIONAL';
type ArgumentTypeName = 'STRING' | 'NUMBER' | 'BOOLEAN';

interface DefinitionArgument {
  type: ArgumentTypeName;
  /** Left out, a new block starts with the first choice of its menu. An empty text would show no choice. */
  defaultValue?: string;
  menu?: string;
}

interface BlockDefinition {
  opcode: string;
  blockType: BlockTypeName;
  /** A line above each script, for a block that holds several. */
  /** One line for each script that the block holds. */
  text: string;
  arguments: Record<string, DefinitionArgument>;
  /** The text and arguments are an example: each placed block has its own, in its mutation. */
  dynamic?: boolean;
  /** How many scripts the block holds, when it is not a loop. */
  branchCount?: number;
  /** `square` for a value block that holds a script, which a round one is not drawn around. */
  shape?: 'square';
  /** The value depends on the script that asks, so a monitor on the stage would have nothing to show. */
  disableMonitor?: boolean;
}

/** What a sprite or the stage tells about its variables and lists. */
interface VariableHolder {
  /** By id, without those for all sprites. */
  variables?: Record<string, {name: string; type: string}>;
  /** Also finds those for all sprites. */
  lookupVariableByNameAndType?(name: string, type: string): {value: unknown} | null | undefined;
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
/** Opcode of the blocks that start a function, with one input per argument. */
export const START_WITH_INPUTS_OPCODE = `${extensionConfig.id}_startFunctionWithInputs`;
/** Opcode of the hat that shows the arguments of its function as blocks. */
export const DEFINE_WITH_ARGUMENTS_OPCODE = `${extensionConfig.id}_defineFunctionWithArguments`;
/** Opcode of the blocks that stand for one argument, in that hat and in the script under it. */
export const NAMED_ARGUMENT_OPCODE = `${extensionConfig.id}_namedArgument`;
/** Opcode of the block that reports a function as a value. */
export const FUNCTION_REFERENCE_OPCODE = `${extensionConfig.id}_functionReference`;
/** Opcode of the block that holds a function without a name and reports it as a value. */
export const ANONYMOUS_FUNCTION_OPCODE = `${extensionConfig.id}_anonymousFunction`;
/** Opcode of the block that waits for a call and runs one of its two scripts. */
export const AWAIT_BRANCHES_OPCODE = `${extensionConfig.id}_awaitBranches`;
/** Every hat that defines a function. */
export const FUNCTION_HAT_OPCODES: readonly string[] = [DEFINE_FUNCTION_OPCODE, DEFINE_WITH_ARGUMENTS_OPCODE];
const callBlockDefinition = blockDefinitions.find(({opcode}) => opcode === 'callFunctionWithInputs')!;
const startBlockDefinition = blockDefinitions.find(({opcode}) => opcode === 'startFunctionWithInputs')!;

/** What the hat in the palette defines. */
const NO_ARGUMENTS = JSON.stringify({type: 'object', properties: {}, required: [], additionalProperties: false});
const NEW_DEFINITION: DefinitionValues = {
  name: 'my_function',
  scope: 'global',
  description: '',
  schema: JSON.stringify({
    type: 'object',
    properties: {a: {type: 'number'}, b: {type: 'number'}},
    required: ['a', 'b'],
    additionalProperties: false
  }),
  returns: '',
  exportAs: 'none',
  runMode: 'instant'
};

/** The blocks that call a function for items; without an operation, their METHOD names it. */
const ITEM_CALLS: Record<string, {operation?: ArrayOperation; test?: boolean}> = {
  mapList: {operation: 'map'},
  filterList: {operation: 'filter'},
  reduceList: {operation: 'reduce'},
  arrayWithFunction: {},
  arrayTest: {test: true},
  arrayReduce: {},
  arrayForEach: {operation: 'forEach'}
};

/** Blocks that change the stack of their script, which only the interpreter has. */
const INTERPRETED_OPCODES: ReadonlySet<string> = new Set(['breakLoop', 'continueLoop', 'tryCatch']);
/** `Thread.STATUS_*` of the VM. */
const RUNNING = 0;
const PROMISE_WAIT = 1;
/** For a block whose script goes on elsewhere. */
const never = (): Promise<never> => new Promise(() => undefined);
const ITEM_OPCODES: ReadonlySet<string> = new Set(ITEM_BLOCKS);

const PALETTE_REFRESH_DELAY_MS = 100;
const FOLLOW_DELAY_MS = 150;
/** `Scratch.BlockShape.SQUARE`, which hosts other than TurboWarp may lack. */
const SQUARE_BLOCK_SHAPE = 3;

/** Opcodes of the blocks that make up a `define schema` stack. */
export const SCHEMA_BLOCK_OPCODES: SchemaBlockOpcodes = {
  hat: DEFINE_SCHEMA_OPCODE,
  property: `${extensionConfig.id}_schemaProperty`,
  propertySchema: `${extensionConfig.id}_schemaPropertySchema`,
  propertyArraySchema: `${extensionConfig.id}_schemaPropertyArraySchema`,
  propertyFunction: `${extensionConfig.id}_schemaPropertyFunction`,
  constraint: `${extensionConfig.id}_schemaConstraint`,
  allowedValues: `${extensionConfig.id}_schemaAllowedValues`,
  additionalProperties: `${extensionConfig.id}_schemaAdditionalProperties`
};

export type NamedFunctionsExtensionDependencies = Omit<
  NamedFunctionsOptions,
  'functionHatOpcode' | 'functionHatWithArgumentsOpcode' | 'anonymousFunctionOpcode'
> & {
  /** What the host gives this extension. Without it, the page's own `Scratch`. */
  scratch?: ScratchApi;
  /** The VM's compiler (TurboWarp Plus). Without it, each call runs the function as a script of its own. */
  compiler?: CompilerParts;
};

type Args = Record<string, unknown>;
type Util = BlockUtilityLike & {stopThisScript?: () => void};

/** One running `for each item of`, kept while the blocks inside it run. */
interface ItemLoop {
  items: readonly unknown[];
  index: number;
  /** How many loops of the script this one is inside. */
  depth: number;
}
const ITEM_LOOP = 'namedFunctionsItemLoop';

/** Block surface over the named-functions composition. */
export class NamedFunctionsExtension implements TurboWarpExtension {
  /** `last function error`. */
  private readonly error = {last: ''};
  /** The loops each script is inside, innermost last. */
  private readonly itemLoops = new WeakMap<object, ItemLoop[]>();
  private readonly awaited = new AwaitedResults(
    (opcode) => opcode === this.inProject(AWAIT_BRANCHES_OPCODE),
    (opcode) => opcode === this.inProject(ANONYMOUS_FUNCTION_OPCODE)
  );
  /**
   * Errors on their way to a `try` in a script further out, and the script each comes to next. Looking for the `try`
   * again at each function would take long.
   */
  private readonly passedOn = new WeakMap<Error, RuntimeThread>();
  private readonly givenScratch: ScratchApi | undefined;
  /** The page's `Scratch` is read on every use, and is absent where only the functions are used. */
  private get scratch(): ScratchApi {
    return this.givenScratch ?? (typeof Scratch === 'undefined' ? ({} as ScratchApi) : Scratch);
  }
  private readonly inProject = (opcode: string): string => projectOpcode(opcode, this.scratch);
  private readonly functions: NamedFunctions;
  private readonly runtime: RuntimeLike;
  private readonly scopeChecked = new WeakSet<RuntimeTarget>();
  private readonly runModeChecked = new WeakSet<RuntimeTarget>();
  /** Old hats can arrive with a project, an uploaded sprite, or this extension being added. */
  private readonly upgradeHats = () => {
    upgradeLegacyScopes(this.runtime.targets, this.inProject(DEFINE_FUNCTION_OPCODE), this.scopeChecked);
    upgradeLegacyRunModes(this.runtime.targets, this.inProject(DEFINE_FUNCTION_OPCODE), this.runModeChecked);
    identifyAnonymousFunctions(this.runtime.targets, this.inProject(ANONYMOUS_FUNCTION_OPCODE));
  };
  /** The call and argument blocks the palette was last built with, to rebuild it only on a change. */
  private paletteShapes = '';
  private paletteTimer: ReturnType<typeof setTimeout> | null = null;
  /** Editing a definition changes the palette. One edit can report several changes, so wait for the last. */
  private readonly schedulePaletteRefresh = () => {
    if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
    this.paletteTimer = setTimeout(() => {
      this.paletteTimer = null;
      if (this.paletteKey() === this.paletteShapes) return;
      this.runtime.extensionManager?.refreshBlocks?.(extensionConfig.id)?.catch(() => undefined);
    }, PALETTE_REFRESH_DELAY_MS);
  };
  private disposed = false;
  private readonly withdrawCallBlocks: () => void;
  private readonly withdrawDefinitionBlocks: () => void;
  private readonly withdrawFunctionValues: () => void;
  private readonly withdrawSchemas: () => void;
  private readonly withdrawFunctionCalls: () => void;
  private readonly stopCatching: () => void;
  private readonly withdrawClosures: () => void;
  private readonly withdrawBlockNotes: () => void;
  private readonly withdrawCompiledCalls: (() => void) | undefined;
  private readonly withdrawItemBlocks: () => void;
  /** Other extensions whose blocks for arrays run here: the saved opcode of each block. */
  private readonly adopted = new Set<(opcode: string) => string>();
  private showsMore = false;
  /** Absent where the editor has no editors for block inputs. */
  private readonly inputEditors: BlockEditorRegistration | undefined;
  /** Whether the registered forms are in Japanese; their labels are fixed when they are registered. */
  private readonly argumentRenames = new ArgumentRenames();
  private formsInJapanese = false;
  private warnings: BlockWarnings | undefined;
  private givenVm: ScratchApi['vm'];
  private readonly editorHost: FunctionEditorHost;
  private functionEditor: FunctionEditor | undefined;
  private settling = false;
  private readonly settleFunctions = () => {
    if (this.settling) return;
    this.settling = true;
    // One edit reports several changes.
    queueMicrotask(() => {
      this.settling = false;
      if (!this.disposed) this.functionEditor?.separateCopies();
    });
    this.followFunctions();
  };
  private followTimer: ReturnType<typeof setTimeout> | null = null;
  /** An editor can deliver one edit or undo in parts, and the calls may be among them. */
  private readonly followFunctions = () => {
    if (this.followTimer !== null) clearTimeout(this.followTimer);
    this.followTimer = setTimeout(() => {
      this.followTimer = null;
      if (!this.disposed && this.functionEditor?.follow() === false) this.followFunctions();
    }, FOLLOW_DELAY_MS);
  };
  private spriteCount = 0;
  private readonly settleNow = () => {
    const count = this.runtime.targets.filter(({isOriginal}) => isOriginal !== false).length;
    if (count === this.spriteCount) return;
    this.spriteCount = count;
    this.functionEditor?.separateCopies();
    this.followFunctions();
  };
  private readonly refreshWarnings = () => this.warnings?.schedule();

  public constructor({scratch, ...deps}: NamedFunctionsExtensionDependencies) {
    this.givenScratch = scratch;
    this.runtime = deps.runtime;
    this.editorHost = this.makeEditorHost();
    this.formsInJapanese = isJapanese(this.scratch);
    // What these definitions read of the functions, they read only while a dialog is open, after the functions have been created.
    this.inputEditors = this.registerInputEditors();
    try {
      this.functions = createNamedFunctions({
        ...deps,
        functionHatOpcode: this.inProject(DEFINE_FUNCTION_OPCODE),
        functionHatWithArgumentsOpcode: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
        anonymousFunctionOpcode: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
        schemaBlockOpcodes: Object.fromEntries(
          Object.entries(SCHEMA_BLOCK_OPCODES).map(([role, opcode]) => [role, this.inProject(opcode)])
        ) as unknown as SchemaBlockOpcodes
      });
    } catch (error) {
      this.inputEditors?.dispose();
      throw error;
    }
    this.withdrawCallBlocks = offerCallBlocks(this.runtime, {
      opcode: this.inProject(CALL_WITH_INPUTS_OPCODE),
      opcodes: [this.inProject(CALL_WITH_INPUTS_OPCODE), this.inProject(START_WITH_INPUTS_OPCODE)],
      callBlocks: (targetId, opcode = this.inProject(CALL_WITH_INPUTS_OPCODE)) => {
        const target = this.runtime.getTargetById?.(targetId);
        // An editor tells these apart by their names. The calls of those with an id follow by themselves.
        return target ? this.callShapes(target).filter(({id}) => id === undefined).map((shape) => this.toCallBlock(this.withInputs(opcode), shape)) : [];
      },
      renamedArguments: (name, before, after) => this.argumentRenames.find(name, before, after)
    });
    this.withdrawDefinitionBlocks = offerDefinitionBlocks(this.runtime, {
      hatOpcode: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
      argumentOpcode: this.inProject(NAMED_ARGUMENT_OPCODE),
      definitionBlock: (values) => this.definitionBlock(values),
      newDefinition: (targetId, name) => {
        const {info, arguments: parameters} = this.definitionBlock({
          id: newFunctionId(), name, scope: this.runtime.getTargetById?.(targetId)?.isStage ? 'global' : 'sprite', description: '',
          schema: NO_ARGUMENTS, returns: '', exportAs: 'none', runMode: 'instant'
        });
        const type = this.inProject(NAMED_ARGUMENT_OPCODE);
        return definitionBlockXml({type: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE), info}, parameters.map((argument) => ({...argument, type})));
      }
    });
    this.withdrawFunctionValues = offerFunctionValues(this.runtime, {
      opcode: this.inProject(FUNCTION_REFERENCE_OPCODE),
      functionValue: (targetId, name) => {
        const target = this.runtime.getTargetById?.(targetId);
        try {
          return target && JSON.stringify(this.functions.reference(name, target));
        } catch {
          return undefined;
        }
      }
    });
    this.withdrawSchemas = offerSchemas(this.runtime, {
      schema: (text) => this.withSchemas((resolveSchema) => parseSchema(text, 'schema', false, {resolveSchema}))
    });
    this.withdrawFunctionCalls = this.offerCalls();
    this.stopCatching = catchErrors(this.runtime, this.inProject(`${extensionConfig.id}_`), {
      catches: (thread) => thread !== undefined && this.isCaught(thread),
      fail: (thread, error, waited) => this.failed(thread, error, waited)
    });
    this.withdrawClosures = offerClosures(this.runtime, {
      scopeVariables: (thread) => readScopes(this.functions.capturedFor(thread as RuntimeThread)?.scope)
    });
    this.withdrawBlockNotes = offerBlockNotes(this.runtime, {
      notes: (targetId, locale) => {
        const target = this.runtime.getTargetById?.(targetId);
        const japanese = isJapanese({translate: {language: locale}});
        return target ? this.issuesOf(target).map((issue) => ({
          blockId: issue.blockId,
          message: closureIssueMessage(issue, japanese),
          level: isClosureError(issue) ? 'problem' : 'caution'
        })) : [];
      }
    });
    const each = Object.fromEntries(Object.entries(ITEM_CALLS).map(([name, call]) => [this.inProject(`${extensionConfig.id}_${name}`), call]));
    const commands = new Set([this.inProject(`${extensionConfig.id}_arrayForEach`)]);
    const moreMenus = new Set<string>();
    this.withdrawItemBlocks = offerItemBlocks(this.runtime, {
      run: (opcode, args, util) => ITEM_OPCODES.has(opcode)
        ? (this as unknown as Record<string, (args: Args, util?: Util) => unknown>)[opcode]!(args, util as Util | undefined) : '',
      menu: (name, targetId) => name === 'listNames' ? this.listMenu(targetId) : this.functionMenu(targetId),
      adopt: (opcodeOf) => {
        const menu = {opcode: opcodeOf('menu_functionValues'), field: 'functionValues'};
        for (const [name, call] of Object.entries(ITEM_CALLS)) each[opcodeOf(name)] = call;
        commands.add(opcodeOf('arrayForEach'));
        moreMenus.add(menu.opcode);
        this.editorHost.menus.push(menu);
        this.adopted.add(opcodeOf);
        this.refreshPalette();
        return () => {
          for (const name of Object.keys(ITEM_CALLS)) delete each[opcodeOf(name)];
          commands.delete(opcodeOf('arrayForEach'));
          moreMenus.delete(menu.opcode);
          this.editorHost.menus.splice(this.editorHost.menus.indexOf(menu), 1);
          this.adopted.delete(opcodeOf);
          this.refreshPalette();
        };
      }
    });
    this.withdrawCompiledCalls = deps.compiler && offerCompiledCalls({
      runtime: this.runtime,
      parts: deps.compiler,
      opcodes: {
        callWithInputs: this.inProject(CALL_WITH_INPUTS_OPCODE),
        returnValue: this.inProject(`${extensionConfig.id}_returnValue`),
        argumentPath: this.inProject(`${extensionConfig.id}_functionArgument`),
        argumentNamed: this.inProject(NAMED_ARGUMENT_OPCODE),
        functionReference: this.inProject(FUNCTION_REFERENCE_OPCODE),
        anonymousFunction: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
        each
      },
      commands,
      moreMenus,
      functionMenu: {opcode: this.inProject(`${extensionConfig.id}_menu_functionValues`), field: 'functionValues'},
      resolve: (name, caller) => this.functions.resolve(name, caller),
      error: this.error,
      control: {
        opcodes: {
          breakLoop: this.inProject(`${extensionConfig.id}_breakLoop`),
          continueLoop: this.inProject(`${extensionConfig.id}_continueLoop`),
          tryCatch: this.inProject(`${extensionConfig.id}_tryCatch`),
          caughtError: this.inProject(`${extensionConfig.id}_caughtError`)
        },
        itemLoops: () => this.itemOpcodes('forEachItem'),
        endItemLoops: (thread, states) => this.endItemLoops(thread, states),
        ...this.compiledTry()
      },
      passOn: (thread, error) => {
        if (!thread) return false;
        if (isTrying(thread)) throw error;
        return this.passOn(thread, error);
      }
    });
    this.upgradeHats();
    this.runtime.on('PROJECT_LOADED', this.upgradeHats);
    this.runtime.on('PROJECT_CHANGED', this.upgradeHats);
    this.runtime.on('PROJECT_LOADED', this.schedulePaletteRefresh);
    this.runtime.on('PROJECT_CHANGED', this.schedulePaletteRefresh);
    this.showWarnings();
    this.extendEditor();
  }

  public dispose(): void {
    this.disposed = true;
    this.stopCatching();
    this.withdrawCallBlocks();
    this.withdrawDefinitionBlocks();
    this.withdrawFunctionValues();
    this.withdrawSchemas();
    this.withdrawFunctionCalls();
    this.withdrawClosures();
    this.withdrawBlockNotes();
    this.withdrawCompiledCalls?.();
    this.withdrawItemBlocks();
    this.runtime.off?.('PROJECT_LOADED', this.upgradeHats);
    this.runtime.off?.('PROJECT_CHANGED', this.upgradeHats);
    this.runtime.off?.('PROJECT_LOADED', this.schedulePaletteRefresh);
    this.runtime.off?.('PROJECT_CHANGED', this.schedulePaletteRefresh);
    if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
    if (this.followTimer !== null) clearTimeout(this.followTimer);
    this.givenVm?.off?.('targetsUpdate', this.settleNow);
    this.runtime.off?.('PROJECT_LOADED', this.refreshWarnings);
    this.runtime.off?.('PROJECT_CHANGED', this.refreshWarnings);
    this.givenVm?.off?.('workspaceUpdate', this.refreshWarnings);
    this.givenVm?.off?.('workspaceUpdate', this.settleFunctions);
    this.runtime.off?.('PROJECT_CHANGED', this.settleFunctions);
    this.warnings?.dispose();
    this.functionEditor?.dispose();
    this.inputEditors?.dispose();
    this.functions.release();
  }

  public getInfo(): Record<string, unknown> {
    this.followLanguage();
    this.refreshWarnings();
    const shapes = this.callShapes();
    const editedArguments = this.editedArguments();
    this.paletteShapes = this.paletteKey(shapes, editedArguments);
    return {
      id: extensionConfig.id,
      name: this.scratch.translate(definitions.extensionName),
      docsURI: extensionConfig.docsURI,
      blockIconURI: extensionConfig.blockIconURI,
      blocks: this.paletteBlocks(shapes, editedArguments),
      menus: Object.fromEntries(
        Object.entries(menuDefinitions).map(([id, menu]) => [
          id,
          {
            acceptReporters: menu.acceptReporters,
            items:
              typeof menu.items === 'string'
                ? menu.items
                : menu.items.map((item) =>
                    typeof item === 'string' ? item : {text: this.menuText(item.text), value: item.value}
                  )
          }
        ])
      )
    };
  }

  /** Sections with headings. A block left out is declared hidden: the VM learns the blocks of saved projects from here. */
  private paletteBlocks(shapes: readonly CallShape[], editedArguments: readonly Pick<ShownArgument, 'name' | 'boolean'>[]): Record<string, unknown>[] {
    const {LABEL, BUTTON} = this.scratch.BlockType;
    const japanese = isJapanese(this.scratch);
    const made = (opcode: string): Record<string, unknown>[] => {
      const block = blockDefinitions.find((one) => one.opcode === opcode)!;
      if (INTERPRETED_OPCODES.has(opcode)) return this.withoutCompiler(this.toScratchBlock(block));
      if (!block.dynamic) return [this.toScratchBlock(block)];
      return block === callBlockDefinition || block === startBlockDefinition ? this.toCallBlocks(block, shapes) : this.toDefinitionBlocks(block, editedArguments);
    };
    const heading = (text: string, textJa: string): Record<string, unknown>[] =>
      LABEL ? [{blockType: LABEL, text: japanese ? textJa : this.scratch.translate(text)}] : ['---' as unknown as Record<string, unknown>];
    const sections = [...PALETTE];
    // Without the extension for them, the blocks for arrays are still here.
    if (this.adopted.size === 0) sections.push({label: 'Arrays', labelJa: '配列', opcodes: ITEM_BLOCKS, more: true});
    const shown = sections.filter(({more}) => !more || this.showsMore || !BUTTON);
    const used = new Set(shown.flatMap(({opcodes}) => opcodes));
    const button = BUTTON ? [{blockType: BUTTON, func: 'toggleMoreBlocks', text: this.showsMore
      ? (japanese ? '詳しいブロックを隠す' : 'Hide more blocks') : (japanese ? '詳しいブロックを表示' : 'Show more blocks')}] : [];
    const list = (more: boolean) => shown.filter((section) => Boolean(section.more) === more)
      .flatMap(({label: text, labelJa, opcodes}) => [...heading(text, labelJa), ...opcodes.flatMap(made)]);
    return [
      ...list(false), ...button, ...list(true),
      ...blockDefinitions.filter(({opcode}) => !used.has(opcode)).flatMap(({opcode}) => made(opcode))
        .filter((block) => 'opcode' in block).map((block) => ({...block, hideFromPalette: true}))
    ];
  }

  // ---- definition ---------------------------------------------------------------------------

  public defineFunction(args: Args, util?: Util): boolean {
    return this.functions.matchHat(this.scratch.Cast.toString(args.NAME), util?.thread);
  }

  /** The hat that shows its arguments. What it defines is in its mutation; see `definition-block.ts`. */
  public defineFunctionWithArguments(args: Args, util?: Util): boolean {
    const name = readRunningDefinition(args, util);
    return name !== null && this.functions.matchHat(name, util?.thread);
  }

  /** One argument by its exact name. Empty outside a running function, such as in a hat that is being tried. */
  public namedArgument(args: Args, util?: Util): string | number | boolean {
    const name = readArgumentName(args, util);
    let values: unknown;
    try {
      values = this.functions.argumentsFor(util?.thread);
    } catch {
      return '';
    }
    const has = (holder: unknown): holder is Record<string, unknown> =>
      name !== null && typeof holder === 'object' && holder !== null && Object.hasOwn(holder, name);
    const holder = [values, this.functions.capturedFor(util?.thread)?.args].find(has);
    return holder ? toScratchValue(holder[name!]) : '';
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

  public schemaPropertyFunction(): void {}

  public schemaConstraint(): void {}

  public schemaAllowedValues(): void {}

  public schemaAdditionalProperties(): void {}

  public schemaJson(args: Args): string {
    return this.guard('', () => this.withSchemas((resolve) =>
      JSON.stringify(resolve(this.scratch.Cast.toString(args.NAME), 'schema name'))
    ));
  }

  /** Reads the `define schema` stacks of the project as they are now. */
  private withSchemas<T>(read: (resolve: (reference: string, label: string) => Record<string, unknown>) => T): T {
    const scan = this.functions.schemas();
    try {
      return read((reference, label) => resolveSchemaReference(scan.schemas, reference, label));
    } catch (error) {
      // A schema that failed to load is simply absent, so name the definition errors as well.
      if (scan.errors.length === 0) throw error;
      throw new Error(`${messageOf(error)} (invalid schema definitions: ${scan.errors.join('; ')})`);
    }
  }

  public isSchemaDefined(args: Args): boolean {
    try {
      resolveSchemaReference(this.functions.schemas().schemas, this.scratch.Cast.toString(args.NAME), 'schema name');
      return true;
    } catch {
      return false;
    }
  }

  public functionArgument(args: Args, util?: Util): string | number | boolean {
    return this.guard('', () =>
      toScratchValue(readVisibleArgument(
        this.functions.argumentsFor(util?.thread), this.functions.capturedFor(util?.thread), this.scratch.Cast.toString(args.PATH)
      ))
    );
  }

  public functionArgumentsJson(_args: Args, util?: Util): string {
    return this.guard('', () => JSON.stringify(this.functions.argumentsFor(util?.thread) ?? null));
  }

  public returnValue(args: Args, util?: Util): void {
    this.guard(undefined, () => {
      this.functions.returnFrom(util?.thread, parseJsonOrText(this.scratch.Cast.toString(args.VALUE)));
      util?.stopThisScript?.();
    });
  }

  // ---- loops --------------------------------------------------------------------------------

  public breakLoop(_args: Args, util?: Util): void {
    this.leaveLoop('break', util);
  }

  public continueLoop(_args: Args, util?: Util): void {
    this.leaveLoop('continue', util);
  }

  private leaveLoop(how: 'break' | 'continue', util?: Util): void {
    this.guard(undefined, () => {
      const thread = util?.thread;
      const left = leaveLoop(thread, how, this.itemOpcodes('forEachItem'));
      if (thread && left) this.endItemLoops(thread, [left]);
    });
  }

  /** These blocks do not run again to do this themselves. */
  private endItemLoops(thread: RuntimeThread, states: readonly Record<string, unknown>[]): void {
    const outermost = states.find((state) => ITEM_LOOP in state)?.[ITEM_LOOP] as ItemLoop | undefined;
    const running = this.itemLoops.get(thread);
    if (outermost && running) running.length = outermost.depth;
  }

  // ---- errors -------------------------------------------------------------------------------

  public tryCatch(_args: Args, util: Util): void {
    if (util.stackFrame) util.startBranch?.(enterTry(util.stackFrame), false);
  }

  /** What the code of a compiled `try` calls. */
  private compiledTry(): Pick<CompiledCallsOptions['control'], 'enter' | 'caught' | 'leave' | 'partOf'> {
    interface Entered {
      thread: RuntimeThread;
      outer: number;
      itemLoops: number;
    }
    return {
      enter: (thread): Entered => ({thread, outer: enterCompiledTry(thread), itemLoops: this.itemLoops.get(thread)?.length ?? 0}),
      leave: (entered) => {
        const {thread, outer} = entered as Entered;
        leaveCompiledTry(thread, outer);
      },
      caught: (entered, error) => {
        const {thread, itemLoops} = entered as Entered;
        // The VM ends a script this way.
        if (error === RETIRE) throw error;
        const running = this.itemLoops.get(thread);
        if (running) running.length = Math.min(running.length, itemLoops);
        this.error.last = '';
        return {error};
      },
      partOf: (caught, part) => this.guard('', () => toScratchValue(readPart((caught as {error: unknown}).error, part)))
    };
  }

  public throwError(args: Args, util?: Util): void {
    const thread = util?.thread;
    const error = new ThrownError(parseJsonOrText(this.scratch.Cast.toString(args.VALUE)));
    if (!thread) return;
    if (thread.isCompiled && isTrying(thread)) throw error;
    const at = findTry(thread);
    if (at >= 0) this.catchAt(thread, at, error);
    else if (!this.passOn(thread, error) && !this.functions.failFrom(thread, error)) this.error.last = error.message;
  }

  public caughtError(args: Args, util?: Util): string | number | boolean {
    return this.guard('', () => toScratchValue(caughtPart(util?.thread, this.scratch.Cast.toString(args.PART))));
  }

  private catchAt(thread: RuntimeThread, at: number, error: unknown): void {
    this.endItemLoops(thread, catchError(thread, at, error));
    this.error.last = '';
  }

  /** Whether this script, or one that waits for it, is in a `try`. */
  private isCaught(thread: RuntimeThread): boolean {
    for (let one: RuntimeThread | undefined = thread; one; one = this.functions.callerOf(one)) if (isTrying(one)) return true;
    return false;
  }

  /** When a script that waits for this one has a `try`, ends this one with the error. */
  private passOn(thread: RuntimeThread, error: Error): boolean {
    const next = this.functions.callerOf(thread);
    if (!next) return false;
    if (this.passedOn.get(error) !== thread && !this.isCaught(next)) return false;
    this.passedOn.set(error, next);
    return this.functions.failFrom(thread, error);
  }

  /**
   * What a block reports whose call failed. A script without a `try` around the block goes on with empty text.
   * `waited` tells that the script waits for the block already.
   */
  private failed(thread: RuntimeThread | undefined, reason: unknown, waited: boolean): '' | Promise<never> {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    if (thread && !thread.isKilled) {
      if (thread.isCompiled && isTrying(thread)) {
        if (!waited) throw error;
        if (thread.status === PROMISE_WAIT) {
          resumeWithError(thread, error);
          thread.status = RUNNING;
        }
        return never();
      }
      if (findTry(thread) >= 0) {
        const goOn = () => {
          // The project or the script may have been stopped meanwhile.
          const at = findTry(thread);
          if (thread.isKilled || thread.status !== PROMISE_WAIT || at < 0) return;
          this.catchAt(thread, at, error);
          if (!waited) this.functions.wake(thread);
          thread.status = RUNNING;
        };
        // The VM is still in the middle of the block, and leaves it only for a promise.
        if (waited) goOn();
        else queueMicrotask(goOn);
        return never();
      }
      if (this.passOn(thread, error)) return waited ? never() : '';
    }
    // Other scripts share the last error, and this one is over.
    if (!thread?.isKilled) this.error.last = messageOf(error);
    return '';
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
    return this.settleCall(util, () => this.functions.callNow(...this.callWithInputs(args, util)));
  }

  /** As `startFunction`, with an input for each argument. */
  public startFunctionWithInputs(args: Args, util?: Util): string {
    return this.guard('', () => JSON.stringify(this.functions.start(...this.callWithInputs(args, util))));
  }

  private callWithInputs(args: Args, util: Util | undefined): [name: string, args: unknown, options: {caller?: RuntimeThread}] {
    const shape = readCallShape(args, util);
    if (!shape) throw new Error('This call block does not say which function it calls.');
    return [
      functionKey(shape),
      collectArguments(shape, args, this.scratch.Cast, (name) => this.functions.reference(name, util?.thread?.target)),
      util?.thread ? {caller: util.thread} : {}
    ];
  }

  /** Applies a function to every item of an array. See `array-functions.ts`. */
  public mapList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.applyFunction('map', args, util);
  }

  public filterList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.applyFunction('filter', args, util);
  }

  public reduceList(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.applyFunction('reduce', args, util);
  }

  /** Runs the blocks inside it once for each item. The VM runs this again after them, with the same stack frame. */
  public forEachItem(args: Args, util: Util): void {
    const {stackFrame, thread} = util;
    if (!stackFrame || !thread) return;
    let loop = stackFrame[ITEM_LOOP] as ItemLoop | undefined;
    let running = this.itemLoops.get(thread);
    if (loop) {
      loop.index += 1;
    } else {
      const items = this.fromList<unknown[]>(args, [], (list) => list);
      if (!running) this.itemLoops.set(thread, (running = []));
      loop = {items, index: 0, depth: running.length};
      stackFrame[ITEM_LOOP] = loop;
    }
    if (!running) return;
    // Also drops an inner loop that a custom block left with `stop this script`.
    running.length = loop.depth;
    if (loop.index < loop.items.length) {
      running.push(loop);
      util.startBranch?.(1, true);
    } else {
      delete stackFrame[ITEM_LOOP];
    }
  }

  public currentItem(_args: Args, util?: Util): string | number | boolean {
    return toScratchValue(this.itemAround(util?.thread)?.[0]);
  }

  public currentItemNumber(_args: Args, util?: Util): number | '' {
    return this.itemAround(util?.thread)?.[1] ?? '';
  }

  /** The item of the innermost loop of the script, or the one its function captured, and its number. */
  private itemAround(thread: RuntimeThread | undefined): readonly [unknown, number] | undefined {
    const loop = thread && this.itemLoops.get(thread)?.at(-1);
    return loop ? [loop.items[loop.index], loop.index] : this.functions.capturedFor(thread)?.item;
  }

  // ---- methods of a JavaScript array ---------------------------------------------------------

  public arrayWithFunction(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.applyFunction(this.scratch.Cast.toString(args.METHOD) as ArrayOperation, args, util);
  }

  public arrayTest(args: Args, util?: Util): boolean | Promise<boolean> {
    const result = this.applyFunction(this.scratch.Cast.toString(args.METHOD) as ArrayOperation, args, util);
    return result instanceof Promise ? result.then((value) => value === true) : result === true;
  }

  public arrayReduce(args: Args, util?: Util): string | number | boolean | Promise<string | number | boolean> {
    return this.applyFunction(this.scratch.Cast.toString(args.METHOD) as ArrayOperation, args, util);
  }

  public arrayForEach(args: Args, util?: Util): void | Promise<void> {
    const result = this.applyFunction('forEach', args, util);
    if (result instanceof Promise) return result.then(() => undefined);
  }

  public arrayPlain(args: Args): string | number | boolean {
    return this.fromList(args, '', (items, text) => toScratchValue(plainMethod(items, text('METHOD'))));
  }

  public arrayWithValue(args: Args): string | number | boolean {
    return this.fromList(args, '', (items, text) => toScratchValue(valueMethod(items, text('METHOD'), text('VALUE'))));
  }

  public arrayIncludes(args: Args): boolean {
    return this.fromList(args, false, (items, text) => includes(items, text('VALUE')));
  }

  public arraySlice(args: Args): string {
    return this.fromList(args, '', (items, text) => JSON.stringify(slice(items, text('START'), text('END'))));
  }

  public arraySplice(args: Args): string {
    return this.fromList(args, '', (items, text) =>
      JSON.stringify(toSpliced(items, text('START'), text('COUNT'), text('ITEMS'))));
  }

  public arrayReplace(args: Args): string {
    return this.fromList(args, '', (items, text) => JSON.stringify(withItem(items, text('INDEX'), text('VALUE'))));
  }

  public arraySearchFrom(args: Args): number | '' {
    return this.fromList<number | ''>(args, '', (items, text) => searchFrom(items, text('METHOD'), text('VALUE'), text('START')));
  }

  public arrayFill(args: Args): string {
    return this.fromList(args, '', (items, text) => JSON.stringify(fill(items, text('VALUE'), text('START'), text('END'))));
  }

  public arrayCopyWithin(args: Args): string {
    return this.fromList(args, '', (items, text) =>
      JSON.stringify(copyWithin(items, text('TARGET'), text('START'), text('END'))));
  }

  public arrayFromValue(args: Args): string {
    return this.guard('', () => JSON.stringify(arrayFrom(this.scratch.Cast.toString(args.VALUE))));
  }

  public arrayIsArray(args: Args): boolean {
    return isArray(this.scratch.Cast.toString(args.VALUE));
  }

  // ---- equality ------------------------------------------------------------------------------

  // These two cannot fail, so they leave the error of a block inside them to be read.
  public shallowEquals(args: Args): boolean {
    return shallowEqual(this.scratch.Cast.toString(args.A), this.scratch.Cast.toString(args.B));
  }

  public deepEquals(args: Args): boolean {
    return deepEqual(this.scratch.Cast.toString(args.A), this.scratch.Cast.toString(args.B));
  }

  /** Compares with a function. Reports false, and the reason in `last function error`, when it fails. */
  public equalsWithFunction(args: Args, util?: Util): boolean | Promise<boolean> {
    const result = this.withFunction(args, util, (shared) => compareWith({
      ...shared,
      left: readItem(this.scratch.Cast.toString(args.A)),
      right: readItem(this.scratch.Cast.toString(args.B))
    }));
    return result instanceof Promise ? result.then((value) => value === true) : result === true;
  }

  /** A Scratch list as a JSON array, which the blocks here take. */
  public listAsArray(args: Args, util?: Util): string {
    return this.guard('', () => {
      const name = this.scratch.Cast.toString(args.NAME);
      const target = util?.thread?.target as VariableHolder | undefined;
      const list = target?.lookupVariableByNameAndType?.(name, 'list');
      if (!list || !Array.isArray(list.value)) throw new Error(`There is no list called ${JSON.stringify(name)}.`);
      return JSON.stringify(list.value.map((item) => readItem(this.scratch.Cast.toString(item))));
    });
  }

  /** The lists a script of the edited sprite can use. */
  public listMenu(targetId?: string | null): Array<{text: string; value: string}> {
    const target = (targetId ? this.runtime.getTargetById?.(targetId) : undefined) ?? this.runtime.getEditingTarget?.();
    const names = new Set<string>();
    for (const owner of [target, this.runtime.targets.find(({isStage}) => isStage)]) {
      for (const {type, name} of Object.values((owner as VariableHolder | undefined)?.variables ?? {})) if (type === 'list') names.add(name);
    }
    if (names.size === 0) return [{text: this.menuText('(no lists)'), value: ''}];
    return [...names].sort((left, right) => left.localeCompare(right)).map((name) => ({text: name, value: name}));
  }

  /** A function as a value: JSON text that a variable can hold and every block here can call. */
  public functionReference(args: Args, util?: Util): string {
    return this.guard('', () =>
      JSON.stringify(this.functions.reference(this.scratch.Cast.toString(args.FUNCTION), util?.thread?.target)));
  }

  /** The function whose script is inside this block, as a value. The script does not run here. */
  public anonymousFunction(args: Args, util?: Util): string {
    return this.guard('', () => {
      const target = util?.thread?.target;
      const block = runningAnonymousBlock(args, util, this.inProject(ANONYMOUS_FUNCTION_OPCODE));
      // A block in the palette is not part of the sprite.
      if (!target || !block) throw new Error('Drag the anonymous function out of the palette to use it.');
      const {thread} = util!;
      const around = {args: this.argumentsAround(thread), captured: this.functions.capturedFor(thread), item: this.itemAround(thread), awaited: this.awaited.around(thread)};
      const own = capture(freeReads(block, target.blocks._blocks, this.closureOpcodes()), around);
      const scope = captureScopes(this.runtime, block.id, thread!);
      const captured = scope ? {...own, scope} : own;
      return JSON.stringify(this.functions.anonymousReference(block.id, target, captured));
    });
  }

  /** Undefined for a script that is not a function. */
  private argumentsAround(thread: RuntimeThread | undefined): unknown {
    try {
      return this.functions.argumentsFor(thread);
    } catch {
      return undefined;
    }
  }

  private closureOpcodes(): ClosureOpcodes {
    const own = (name: string) => this.inProject(`${extensionConfig.id}_${name}`);
    return {
      anonymousFunction: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
      argumentPath: own('functionArgument'),
      argumentNamed: this.inProject(NAMED_ARGUMENT_OPCODE),
      forEachItem: this.itemOpcodes('forEachItem'),
      currentItem: new Set([...this.itemOpcodes('currentItem'), ...this.itemOpcodes('currentItemNumber')]),
      awaitBranches: this.inProject(AWAIT_BRANCHES_OPCODE),
      awaited: new Set([own('awaitedResult'), own('awaitedError')])
    };
  }

  /** Lists the functions the edited sprite can call, for `call [FUNCTION] with [ARGS]`. */
  public functionMenu(targetId?: string | null): Array<{text: string; value: string}> {
    const target = targetId ? this.runtime.getTargetById?.(targetId) : undefined;
    let items: Array<{text: string; value: string}> = [];
    try {
      items = this.functions.visible(target).map((definition) => {
        const value = functionKey(definition);
        return {text: functionLabel(this.editorHost, value, target), value};
      });
    } catch {
      // A broken definition must not break the block palette.
    }
    // Listed so that a block tells which one it is about, and keeps it.
    const listed = new Set(items.map(({value}) => value));
    for (const {opcode, field} of this.editorHost.menus) {
      for (const block of Object.values(target?.blocks._blocks ?? {})) {
        const value = block.opcode === opcode ? String(block.fields?.[field]?.value ?? '') : '';
        if (!readFunctionKey(value) || listed.has(value)) continue;
        listed.add(value);
        items.push({text: functionLabel(this.editorHost, value, target), value});
      }
    }
    return items.length > 0 ? items : [{text: this.menuText('(no functions)'), value: ''}];
  }

  public startFunction(args: Args, util?: Util): string {
    return this.guard('', () => {
      const ref = this.functions.start(
        this.scratch.Cast.toString(args.NAME),
        parseArguments(this.scratch.Cast.toString(args.ARGS)),
        util?.thread ? {caller: util.thread} : {}
      );
      return JSON.stringify(ref);
    });
  }

  public async awaitResult(args: Args, util?: Util): Promise<string | number | boolean> {
    const thread = util?.thread;
    try {
      const result = await this.functions.await(parseJsonOrText(this.scratch.Cast.toString(args.PROMISE)));
      this.error.last = '';
      return toScratchValue(result);
    } catch (error) {
      return this.failed(thread, error, true);
    }
  }

  /** Waits for a call, then runs the first script in the block, or the second when it failed. See `await-branches.ts`. */
  public awaitBranches(args: Args, util: Util): PromiseLike<number | undefined> | undefined {
    const {thread} = util;
    const blockId = thread?.peekStack?.();
    if (!thread || !blockId) return undefined;
    const text = this.scratch.Cast.toString(args.PROMISE);
    // A block in the input that failed reports empty text, and says why there.
    const unstarted = text.trim() === '' ? this.error.last : '';
    const settle = (awaited: Awaited): number => {
      this.awaited.keep(thread, blockId, awaited);
      const failed = 'error' in awaited;
      // Other scripts share the last error, and this one is over.
      if (!thread.isKilled) this.error.last = failed ? awaited.error : '';
      return failed ? ON_FAILURE : ON_RESULT;
    };
    const call = unstarted ? Promise.reject(new Error(unstarted)) : this.functions.await(parseJsonOrText(text));
    return waitForBranch(util, call.then((value) => settle({value}), (error: unknown) => settle({error: messageOf(error)})));
  }

  public awaitedResult(_args: Args, util?: Util): string | number | boolean {
    const awaited = this.awaitedAround(util?.thread);
    return awaited && 'value' in awaited ? toScratchValue(awaited.value) : '';
  }

  public awaitedError(_args: Args, util?: Util): string {
    const awaited = this.awaitedAround(util?.thread);
    return awaited && 'error' in awaited ? awaited.error : '';
  }

  private awaitedAround(thread: RuntimeThread | undefined): Awaited | undefined {
    return this.awaited.around(thread) ?? this.functions.capturedFor(thread)?.awaited;
  }

  public async awaitAll(args: Args, util?: Util): Promise<string> {
    const thread = util?.thread;
    try {
      const results = await this.functions.awaitAll(parseJsonOrText(this.scratch.Cast.toString(args.PROMISES)));
      this.error.last = '';
      return JSON.stringify(results);
    } catch (error) {
      return this.failed(thread, error, true);
    }
  }

  public isSettled(args: Args): boolean {
    return this.functions.isSettled(parseJsonOrText(this.scratch.Cast.toString(args.PROMISE)));
  }

  public isDefined(args: Args, util?: Util): boolean {
    return this.functions.isDefined(this.scratch.Cast.toString(args.NAME), util?.thread?.target);
  }

  public lastError(): string {
    return this.error.last;
  }

  // ---- internals ----------------------------------------------------------------------------

  private offerCalls(): () => void {
    const opcodes = {
      path: this.inProject(`${extensionConfig.id}_functionArgument`),
      named: this.inProject(NAMED_ARGUMENT_OPCODE)
    };
    const targetOf = (id: string) => this.runtime.getTargetById?.(id);
    return offerFunctionCalls(this.runtime, {
      returnOpcode: this.inProject(`${extensionConfig.id}_returnValue`),
      argumentName: (block, blocks) => readArgumentBlock(block, blocks, opcodes),
      resolve: (callee, targetId) => {
        const target = targetOf(targetId);
        const definition = target && this.functions.resolve(callee, target)?.definition;
        if (!definition?.target.id) return undefined;
        const {name, blockId, parameters, returns} = definition;
        return {name, blockId, targetId: definition.target.id, parameters, ...(returns ? {returns} : {})};
      },
      callResult: (callee, args, targetId, options = {}) => {
        const target = targetOf(targetId);
        // A call that was stopped is that, whatever else is wrong with it by now.
        if (!target && !options.signal?.aborted) {
          return resultOf(() => Promise.reject(new CallFailure('NO_TARGET', 'The sprite that asked for this call is gone.')));
        }
        return resultOf(() => this.functions.call(callee as string | FunctionRef, args, {...options, ...(target ? {target} : {})}));
      },
      adopt: (promise) => this.functions.adopt(promise)
    });
  }

  public makeFunction(): void {
    this.functionEditor?.make();
  }

  private readonly makeEditorHost = (): FunctionEditorHost => ({
    opcodes: {
      hat: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE), calls: [this.inProject(CALL_WITH_INPUTS_OPCODE), this.inProject(START_WITH_INPUTS_OPCODE)],
      argument: this.inProject(NAMED_ARGUMENT_OPCODE)
    },
    menus: [
      ...blockDefinitions.flatMap(({opcode, arguments: given}) => Object.entries(given).flatMap(([field, {menu}]) =>
        menu !== undefined && menuDefinitions[menu]?.items === 'functionMenu' && !menuDefinitions[menu].acceptReporters
          ? [{opcode: this.inProject(`${extensionConfig.id}_${opcode}`), field}] : [])),
      ...Object.entries(menuDefinitions).flatMap(([menu, {items, acceptReporters}]) =>
        items === 'functionMenu' && acceptReporters ? [{opcode: this.inProject(`${extensionConfig.id}_menu_${menu}`), field: menu}] : [])
    ],
    icon: extensionConfig.blockIconURI,
    texts: () => functionTexts(isJapanese(this.scratch)),
    targets: () => this.runtime.targets,
    editedTarget: () => this.runtime.getEditingTarget?.() ?? undefined,
    functions: (target) => {
      try {
        return target ? this.functions.visible(target) : this.functions.scan().functions;
      } catch {
        return [];
      }
    },
    callInfo: (opcode, shape) => this.toCallBlock(this.withInputs(opcode), shape),
    callWords: (opcode) => this.callWords(this.withInputs(opcode)),
    definitionBlock: (values) => this.definitionBlock(values)
  });

  /** In an editor, makes functions in a dialog, and lets the blocks choose and follow them. */
  private extendEditor(): void {
    const {gui, vm} = this.scratch;
    gui?.getBlockly?.().then((blockly) => {
      if (this.disposed || typeof document === 'undefined') return;
      this.functionEditor = installFunctionEditor(blockly, this.editorHost, document);
      this.runtime.on('PROJECT_CHANGED', this.settleFunctions);
      vm?.on?.('workspaceUpdate', this.settleFunctions);
      // A copied sprite is told by this alone, before the editor shows its blocks.
      vm?.on?.('targetsUpdate', this.settleNow);
    }).catch((error: unknown) => console.error(error));
  }

  /** In an editor, marks the blocks that ask an anonymous function for what it cannot do. */
  private showWarnings(): void {
    const {gui, vm} = this.scratch;
    this.givenVm = vm;
    gui?.getBlockly?.().then((blockly) => {
      if (this.disposed) return;
      this.warnings = showBlockWarnings(blockly, () => this.warningTexts());
      this.runtime.on('PROJECT_LOADED', this.refreshWarnings);
      this.runtime.on('PROJECT_CHANGED', this.refreshWarnings);
      // The editor shows another sprite.
      vm?.on?.('workspaceUpdate', this.refreshWarnings);
    }).catch(() => undefined);
  }

  /** By the block, for the sprite that is edited. */
  private warningTexts(): Map<string, string> {
    const target = this.runtime.getEditingTarget?.();
    if (!target) return new Map();
    const japanese = isJapanese(this.scratch);
    return new Map(this.issuesOf(target).map((issue) => [issue.blockId, closureIssueText(issue, japanese)]));
  }

  private issuesOf(target: RuntimeTarget): ClosureIssue[] {
    const named = new Map(this.functions.scan().functions
      .filter((definition) => sameSprite(definition.target, target))
      .map(({blockId, parameters}) => [blockId, Object.keys((parameters.properties ?? {}) as object)]));
    return closureIssues(target.blocks._blocks, this.inProject(ANONYMOUS_FUNCTION_OPCODE), ({id}) => named.get(id) ?? []);
  }

  /** The editor reads the blocks again when its language changes, which is when the forms have to follow. */
  private followLanguage(): void {
    if (this.disposed || isJapanese(this.scratch) === this.formsInJapanese) return;
    this.formsInJapanese = isJapanese(this.scratch);
    this.inputEditors?.refresh();
  }

  private registerInputEditors(): BlockEditorRegistration | undefined {
    return registerBlockEditors(this.scratch, this.runtime, {
      fixedInputs: () => createFixedInputEditorDefinitions((where, name, scope) => {
        const target = this.runtime.getTargetById?.(where.targetId);
        return target !== undefined &&
          hasNameConflict(this.runtime.targets, FUNCTION_HAT_OPCODES.map(this.inProject), {target, blockId: where.blockId, name, scope});
      }, {
        list: () => schemaNames(this.functions.schemas().schemas),
        resolve: (reference, label) => resolveSchemaReference(this.functions.schemas().schemas, reference, label)
      }, (values) => this.definitionBlock(values), isJapanese(this.scratch), this.inProject, this.argumentRenames, ({targetId, blockId}) =>
        readDefinitionValues(this.runtime.getTargetById?.(targetId)?.blocks._blocks[blockId]?.mutation)?.id !== undefined),
      schemaBundles: () => jsonInputEditorDefinitions((targetId) => this.functions.visible(this.runtime.getTargetById?.(targetId)))
    });
  }

  private callByName(
    nameArg: unknown,
    argsArg: unknown,
    util?: Util
  ): string | number | boolean | Promise<string | number | boolean> {
    return this.settleCall(util, () =>
      this.functions.callNow(
        this.scratch.Cast.toString(nameArg),
        parseArguments(this.scratch.Cast.toString(argsArg)),
        util?.thread ? {caller: util.thread} : {}
      )
    );
  }

  private applyFunction(
    operation: ArrayOperation,
    args: Args,
    util?: Util
  ): string | number | boolean | Promise<string | number | boolean> {
    return this.withFunction(args, util, (shared) => applyToList({
      ...shared,
      operation,
      list: this.scratch.Cast.toString(args.LIST),
      previousError: this.error.last,
      ...((operation === 'reduce' || operation === 'reduceRight') && 'INITIAL' in args ? {initial: parseJsonOrText(this.scratch.Cast.toString(args.INITIAL))} : {})
    }));
  }

  private itemOpcodes(name: string): Set<string> {
    return new Set([this.inProject(`${extensionConfig.id}_${name}`), ...[...this.adopted].map((opcodeOf) => opcodeOf(name))]);
  }

  private refreshPalette(): void {
    this.runtime.extensionManager?.refreshBlocks?.(extensionConfig.id)?.catch(() => undefined);
  }

  /** The button under the blocks. */
  public toggleMoreBlocks(): void {
    this.showsMore = !this.showsMore;
    this.refreshPalette();
  }

  /** Runs a block that calls the function in its input FUNCTION once or more. */
  private withFunction(
    args: Args,
    util: Util | undefined,
    start: (shared: Pick<ArrayFunctionRequest, 'definition' | 'call' | 'nextFrame' | 'isCallerRunning'>) => CallOutcome
  ): string | number | boolean | Promise<string | number | boolean> {
    return this.settleCall(util, () => {
      // The text of a function value can be long, and is the same for every item.
      const text = this.scratch.Cast.toString(args.FUNCTION).trim();
      const name = readFunctionRef(text) ?? text;
      const caller = util?.thread;
      const options = caller ? {caller} : {};
      const definition = this.functions.resolve(name, caller?.target)?.definition;
      // Not callable from here: the call itself fails, and says why.
      if (!definition) return this.functions.callNow(name, {}, options);
      return start({
        definition,
        call: (callArguments) => this.functions.callNow(name, callArguments, options),
        nextFrame: () => this.nextFrame(),
        ...(caller ? {isCallerRunning: () => this.runtime.threads.includes(caller)} : {})
      });
    });
  }

  private nextFrame(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        this.runtime.off?.('AFTER_EXECUTE', done);
        resolve();
      };
      this.runtime.on('AFTER_EXECUTE', done);
    });
  }

  private fromList<T>(args: Args, fallback: T, read: (items: unknown[], text: (name: string) => string) => T): T {
    const text = (name: string) => this.scratch.Cast.toString(args[name] ?? '');
    return this.guard(fallback, () => read(parseList(text('LIST'), this.error.last), text));
  }

  private settleCall(util: Util | undefined, call: () => CallOutcome): string | number | boolean | Promise<string | number | boolean> {
    // The VM reuses `util` for the blocks of other threads.
    const thread = util?.thread;
    const succeed = (result: unknown) => {
      this.error.last = '';
      return toScratchValue(result);
    };
    try {
      const outcome = call();
      if (outcome.state === 'fulfilled') return succeed(outcome.value);
      if (outcome.state === 'rejected') return this.failed(thread, outcome.error, false);
      return outcome.promise.then(succeed, (error: unknown) => this.failed(thread, error, true));
    } catch (error) {
      return this.failed(thread, error, false);
    }
  }

  private guard<T>(fallback: T, action: () => T): T {
    try {
      const result = action();
      this.error.last = '';
      return result;
    } catch (error) {
      this.error.last = messageOf(error);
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

  /** The definition of a block with one input per argument, by its opcode in the project. */
  private withInputs(opcode: string): BlockDefinition {
    return opcode === this.inProject(START_WITH_INPUTS_OPCODE) ? startBlockDefinition : callBlockDefinition;
  }

  /** What such a block says before and after the name of its function. */
  private callWords(block: BlockDefinition): [before: string, after: string] {
    const starts = block === startBlockDefinition;
    return isJapanese(this.scratch)
      ? ['関数', starts ? 'を開始する' : 'を呼び出す']
      : [this.scratch.translate(starts ? 'start' : 'call'), ''];
  }

  private toCallBlock(block: BlockDefinition, shape: CallShape): Record<string, unknown> {
    return {
      opcode: block.opcode,
      blockType: this.scratch.BlockType[block.blockType],
      isDynamic: true,
      disableMonitor: true,
      text: callBlockText(shape, ...this.callWords(block)),
      arguments: Object.fromEntries(
        shape.parameters.map(({input, type}) => [
          input,
          type === 'boolean'
            ? {type: this.scratch.ArgumentType.BOOLEAN}
            : type === 'string' || type === 'function'
              ? {type: this.scratch.ArgumentType.STRING, defaultValue: ''}
              : {type: this.scratch.ArgumentType.NUMBER, defaultValue: 0}
        ])
      ),
      namedFunction: shape
    };
  }

  /** The hat for these values, with its argument blocks. A schema that cannot be read shows no arguments. */
  private definitionBlock(values: DefinitionValues): DefinitionBlock {
    let parameters: ShownArgument[] = [];
    try {
      parameters = definitionArguments(
        parseSchema(values.schema, 'args schema', true, {
          resolveSchema: (reference, label) =>
            resolveSchemaReference(this.functions.schemas().schemas, reference, label)
        })
      );
    } catch {
      // The function is reported as broken where it is used; its hat must still be shown.
    }
    const japanese = isJapanese(this.scratch);
    return {
      info: {
        opcode: 'defineFunctionWithArguments',
        blockType: this.scratch.BlockType.HAT,
        isDynamic: true,
        isEdgeActivated: false,
        // An editor gives a dynamic block no icon, and the icon is what opens the form.
        text: `[ICON] ${
          japanese
            ? definitionBlockText(values.name, parameters, '関数', 'を定義する')
            : definitionBlockText(values.name, parameters, this.scratch.translate('define'))
        }`,
        arguments: {
          ICON: {type: this.scratch.ArgumentType.IMAGE, dataURI: extensionConfig.blockIconURI},
          ...Object.fromEntries(
            parameters.map(({input, boolean}) => [
              input,
              {type: boolean ? this.scratch.ArgumentType.BOOLEAN : this.scratch.ArgumentType.STRING}
            ])
          )
        },
        namedDefinition: values
      },
      arguments: parameters.map(({input, name, boolean}) => ({
        input,
        name,
        info: this.argumentInfo({name, boolean})
      }))
    };
  }

  /** The `mutation.blockInfo` of an argument block: the same in a hat, in the palette, and in a script. */
  private argumentInfo({name, boolean}: Pick<ShownArgument, 'name' | 'boolean'>): Record<string, unknown> {
    return {
      opcode: 'namedArgument',
      blockType: boolean ? this.scratch.BlockType.BOOLEAN : this.scratch.BlockType.REPORTER,
      isDynamic: true,
      disableMonitor: true,
      text: label(name),
      arguments: {},
      argumentName: name
    };
  }

  /** The arguments of the functions the edited sprite defines, each name and shape once: only its scripts can use them. */
  private editedArguments(): Pick<ShownArgument, 'name' | 'boolean'>[] {
    const target = this.runtime.getEditingTarget?.() ?? undefined;
    if (!target) return [];
    try {
      const shown = new Map<string, Pick<ShownArgument, 'name' | 'boolean'>>();
      for (const definition of this.functions.visible(target)) {
        if (!sameSprite(definition.target, target)) continue;
        for (const {name, boolean} of definitionArguments(definition.parameters)) {
          // A block without any text could not be picked out in the palette.
          if (name.trim() !== '') shown.set(JSON.stringify([name, boolean]), {name, boolean});
        }
      }
      const blocks = target.blocks._blocks;
      const opcode = this.inProject(ANONYMOUS_FUNCTION_OPCODE);
      for (const block of Object.values(blocks)) {
        if (block.opcode !== opcode) continue;
        for (const name of parametersOf(block, blocks)) shown.set(JSON.stringify([name, false]), {name, boolean: false});
      }
      return [...shown.values()];
    } catch {
      // A broken definition must not break the block palette.
      return [];
    }
  }

  private paletteKey(calls = this.callShapes(), named = this.editedArguments()): string {
    return JSON.stringify([calls, named]);
  }

  /**
   * Both opcodes are declared hidden, for the VM. The palette has one hat, with its argument blocks in it,
   * and one argument block for each argument of the edited sprite's functions.
   */
  private toDefinitionBlocks(
    block: BlockDefinition,
    editedArguments: readonly Pick<ShownArgument, 'name' | 'boolean'>[]
  ): Record<string, unknown>[] {
    const {info, arguments: parameters} = this.definitionBlock(NEW_DEFINITION);
    if (block.opcode === 'namedArgument') {
      return [
        {...parameters[0]!.info, hideFromPalette: true},
        ...editedArguments.map((argument) => this.argumentInfo(argument))
      ];
    }
    const {BUTTON} = this.scratch.BlockType;
    if (BUTTON) {
      return [{...info, hideFromPalette: true}, {blockType: BUTTON, text: functionTexts(isJapanese(this.scratch)).make, func: 'makeFunction'}];
    }
    return [
      {...info, hideFromPalette: true},
      {
        blockType: this.scratch.BlockType.XML,
        xml: definitionBlockXml(
          {type: DEFINE_WITH_ARGUMENTS_OPCODE, info},
          parameters.map((parameter) => ({input: parameter.input, type: NAMED_ARGUMENT_OPCODE, info: parameter.info}))
        )
      }
    ];
  }

  private toScratchBlock(block: BlockDefinition): Record<string, unknown> {
    const scratchBlock: Record<string, unknown> = {
      opcode: block.opcode,
      blockType: this.scratch.BlockType[block.blockType],
      text: (isJapanese(this.scratch) ? japaneseLabels[block.opcode] : undefined) ??
        this.scratch.translate(block.text),
      arguments: Object.fromEntries(
        Object.entries(block.arguments).map(([name, argument]) => [
          name,
          {
            type: this.scratch.ArgumentType[argument.type],
            ...(argument.defaultValue === undefined ? {} : {defaultValue: argument.defaultValue}),
            ...(argument.menu ? {menu: argument.menu} : {})
          }
        ])
      )
    };
    if (block.blockType === 'HAT') scratchBlock.isEdgeActivated = false;
    // One text for each script that the block holds.
    if (block.blockType === 'CONDITIONAL') scratchBlock.text = String(scratchBlock.text).split('\n');
    if (block.disableMonitor) scratchBlock.disableMonitor = true;
    if (block.branchCount !== undefined) scratchBlock.branchCount = block.branchCount;
    if (block.shape === 'square') scratchBlock.blockShape = SQUARE_BLOCK_SHAPE;
    return scratchBlock;
  }

  /**
   * Where the VM offers its compiler (TurboWarp Plus), `compiled-control.ts` compiles these blocks. Elsewhere the loops of
   * a compiled script are loops in JavaScript, which a block cannot leave. That compiler looks a block up by its opcode,
   * takes the first it finds, and leaves a script to the interpreter when a value block stands among its commands. The
   * editor takes the last, which is the real one.
   */
  private withoutCompiler(block: Record<string, unknown>): Record<string, unknown>[] {
    return [{opcode: block.opcode, arguments: {}, text: block.opcode, blockType: this.scratch.BlockType.REPORTER, hideFromPalette: true, disableMonitor: true}, block];
  }

  private menuText(text: string): string {
    return (isJapanese(this.scratch) ? japaneseMenuTexts[text] : undefined) ?? this.scratch.translate(text);
  }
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
