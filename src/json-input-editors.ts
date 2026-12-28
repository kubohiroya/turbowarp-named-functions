import type {SchemaBundleEditorOptions} from '@kubohiroya/turbowarp-extension-data-editor/rjsf';
import type {SchemaBundle, SchemaJsonObject} from '@kubohiroya/turbowarp-extension-data-editor/schema';
import type {BlockSnapshot, JsonValue, ValidationIssue} from '@kubohiroya/turbowarp-extension-data-editor';
import {extensionConfig} from './config.js';
import type {FunctionDefinition} from './function-registry.js';
import {validateAgainstSchema} from './schema-validator.js';

/**
 * JSON editors for the inputs that hold JSON text, opened from the block's editor icon.
 *
 * `define function` is not here: the editor registry allows one editor per opcode, and that block
 * already has the fixed-input editor for EXPORT.
 */

const PROMISE_REF_SCHEMA: SchemaJsonObject = {
  type: 'object',
  properties: {$promise: {type: 'string', pattern: '^p_[0-9]+$'}},
  required: ['$promise'],
  additionalProperties: false
};

const SCHEMAS = {
  args: {type: 'object'},
  promise: PROMISE_REF_SCHEMA,
  promises: {type: 'array', items: PROMISE_REF_SCHEMA}
} satisfies Record<string, SchemaJsonObject>;

type SchemaKey = keyof typeof SCHEMAS;

function bundle(key: SchemaKey, document: SchemaJsonObject = SCHEMAS[key]): SchemaBundle {
  const source = {repository: 'turbowarp-named-functions', path: 'src/json-input-editors.ts', symbol: `SCHEMAS.${key}`};
  return {
    identity: {ownerId: 'turbowarp-named-functions', contractId: `json-input.${key}`, revision: 'json-inputs-v1', variantId: 'default'},
    dialect: '2020-12',
    root: {
      retrievalUri: `https://kubohiroya.github.io/turbowarp-named-functions/schemas/json-input-${key}.schema.json`,
      document,
      artifact: {role: 'canonical-schema', source}
    },
    resources: [],
    provenance: {canonicalSources: [source], generatedFiles: [], referenceSchemas: [], generationSources: []}
  };
}

/** Lists the functions the sprite with this id can call. */
export type FunctionLookup = (targetId: string) => readonly FunctionDefinition[];

/** Keywords whose value the form schema takes over as it is. */
const COPIED_KEYWORDS = [
  'title', 'description', 'type', 'enum', 'const', 'required', 'additionalProperties',
  'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems'
] as const;

/**
 * The part of a function's args schema that calls are checked against, plus its labels. A call
 * ignores every other keyword, such as `format` or `$ref`, so the form must not refuse a value, or
 * fail to open, because of one.
 */
export function formSchema(rule: Record<string, unknown>): SchemaJsonObject {
  const schema: Record<string, unknown> = {};
  for (const keyword of COPIED_KEYWORDS) {
    if (rule[keyword] === undefined) continue;
    // Labels are not checked when the function is defined, so they may hold anything.
    if ((keyword === 'title' || keyword === 'description') && typeof rule[keyword] !== 'string') continue;
    const value = rule[keyword];
    // JSON Schema refuses repeated names here, while a function definition accepts them.
    schema[keyword] = (keyword === 'type' || keyword === 'required') && Array.isArray(value) ? [...new Set(value)] : value;
  }
  if (rule.properties !== undefined) {
    schema.properties = Object.fromEntries(Object.entries(rule.properties as Record<string, Record<string, unknown>>)
      .map(([name, child]) => [name, formSchema(child)]));
  }
  if (rule.items !== undefined) schema.items = formSchema(rule.items as Record<string, unknown>);
  return schema as SchemaJsonObject;
}

/** The input naming the function to call. */
type FunctionInput = 'NAME' | 'FUNCTION';

