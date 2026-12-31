import type {FixedInputBinding, FixedInputEditorOptions, JsonObject} from '@kubohiroya/turbowarp-extension-data-editor';
import {extensionConfig} from './config.js';
import {FUNCTION_NAME_PATTERN, MAX_DESCRIPTION_LENGTH, parseSchema, type FunctionScope} from './function-registry.js';
import {ArgumentRenames, readDefinitionValues, renamedArguments, type DefinitionValues} from './definition-block.js';
import type {DefinitionBlock} from './definition-block-port.js';
import {FIXED_INPUT_CONTRACT_REVISION, fixedInputSchemaBundle} from './fixed-input-schema.js';
import {japaneseExportLabels, japaneseInputLabels, japaneseMenuTexts} from './japanese-labels.js';

const exportChoices: readonly string[] = ['none', 'tool'];
const scopeChoices: readonly string[] = ['global', 'sprite'];
const runChoices: readonly string[] = ['instant', 'frames'];

/** The `define schema` hats a SCHEMA or RETURNS input can name. */
export interface SchemaNames {
  /** `Name`, or `Name@1.0.0` for each version when a name has several. */
  list(): readonly string[];
  /** Resolves a name the way a running project does; throws when it cannot. */
  resolve(reference: string, label: string): Record<string, unknown>;
}

/** Reports whether another `define function` hat already uses `name` within `scope`. */
export type NameConflictCheck = (where: {targetId: string; blockId: string}, name: string, scope: FunctionScope) => boolean;

const literalString = (value: unknown): string => {
  if (typeof value !== 'string') throw new TypeError('Expected literal text.');
  return value;
};

const choiceBinding = (argument: 'SCOPE' | 'EXPORT' | 'RUN', choices: readonly string[],
  labels: Readonly<Record<string, string>>): FixedInputBinding => ({
  argument, schemaBundle: fixedInputSchemaBundle(argument),
  control: {kind: 'enum', label: argument, choices: choices.map((value) => ({value, label: labels[value] ?? value}))},
  read: literalString,
  encode(value) {
    if (typeof value !== 'string' || !choices.includes(value)) throw new TypeError(`Unsupported ${argument}.`);
    return value;
  },
  validateCandidate(value) {
    return typeof value === 'string' && choices.includes(value) ? []
      : [{path: `/inputs/${argument}`, message: `Unsupported ${argument}.`}];
  }
});

const literalAt = (snapshot: {arguments: Readonly<Record<string, {kind: string; value?: unknown}>>}, name: string): string => {
  const slot = snapshot.arguments[name];
  return slot?.kind === 'literal' ? String(slot.value) : '';
};

/** EXPORT `tool` needs a description and `all sprites`, as `readDefinition` requires. */
const exportBinding = (): FixedInputBinding => {
  const base = choiceBinding('EXPORT', exportChoices, {});
  return {...base, validateCandidate(value, context, snapshot) {
    const issues = base.validateCandidate!(value, context, snapshot);
    if (issues.length || value !== 'tool') return issues;
    if (snapshot.arguments.DESCRIPTION?.kind === 'literal' && literalAt(snapshot, 'DESCRIPTION').trim() === '') {
      return [{path: '/inputs/DESCRIPTION', message: 'A function exported as a tool needs a description.'}];
    }
    return literalAt(snapshot, 'SCOPE') === 'sprite'
      ? [{path: '/inputs/SCOPE', message: 'A function exported as a tool must be for all sprites.'}] : [];
  }};
};

const descriptionBinding = (): FixedInputBinding => ({
  argument: 'DESCRIPTION', schemaBundle: fixedInputSchemaBundle('DESCRIPTION'),
  control: {kind: 'text', label: 'DESCRIPTION'},
  read: literalString,
  encode(value) {
    if (typeof value !== 'string') throw new TypeError('Expected a description.');
    return value;
  },
  validateCandidate(value) {
    return typeof value === 'string' && value.trim().length <= MAX_DESCRIPTION_LENGTH ? []
      : [{path: '/inputs/DESCRIPTION', message: `Descriptions are at most ${MAX_DESCRIPTION_LENGTH} characters.`}];
  }
});

/**
 * SCHEMA and RETURNS hold JSON Schema text or a schema name. The dialog value is the parsed object
 * for JSON text and the text itself otherwise, so a string always means a name.
 */
