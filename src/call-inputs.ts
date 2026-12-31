/**
 * The saved shape of a `call` block that has one input per argument.
 *
 * Every such block has the same opcode. What it calls, and which input holds which argument, travels
 * in the block's own mutation (`mutation.blockInfo`), so a project keeps working and keeps its shape
 * without looking at the function definition.
 */
import {readFunctionRef, type FunctionRef} from './function-reference.js';
import {isFunctionId} from './function-id.js';
import {FUNCTION_TYPE_KEYWORD} from './schema-validator.js';
import type {ScratchApi} from './runtime-api.js';
import type {FunctionDefinition} from './function-registry.js';
import type {BlockUtilityLike} from './runtime-types.js';

const PARAMETER_TYPES = ['number', 'integer', 'string', 'boolean', 'function'] as const;
export type CallParameterType = (typeof PARAMETER_TYPES)[number];

export interface CallParameter {
  /** Name of the block input. Never derived from the argument name, which can be any JSON key. */
  input: string;
  /** Key in the arguments object. */
  name: string;
  type: CallParameterType;
}

export interface CallShape {
  /** Of the function that is called, when it has one. The name is then only for people to read. */
  id?: string;
  name: string;
  parameters: CallParameter[];
}

/**
 * The shape for calling a function, or null when a block cannot express it yet: every argument must
 * be required and a function or of a single number, integer, string, or boolean type.
 */
export function callShapeOf(definition: Pick<FunctionDefinition, 'name' | 'parameters' | 'id'>): CallShape | null {
  const schema = asRecord(definition.parameters);
  if (!schema || schema.type !== 'object') return null;
  const properties = Object.entries(asRecord(schema.properties) ?? {});
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  if (required.size !== properties.length) return null;
  const parameters: CallParameter[] = [];
  for (const [name, rule] of properties) {
    const type = asRecord(rule)?.[FUNCTION_TYPE_KEYWORD] === undefined ? asRecord(rule)?.type : 'function';
    if (!required.has(name) || !isParameterType(type)) return null;
    parameters.push({input: inputName(parameters.length), name, type});
  }
  return {...(definition.id === undefined ? {} : {id: definition.id}), name: definition.name, parameters};
}

/** Inputs are named by position: an argument name can be any JSON key. */
export const inputName = (index: number): string => `ARG${index + 1}`;

/** Block text such as `call add a [ARG1] b [ARG2]`. `after` is for languages with words after the name. */
export function callBlockText(shape: CallShape, before: string, after = ''): string {
  const head = [before, label(shape.name), ...(after ? [after] : [])];
  return [...head, ...shape.parameters.map(({input, name}) => `${label(name)} [${input}]`)].join(' ');
}

/** The `mutation.blockInfo` of the running dynamic block. */
export function savedBlockInfo(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined
): Record<string, unknown> | null {
  // The interpreter passes the mutation with the arguments, and the top of its stack is the block that
  // starts the statement. The compiler passes no mutation, and puts the id of this very block there.
  return asRecord((asRecord(args.mutation) ?? mutationOnStack(util))?.blockInfo);
}

/** Reads the shape of the running block, or null when the block carries none. */
export function readCallShape(
  args: Record<string, unknown>,
  util: BlockUtilityLike | undefined
): CallShape | null {
  const saved = asRecord(savedBlockInfo(args, util)?.namedFunction);
  if (!saved || typeof saved.name !== 'string' || !Array.isArray(saved.parameters)) return null;
  const parameters: CallParameter[] = [];
  for (const entry of saved.parameters) {
    const parameter = asRecord(entry);
    if (
      typeof parameter?.input !== 'string' ||
      typeof parameter.name !== 'string' ||
      !isParameterType(parameter.type)
    ) {
      return null;
    }
    parameters.push({input: parameter.input, name: parameter.name, type: parameter.type});
  }
  return {...(isFunctionId(saved.id) ? {id: saved.id} : {}), name: saved.name, parameters};
}

/** Builds the arguments object. A value that does not fit its type is kept, so validation reports it. */
export function collectArguments(
  shape: CallShape,
  args: Record<string, unknown>,
  cast: ScratchApi['Cast'],
  /** The value of a function given by its name. */
  reference: (name: string) => FunctionRef
): Record<string, unknown> {
  // fromEntries defines own properties, so a key such as `__proto__` stays an ordinary argument.
  return Object.fromEntries(
    shape.parameters.map(({input, name, type}) => [name, type === 'function'
      ? readFunctionRef(args[input]) ?? reference(cast.toString(args[input] ?? ''))
      : convert(args[input], type, cast)])
  );
}

function convert(value: unknown, type: Exclude<CallParameterType, 'function'>, cast: ScratchApi['Cast']): unknown {
  switch (type) {
    case 'number':
    case 'integer':
      // A number typed into a block arrives as text on the interpreter and as a number when compiled.
      return typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
        ? Number(value)
        : value;
    case 'boolean':
      // An empty Boolean input is absent, and means false as in every other block.
      return cast.toBoolean(value ?? false);
    case 'string':
      return cast.toString(value ?? '');
  }
}

function mutationOnStack(util: BlockUtilityLike | undefined): Record<string, unknown> | null {
  const thread = util?.thread;
  const blockId = thread?.peekStack?.();
  // A block clicked in the palette runs from the palette's own container.
  const blocks = (thread?.blockContainer ?? thread?.target?.blocks)?._blocks;
  return blockId ? asRecord(blocks?.[blockId]?.mutation) : null;
}

/** Block text treats `[NAME]` as an input and `%1` as a placeholder; a name must be neither. */
export function label(text: string): string {
  return text.replaceAll('[', '［').replaceAll(']', '］').replaceAll('%', '％');
}

function isParameterType(type: unknown): type is CallParameterType {
  return (PARAMETER_TYPES as readonly unknown[]).includes(type);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