/** The function's name, or undefined when a reporter supplies it or the GUI does not report it. */
function calledName(snapshot: BlockSnapshot, input: FunctionInput): string | undefined {
  const slot = snapshot.contextArguments?.[input];
  const name = slot?.kind === 'literal' ? String(slot.value).trim() : undefined;
  // A function value is looked up when the block runs.
  return name?.startsWith('{') ? undefined : name;
}

function calledFunction(snapshot: BlockSnapshot, input: FunctionInput, functions: FunctionLookup): FunctionDefinition | undefined {
  const name = calledName(snapshot, input);
  return name === undefined ? undefined : functions(snapshot.targetId).find((candidate) => candidate.name === name);
}

/** Checks call arguments against the schema of the function the block names in `input`. */
export function validateCallArguments(
  data: JsonValue, snapshot: BlockSnapshot, input: FunctionInput, functions: FunctionLookup
): ValidationIssue[] {
  const name = calledName(snapshot, input);
  if (name === undefined) return [];
  const definition = calledFunction(snapshot, input, functions);
  if (!definition) return [{message: `Unknown function: ${name}`}];
  return validateAgainstSchema(data, definition.parameters).map((message) => ({message}));
}

export function jsonInputEditorDefinitions(functions: FunctionLookup): SchemaBundleEditorOptions[] {
  const common = {
    apiVersion: 1 as const,
    extensionId: extensionConfig.id,
    format: 'json' as const,
    validationContext: () => ({consumerId: extensionConfig.id, nowMs: Date.now(), settings: null})
  };
  const id = (opcode: string) => `${extensionConfig.id}_${opcode}`;
  const callArguments = (editorId: string, opcodes: string[], input: FunctionInput): SchemaBundleEditorOptions => ({
    ...common,
    editorId,
    opcodes: opcodes.map(id),
    argument: 'ARGS',
    contextArguments: [input],
    // Without a known function the form keeps to any object, and the stored value stays as it is.
    schemaBundle: bundle('args'),
    resolveSchemaBundle: (snapshot) => {
      const definition = calledFunction(snapshot, input, functions);
      return definition ? bundle('args', formSchema(definition.parameters)) : null;
    },
    validateData: (data, snapshot) => validateCallArguments(data, snapshot, input, functions)
  });
  return [
    callArguments('call-arguments', ['callFunction', 'startFunction'], 'NAME'),
    callArguments('call-arguments-from-menu', ['callFunctionFromMenu'], 'FUNCTION'),
    {...common, editorId: 'promise-reference', opcodes: [id('awaitResult'), id('isSettled')], argument: 'PROMISE', schemaBundle: bundle('promise')},
    {...common, editorId: 'promise-references', opcodes: [id('awaitAll')], argument: 'PROMISES', schemaBundle: bundle('promises')}
  ];
}

interface RuntimeLifetime {
  on?: (event: string, listener: () => void) => void;
  off?: (event: string, listener: () => void) => void;
}

/** Registers the editors when the GUI offers schema bundle editors; otherwise does nothing. */
export function registerJsonInputEditors(
  scratch: unknown, definitions: readonly SchemaBundleEditorOptions[], runtimeOverride?: RuntimeLifetime
): () => void {
  const host = scratch as {gui?: {blockEditors?: {apiVersion?: number;
    registerSchemaBundle?: (options: SchemaBundleEditorOptions) => () => void}};
    vm?: {runtime?: RuntimeLifetime}};
  const api = host.gui?.blockEditors;
  if (!definitions.length || api?.apiVersion !== 1 || typeof api.registerSchemaBundle !== 'function') return () => {};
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
      const remove = api.registerSchemaBundle.call(api, definition);
      if (typeof remove !== 'function') throw new TypeError('Invalid JSON input editor registration disposer.');
      removers.push(remove);
    }
    runtime?.on?.('RUNTIME_DISPOSED', dispose);
  } catch (error) {dispose(); throw error;}
  return dispose;
}
