/**
 * The `define` hat that shows its arguments as blocks, and those argument blocks.
 *
 * Both are dynamic blocks. The hat keeps everything a `define function` hat has inputs for in its own
 * mutation (`mutation.blockInfo.namedDefinition`), and its text and inputs are made from that. Each
 * input holds an argument block as a shadow; an editor that copies it when dragged, as it does with the
 * arguments of a custom block, gives the script its value blocks.
 */
import {inputName, label, savedBlockInfo} from './call-inputs.js';
import {isFunctionId} from './function-id.js';
import type {FunctionRunMode, FunctionScope} from './function-registry.js';
import type {BlockUtilityLike} from './runtime-types.js';

/** The values of a definition, as text: the same ones the inputs of `define function` hold. */
export interface DefinitionValues {
  /** Only a function made in the editor has one. Calls find it by this, whatever its name. */
  id?: string;
  name: string;
  scope: FunctionScope;
  description: string;
  /** JSON Schema text, or the name of a `define schema` hat. */
  schema: string;
  /** As `schema`; empty when the function does not declare what it returns. */
  returns: string;
  exportAs: 'tool' | 'none';
  /** Left out by blocks and editors from before run modes: `instant`. */
  runMode?: FunctionRunMode;
}

export interface ShownArgument {
  input: string;
  name: string;
  boolean: boolean;
}

/** The arguments a hat shows: every property of the schema, whatever its type. */
export function definitionArguments(schema: Record<string, unknown> | undefined): ShownArgument[] {
  const properties = asRecord(schema?.properties) ?? {};
  return Object.entries(properties).map(([name, rule], index) => ({
    input: inputName(index),
    name,
    boolean: asRecord(rule)?.type === 'boolean'
  }));
}

/**
 * The new name of each renamed argument, for an edit that did not follow the names. Only a name that gave way
 * to a new one in the same place, with every other argument staying where it was, counts as renamed.
 */
export function renamedArguments(before: readonly string[], after: readonly string[]): [string, string][] {
  if (before.length !== after.length) return [];
  const changed = before.flatMap((from, index): [string, string][] => from === after[index] ? [] : [[from, after[index]!]]);
  return changed.some(([from, to]) => after.includes(from) || before.includes(to)) ? [] : changed;
}

/** What the form knows about renamed arguments, kept for the blocks that call the function. */
export class ArgumentRenames {
  private readonly known = new Map<string, readonly (readonly [string, string])[]>();

  public note(name: string, before: readonly string[], after: readonly string[], renames: readonly (readonly [string, string])[]): void {
    this.known.set(this.key(name, before, after), renames);
  }

  /** From the last edit in the form between these arguments, or else from their places. */
  public find(name: string, before: readonly string[], after: readonly string[]): readonly (readonly [string, string])[] {
    return this.known.get(this.key(name, before, after)) ?? renamedArguments(before, after);
  }

  /** A call may list the arguments in another order than the definition. */
  private key(name: string, before: readonly string[], after: readonly string[]): string {
    return JSON.stringify([name, [...before].sort(), [...after].sort()]);
  }
}

/** Block text such as `define add [ARG1] [ARG2]`. `after` is for languages with words after the name. */
export function definitionBlockText(name: string, parameters: readonly ShownArgument[], before: string, after = ''): string {
  return [before, label(name), ...parameters.map(({input}) => `[${input}]`), ...(after ? [after] : [])].join(' ');
}

/** The definition values in a block's mutation, or null when it has none, such as a `define function` hat. */
export function readDefinitionValues(mutation: unknown): DefinitionValues | null {
  const saved = asRecord(asRecord(asRecord(mutation)?.blockInfo)?.namedDefinition);
  if (!saved) return null;
  const text = (key: string) => (typeof saved[key] === 'string' ? saved[key] : '');
  return {
    ...(isFunctionId(saved.id) ? {id: saved.id} : {}),
    name: text('name'),
    scope: saved.scope === 'sprite' ? 'sprite' : 'global',
    description: text('description'),
    schema: text('schema'),
    returns: text('returns'),
    exportAs: saved.exportAs === 'tool' ? 'tool' : 'none',
    runMode: saved.runMode === 'frames' ? 'frames' : 'instant'
  };
}

/** The function the running hat defines. */
export function readRunningDefinition(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined
): string | null {
  const own = asRecord(savedBlockInfo(args, util)?.namedDefinition);
  if (typeof own?.name === 'string') return own.name;
  // Inside a script, the block on the stack is not the hat any more.
  const thread = util?.thread;
  const hat = thread?.topBlock ? thread.target?.blocks._blocks[thread.topBlock] : undefined;
  return readDefinitionValues(hat?.mutation)?.name ?? null;
}

/** The argument the running argument block stands for. */
export function readArgumentName(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined
): string | null {
  const name = savedBlockInfo(args, util)?.argumentName;
  return typeof name === 'string' ? name : null;
}

/** XML of a hat with its argument blocks, as the palette and an editor take it. */
export function definitionBlockXml(
  hat: {type: string; info: Record<string, unknown>},
  parameters: readonly {input: string; type: string; info: Record<string, unknown>}[]
): string {
  const mutation = (info: Record<string, unknown>) => `<mutation blockInfo="${escapeXml(JSON.stringify(info))}"></mutation>`;
  const values = parameters.map(
    ({input, type, info}) =>
      `<value name="${escapeXml(input)}"><shadow type="${escapeXml(type)}">${mutation(info)}</shadow></value>`
  );
  return `<block type="${escapeXml(hat.type)}">${mutation(hat.info)}${values.join('')}</block>`;
}

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/gu, (character) => `&#${character.charCodeAt(0)};`);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