const schemaBinding = (argument: 'SCHEMA' | 'RETURNS', schemas: SchemaNames): FixedInputBinding => {
  const label = argument === 'SCHEMA' ? 'args schema' : 'returns schema';
  return {
    argument, schemaBundle: fixedInputSchemaBundle(argument),
    control: {kind: 'json', label: argument, basic: 'json-schema'},
    read(value) {
      const text = literalString(value);
      try {
        const parsed = JSON.parse(text) as unknown;
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as never : text;
      } catch {
        return text;
      }
    },
    encode(value) {
      if (typeof value === 'string') return value.trim();
      if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(`Unsupported ${argument}.`);
      return JSON.stringify(value);
    },
    listNames: () => schemas.list(),
    validateCandidate(value) {
      if (argument === 'RETURNS' && value === '') return [];
      try {
        parseSchema(typeof value === 'string' ? value.trim() : JSON.stringify(value), label, argument === 'SCHEMA',
          {resolveSchema: schemas.resolve});
        return [];
      } catch (error) {
        return [{path: `/inputs/${argument}`, message: error instanceof Error ? error.message : String(error)}];
      }
    }
  };
};

/** NAME is checked against the other hats in the scope the dialog currently selects. */
const nameBinding = (
  scope: FunctionScope, conflicts: NameConflictCheck, anyName: (where: {targetId: string; blockId: string}) => boolean
): FixedInputBinding => ({
  argument: 'NAME', schemaBundle: fixedInputSchemaBundle('NAME'),
  control: {kind: 'text', label: 'NAME'},
  read: literalString,
  encode(value) {
    if (typeof value !== 'string') throw new TypeError('Expected a function name.');
    return value.trim();
  },
  validateCandidate(value, _context, snapshot) {
    if (typeof value !== 'string' || !value.trim() || (!anyName(snapshot) && !FUNCTION_NAME_PATTERN.test(value))) {
      return [{path: '/inputs/NAME', message: 'Function names are 1-64 letters, digits, "_" or "-".'}];
    }
    return conflicts({targetId: snapshot.targetId, blockId: snapshot.blockId}, value, scope)
      ? [{path: '/inputs/NAME', message: 'A function with this name already exists in this scope.'}]
      : [];
  }
});

/** Names the hat by its function; its own labels are long and leave the name out. */
const functionTitle = (name: string, japanese: boolean): string => {
  if (!name) return japanese ? '関数の定義' : 'function definition';
  return japanese ? `関数 ${name}` : `function ${name}`;
};

/** Changes only what the form shows; the saved values stay the same. */
const inJapanese = (binding: FixedInputBinding): FixedInputBinding => {
  const {argument, control} = binding;
  if (!control) return binding;
  const choiceLabel = (value: string, label: string) =>
    (argument === 'EXPORT' ? japaneseExportLabels[value] : japaneseMenuTexts[label]) ?? label;
  return {...binding, control: {...control, label: japaneseInputLabels[argument] ?? argument,
    ...(control.choices ? {choices: control.choices.map(({value, label}) =>
      ({value, label: choiceLabel(String(value), label ?? String(value))}))} : {})}};
};

/**
 * The dialog of a hat that defines a function: every input in one save. NAME is validated against the
 * scope chosen in the dialog, so a name already used in that scope disables Save. SCHEMA and RETURNS are
 * edited by name, in a form, or as JSON text. The hat that shows its arguments keeps the same values in
 * its mutation, and `definitionBlock` makes that block from them.
 */
