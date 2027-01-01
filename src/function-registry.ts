import {readLiteralInput, readOptionalLiteralInput} from './block-literals.js';
import {readDefinitionValues} from './definition-block.js';
import {readFunctionKey} from './function-id.js';
import {hasFunctionType} from './function-reference.js';
import type {RuntimeTarget, SerializedBlock} from './runtime-types.js';
import {validateSchemaDefinition} from './schema-validator.js';

/** A function exported as a tool, in the shape used by OpenAI function calling. */
export interface FunctionTool {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export const FUNCTION_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
export const MAX_DESCRIPTION_LENGTH = 1024;

/**
 * `sprite`: callable only from scripts of the sprite (or the stage) that defines it, and its clones.
 * `global`: callable from every sprite and the stage, and from outside the project (tools).
 */
export type FunctionScope = 'sprite' | 'global';

/**
 * How the script runs where the VM can run it inside the calling block (TurboWarp Plus).
 * `instant`: to completion inside that block. `frames`: as a script of its own, so the stage is redrawn
 * along the way, and the caller waits.
 */
export type FunctionRunMode = 'instant' | 'frames';

export interface FunctionDefinition {
  /** Only a function made in the editor has one. */
  id?: string;
  name: string;
  /** Hats saved before scopes existed have no SCOPE field and stay `global`. */
  scope: FunctionScope;
  description: string;
  parameters: Record<string, unknown>;
  /** Omitted on older projects and when RETURNS is left blank. */
  returns?: Record<string, unknown>;
  exportAs: 'tool' | 'none';
  /** Hats saved before run modes existed have no RUN field and are `instant`. */
  runMode: FunctionRunMode;
  targetName: string;
  /** The sprite (never a clone) or the stage that defines the function. */
  target: RuntimeTarget;
  blockId: string;
  /** Only for a function without a name: the id its block keeps, and where its script starts, or null when it is empty. */
  anonymous?: {id: string; firstBlockId: string | null};
}

export interface FunctionScan {
  functions: FunctionDefinition[];
  errors: string[];
}

export interface FunctionScanOptions {
  /**
   * Resolves a schema name typed into SCHEMA or RETURNS instead of JSON text, such as a
   * `define schema` hat's name. Without it, those inputs must be JSON.
   */
  resolveSchema?: (reference: string, label: string) => Record<string, unknown>;
}

/**
 * Reads every `define function` hat in the project. NAME, DESCRIPTION, and SCHEMA are part of the
 * tool contract sent to the model before any script runs, so they must be literal text.
 */
export function scanFunctionDefinitions(
  targets: readonly RuntimeTarget[],
  hatOpcode: string | readonly string[],
  options: FunctionScanOptions = {}
): FunctionScan {
  const scanned: Array<{definition: FunctionDefinition; where: string}> = [];
  const errors: string[] = [];

  for (const target of targets) {
    if (target.isOriginal === false) continue;
    const targetName = target.getName?.() ?? (target.isStage ? 'Stage' : 'sprite');
    const blocks = target.blocks._blocks;
    for (const block of Object.values(blocks)) {
      if (!isHat(block, hatOpcode)) continue;
      const where = `${targetName} (block ${block.id})`;
      try {
        scanned.push({definition: readDefinition(block, blocks, targetName, target, options), where});
      } catch (error) {
        errors.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  // A name is unique among the global functions, unique within each sprite, and a sprite's own
  // function may not reuse a global name, so a call by name never depends on which sprite makes it.
  const functions: FunctionDefinition[] = [];
  const globals = new Map<string, string>();
  for (const {definition, where} of scanned) {
    if (definition.scope !== 'global' || definition.id !== undefined) continue;
    const previous = globals.get(definition.name);
    if (previous !== undefined) {
      errors.push(`${where}: function "${definition.name}" is already defined in ${previous}`);
      continue;
    }
    globals.set(definition.name, where);
    functions.push(definition);
  }
  const locals = new Map<RuntimeTarget, Map<string, string>>();
  for (const {definition, where} of scanned) {
    if (definition.scope !== 'sprite' || definition.id !== undefined) continue;
    const global = globals.get(definition.name);
    if (global !== undefined) {
      errors.push(`${where}: function "${definition.name}" is already defined for all sprites in ${global}`);
      continue;
    }
    const own = locals.get(definition.target) ?? new Map<string, string>();
    locals.set(definition.target, own);
    const previous = own.get(definition.name);
    if (previous !== undefined) {
      errors.push(`${where}: function "${definition.name}" is already defined in ${previous}`);
      continue;
    }
    own.set(definition.name, where);
    functions.push(definition);
  }
  // One with an id is not found by its name, so only one sprite must not have the same name twice.
  const tools = new Set(functions.filter(({exportAs}) => exportAs === 'tool').map(({name}) => name));
  for (const {definition, where} of scanned) {
    if (definition.id === undefined) continue;
    const {name, target, exportAs} = definition;
    if (functions.some((other) => other.target === target && other.name === name) || (exportAs === 'tool' && tools.has(name))) {
      errors.push(`${where}: function "${name}" is already defined`);
      continue;
    }
    if (exportAs === 'tool') tools.add(name);
    functions.push(definition);
  }
  functions.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return {functions, errors};
}

/**
 * Writes `SCOPE = global` into `define function` hats saved before SCOPE existed, so the stored
 * value matches what the block shows (the menu's first choice) and a change made on the block is
 * kept: the VM ignores a change to a field the block does not have. Each sprite is checked once;
 * pass the same `checked` set every time.
 */
export function upgradeLegacyScopes(
  targets: readonly RuntimeTarget[],
  hatOpcode: string,
  checked: WeakSet<RuntimeTarget>
): number {
  return fillMissingField(targets, hatOpcode, checked, 'SCOPE', 'global');
}

/** Writes `RUN = instant` into hats saved before RUN existed, as `upgradeLegacyScopes` does for SCOPE. */
export function upgradeLegacyRunModes(
  targets: readonly RuntimeTarget[],
  hatOpcode: string,
  checked: WeakSet<RuntimeTarget>
): number {
  return fillMissingField(targets, hatOpcode, checked, 'RUN', 'instant');
}

function fillMissingField(
  targets: readonly RuntimeTarget[],
  hatOpcode: string,
  checked: WeakSet<RuntimeTarget>,
  name: string,
  value: string
): number {
  let upgraded = 0;
  for (const target of targets) {
    if (target.isOriginal === false || checked.has(target)) continue;
    checked.add(target);
    for (const block of Object.values(target.blocks._blocks)) {
      if (block.opcode !== hatOpcode || block.topLevel === false || block.fields?.[name]) continue;
      block.fields = {...block.fields, [name]: {name, value}};
      upgraded += 1;
    }
  }
  return upgraded;
}

/**
 * Whether naming the hat `blockId` of `target` as `name` with `scope` would clash with another
 * `define function` hat, under the same rules as `scanFunctionDefinitions`: a global name is unique
 * in the project, and a sprite name is unique in its sprite and differs from every global name.
 * Hats whose NAME is not literal text are not compared.
 */
export function hasNameConflict(
  targets: readonly RuntimeTarget[],
  hatOpcode: string | readonly string[],
  candidate: {target: RuntimeTarget; blockId: string; name: string; scope: FunctionScope}
): boolean {
  const name = candidate.name.trim();
  const ownHat = candidate.target.blocks._blocks[candidate.blockId];
  const hasId = readDefinitionValues(ownHat?.mutation)?.id !== undefined;
  for (const target of targets) {
    if (target.isOriginal === false) continue;
    const blocks = target.blocks._blocks;
    for (const block of Object.values(blocks)) {
      if (!isHat(block, hatOpcode) || block.id === candidate.blockId) continue;
      let other: string;
      let otherScope: FunctionScope;
      try {
        ({name: other, scope: otherScope} = readHat(block, blocks));
        other = other.trim();
      } catch {
        continue;
      }
      if (other !== name) continue;
      // With an id, the same name may be used in another sprite.
      if ((hasId || readDefinitionValues(block.mutation)?.id !== undefined) && !sameSprite(target, candidate.target)) continue;
      if (candidate.scope === 'global' || otherScope === 'global' || sameSprite(target, candidate.target)) return true;
    }
  }
  return false;
}

/** A function a script can call, and the sprite, clone, or stage it runs as. */
export interface ResolvedFunction {
  definition: FunctionDefinition;
  runAs: RuntimeTarget;
}

/** True when both are the same sprite: the original, one of its clones, or the stage itself. */
export function sameSprite(left: RuntimeTarget, right: RuntimeTarget): boolean {
  return left === right || (left.sprite !== undefined && left.sprite === right.sprite);
}

/**
 * Finds the function a call names. A caller's own sprite function runs as the caller (a clone runs it
 * as itself, as with a custom block); a global function runs as the sprite or stage that defines it.
 * Without a caller (a call from outside the project), only global functions are visible.
 */
export function resolveFunction(
  functions: readonly FunctionDefinition[],
  name: string,
  caller?: RuntimeTarget
): ResolvedFunction | undefined {
  const key = readFunctionKey(name);
  if (key) {
    const found = functions.find(({id}) => id === key.id);
    if (!found) return undefined;
    if (found.scope === 'global') return {definition: found, runAs: found.target};
    return caller && sameSprite(found.target, caller) ? {definition: found, runAs: caller} : undefined;
  }
  if (caller) {
    const own = functions.find(
      (definition) => definition.scope === 'sprite' && definition.name === name && sameSprite(definition.target, caller)
    );
    if (own) return {definition: own, runAs: caller};
  }
  const globals = functions.filter((definition) => definition.scope === 'global' && definition.name === name);
  // Several functions with an id may share a name. Then it only tells which one within a sprite.
  const global = globals.find(({id, target}) => id === undefined || (caller && sameSprite(target, caller))) ??
    (globals.length === 1 ? globals[0] : undefined);
  return global ? {definition: global, runAs: global.target} : undefined;
}

/** Functions a script of `caller` can call: its sprite's own functions, then the global ones. */
export function visibleFunctions(
  functions: readonly FunctionDefinition[],
  caller?: RuntimeTarget
): FunctionDefinition[] {
  return functions.filter(
    (definition) => definition.scope === 'global' || (caller !== undefined && sameSprite(definition.target, caller))
  );
}

export function toFunctionTools(functions: readonly FunctionDefinition[]): FunctionTool[] {
  return functions
    .filter((definition) => definition.exportAs === 'tool')
    .map((definition) => ({
      type: 'function',
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters
    }));
}

function readDefinition(
  block: SerializedBlock,
  blocks: Record<string, SerializedBlock>,
  targetName: string,
  target: RuntimeTarget,
  options: FunctionScanOptions
): FunctionDefinition {
  const values = readHat(block, blocks);
  const name = values.name.trim();
  const stored = readDefinitionValues(block.mutation);
  const id = stored?.id;
  if (id !== undefined && name === '') throw new Error('a function needs a name');
  // A model is given the name of a tool, and a function without an id is called by its name.
  if ((id === undefined || stored?.exportAs === 'tool') && !FUNCTION_NAME_PATTERN.test(name)) {
    throw new Error('function name must be 1-64 letters, digits, "_" or "-"');
  }
  const description = readHatText(block, blocks, 'DESCRIPTION', 'description').trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`description must be at most ${MAX_DESCRIPTION_LENGTH} characters`);
  }
  const parameters = parseSchema(readHatText(block, blocks, 'SCHEMA', 'schema'), 'args schema', true, options);
  const returnsText = stored ? stored.returns : readOptionalLiteralInput(block, blocks, 'RETURNS');
  const returns = returnsText === undefined || returnsText.trim() === ''
    ? undefined
    : parseSchema(returnsText, 'returns schema', false, options);
  const exportValue = stored?.exportAs ?? String(block.fields?.EXPORT?.value ?? 'none');
  const exportAs = exportValue === 'tool' ? 'tool' : 'none';
  if (exportAs === 'tool' && description.length === 0) {
    throw new Error('a function exported as a tool needs a description');
  }
  if (exportAs === 'tool' && hasFunctionType(parameters)) {
    // A model would choose the function, and could name one that is not exported.
    throw new Error('a function exported as a tool cannot take a function as an argument');
  }
  const {scope} = values;
  if (exportAs === 'tool' && scope !== 'global') {
    throw new Error('a function exported as a tool must be for all sprites');
  }
  return {
    ...(id === undefined ? {} : {id}),
    name,
    scope,
    description,
    parameters,
    ...(returns ? {returns} : {}),
    exportAs,
    runMode: stored?.runMode ?? readRunMode(block),
    targetName,
    target,
    blockId: block.id
  };
}

function isHat(block: SerializedBlock, hatOpcode: string | readonly string[]): boolean {
  return block.topLevel !== false &&
    (typeof hatOpcode === 'string' ? block.opcode === hatOpcode : hatOpcode.includes(block.opcode));
}

/** A hat that shows its arguments keeps its values in the mutation; `define function` in its inputs. */
function readHatText(
  block: SerializedBlock,
  blocks: Record<string, SerializedBlock>,
  input: 'NAME' | 'DESCRIPTION' | 'SCHEMA',
  key: 'name' | 'description' | 'schema'
): string {
  return readDefinitionValues(block.mutation)?.[key] ?? readLiteralInput(block, blocks, input);
}

function readHat(block: SerializedBlock, blocks: Record<string, SerializedBlock>): {name: string; scope: FunctionScope} {
  return {
    name: readHatText(block, blocks, 'NAME', 'name'),
    scope: readDefinitionValues(block.mutation)?.scope ?? readScope(block)
  };
}

/** RUN is a menu field, absent from hats saved before it existed. */
function readRunMode(block: SerializedBlock): FunctionRunMode {
  const value = block.fields?.RUN?.value;
  if (value === undefined || value === null || value === 'instant') return 'instant';
  if (value === 'frames') return 'frames';
  throw new Error(`unknown run mode "${String(value)}"`);
}

/** SCOPE is a menu field. Hats saved before it existed have none and keep their global meaning. */
function readScope(block: SerializedBlock): FunctionScope {
  const value = block.fields?.SCOPE?.value;
  if (value === undefined || value === null || value === 'global') return 'global';
  if (value === 'sprite') return 'sprite';
  throw new Error(`unknown function scope "${String(value)}"`);
}

/**
 * SCHEMA and RETURNS hold either JSON Schema text or, when the consumer supports it, the name of a
 * `define schema` hat. Text that is not JSON is treated as a name, so existing JSON projects are
 * unaffected.
 */
export function parseSchema(
  text: string,
  label: string,
  requireObjectType: boolean,
  options: FunctionScanOptions
): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    if (options.resolveSchema) return resolveNamed(text, label, requireObjectType, options.resolveSchema);
    throw new Error(`${label} must be valid JSON`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  const schema = value as Record<string, unknown>;
  if (requireObjectType && schema.type !== 'object') throw new Error('args schema must have "type": "object"');
  validateSchemaDefinition(schema, label);
  return schema;
}

function resolveNamed(
  text: string,
  label: string,
  requireObjectType: boolean,
  resolveSchema: (reference: string, label: string) => Record<string, unknown>
): Record<string, unknown> {
  const schema = resolveSchema(text, label);
  if (requireObjectType && schema.type !== 'object') throw new Error('args schema must have "type": "object"');
  validateSchemaDefinition(schema, label);
  return schema;
}