export function createFixedInputEditorDefinitions(
  conflicts: NameConflictCheck, schemas: SchemaNames, definitionBlock: (values: DefinitionValues) => DefinitionBlock,
  japanese = false, inProject: (opcode: string) => string = (opcode) => opcode, argumentRenames = new ArgumentRenames(),
  /** Whether the hat may have any name, as calls find it by its id. */
  anyName: (where: {targetId: string; blockId: string}) => boolean = () => false
): readonly FixedInputEditorOptions[] {
  const localize = japanese ? inJapanese : (binding: FixedInputBinding): FixedInputBinding => binding;
  const dialog = (hat: 'defineFunction' | 'defineFunctionWithArguments'): FixedInputEditorOptions => ({
    apiVersion: 1, extensionId: extensionConfig.id, editorId: `${hat}-fixed-inputs`,
    opcodes: [`${extensionConfig.id}_${hat}`],
    contractId: `turbowarp-named-functions:${hat}`, contractRevision: FIXED_INPUT_CONTRACT_REVISION,
    bindings: [
      nameBinding('global', conflicts, anyName),
      choiceBinding('SCOPE', scopeChoices, {global: 'all sprites', sprite: 'this sprite only'}),
      descriptionBinding(),
      schemaBinding('SCHEMA', schemas),
      schemaBinding('RETURNS', schemas),
      exportBinding(),
      choiceBinding('RUN', runChoices, {instant: 'all at once', frames: 'frame by frame'})
    ].map(localize),
    dependencies: [{selector: 'SCOPE', dependents: ['NAME']}],
    branchPolicies: [{
      selector: 'SCOPE',
      cases: [
        {values: ['global'], activeDependents: ['NAME'], bindings: [localize(nameBinding('global', conflicts, anyName))]},
        {values: ['sprite'], activeDependents: ['NAME'], bindings: [localize(nameBinding('sprite', conflicts, anyName))]}
      ]
    }],
    validationContext: () => ({consumerId: extensionConfig.id, nowMs: Date.now(), settings: null})
  });
  return [{
    ...dialog('defineFunction'),
    blockName: (snapshot) => functionTitle(literalAt(snapshot, 'NAME').trim(), japanese)
  }, {
    ...dialog('defineFunctionWithArguments'),
    store: {
      read: (blockInfo) => {
        const values = readDefinitionValues({blockInfo});
        return values && {NAME: values.name, SCOPE: values.scope, DESCRIPTION: values.description,
          SCHEMA: values.schema, RETURNS: values.returns, EXPORT: values.exportAs, RUN: values.runMode ?? 'instant'};
      },
      write: (blockInfo, values, renames?: Readonly<Record<string, readonly (readonly [string, string])[]>>) => {
        const own = readDefinitionValues({blockInfo});
        const {info, arguments: parameters} = definitionBlock({
          ...(own?.id === undefined ? {} : {id: own.id}), name: String(values.NAME), scope: values.SCOPE === 'sprite' ? 'sprite' : 'global',
          description: String(values.DESCRIPTION), schema: String(values.SCHEMA), returns: String(values.RETURNS),
          exportAs: values.EXPORT === 'tool' ? 'tool' : 'none', runMode: values.RUN === 'frames' ? 'frames' : 'instant'
        });
        const opcode = inProject(`${extensionConfig.id}_namedArgument`);
        const old = readDefinitionValues({blockInfo});
        const before = old ? definitionBlock(old).arguments.map(({name}) => name) : [];
        const after = parameters.map(({name}) => name);
        // The form's table knows which argument took which name; its other modes do not.
        const renamedNow = renames?.SCHEMA ?? renamedArguments(before, after);
        argumentRenames.note(String(values.NAME), before, after, renamedNow);
        const renamed = new Map<unknown, string>(renamedNow);
        return {
          blockInfo: info as JsonObject,
          shadows: parameters.map((parameter) => ({input: parameter.input, opcode, blockInfo: parameter.info as JsonObject})),
          // The blocks in the script take on the new name, and the other shape of an argument that became a
          // Boolean or stopped being one.
          follow: (type, own) => type === opcode
            ? (parameters.find(({name}) => name === (renamed.get(own.argumentName) ?? own.argumentName))?.info as JsonObject | undefined) ?? null : null
        };
      }
    }
  }];
}

interface RuntimeLifetime {
  on?: (event: string, listener: () => void) => void;
  off?: (event: string, listener: () => void) => void;
}

/** Register metadata only; the GUI startup capability owns editor activation. */
export function registerFixedInputEditors(
  scratch: unknown, definitions: readonly FixedInputEditorOptions[], runtimeOverride?: RuntimeLifetime
): () => void {
  const host = scratch as {gui?: {blockEditors?: {apiVersion?: number;
    registerFixedInputEditor?: (options: FixedInputEditorOptions) => () => void}};
    vm?: {runtime?: RuntimeLifetime}};
  const api = host.gui?.blockEditors;
  if (!definitions.length || api?.apiVersion !== 1 || typeof api.registerFixedInputEditor !== 'function') return () => {};
  const runtime = runtimeOverride ?? host.vm?.runtime;
  const removers: (() => void)[] = [];
  let active = true;
  const dispose = () => {
    if (!active) return;
    active = false;
    runtime?.off?.('RUNTIME_DISPOSED', dispose);
    for (const remove of removers.splice(0).reverse()) remove();
  };
  try {
    for (const definition of definitions) {
      const remove = api.registerFixedInputEditor.call(api, definition);
      if (typeof remove !== 'function') throw new TypeError('Invalid fixed input registration disposer.');
      removers.push(remove);
    }
    runtime?.on?.('RUNTIME_DISPOSED', dispose);
  } catch (error) {dispose(); throw error;}
  return dispose;
}
