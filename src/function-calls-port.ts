import {FUNCTION_CALLS_PORT} from '@kubohiroya/turbowarp-runtime-adapter/ports';
import {readLiteralInput} from './block-literals.js';
import type {CallResult} from './call-failure.js';
import type {RuntimeLike, SerializedBlock} from './runtime-types.js';

/**
 * Where another extension finds, on the VM's runtime, the functions of the project: to read the script of
 * one and to call one when no script of the caller is running any more, such as when work that a script
 * started has finished.
 */
export {FUNCTION_CALLS_PORT};

type Blocks = Record<string, SerializedBlock>;

/**
 * Where a function is defined and what it takes. The script starts below the hat `blockId`, or in the
 * branch SUBSTACK of that block for a function without a name.
 */
export interface FunctionSource {
  readonly name: string;
  /** The original sprite, or the stage, whose blocks hold the script. */
  readonly targetId: string;
  readonly blockId: string;
  readonly parameters: Record<string, unknown>;
  readonly returns?: Record<string, unknown>;
}

export interface FunctionCallsPort {
  /** Opcode of the `return` block as saved in a project, with the extension id. Its input is VALUE. */
  readonly returnOpcode: string;
  /** The argument a saved block reports, or undefined for a block that is not the value of one argument. */
  argumentName(block: SerializedBlock, blocks: Blocks): string | undefined;
  /** The function that scripts of this sprite or stage call by this name, function value or its JSON text. */
  resolve(callee: string, targetId: string): FunctionSource | undefined;
  /**
   * Calls a function as a script of this sprite or stage would, without one. Rejects as `call` does. `onThread` is
   * told of the function's thread before any block of it runs, and not at all for a function without blocks.
   */
  call(callee: string, args: unknown, targetId: string, options?: {onThread?(thread: object): void}): Promise<unknown>;
  /**
   * As `call`, but tells why there is no value, and never rejects. Extensions that call functions use this and need no
   * checks of their own. The function can also be a function value itself. `signal` ends this call alone and stops its
   * script. Since 0.30.0: check `typeof port.tryCall === 'function'`.
   */
  tryCall(
    callee: unknown, args: unknown, targetId: string,
    options?: {signal?: AbortSignal | undefined; onThread?: ((thread: object) => void) | undefined}
  ): Promise<CallResult>;
  /** A reference that `await`, `await all` and `settled?` take, for a promise made elsewhere. */
  adopt(promise: Promise<unknown>): {$promise: string};
}

/** Reads `function argument [a]` with typed text, or a block that stands for one argument. */
export function readArgumentBlock(
  block: SerializedBlock,
  blocks: Blocks,
  opcodes: {path: string; named: string}
): string | undefined {
  if (block.opcode === opcodes.named) {
    const info = (block.mutation as {blockInfo?: {argumentName?: unknown}} | undefined)?.blockInfo;
    return typeof info?.argumentName === 'string' ? info.argumentName : undefined;
  }
  if (block.opcode !== opcodes.path) return undefined;
  try {
    const path = readLiteralInput(block, blocks, 'PATH').trim();
    // Empty text is all the arguments, and a dotted path is a part of one.
    return path === '' || path.includes('.') ? undefined : path;
  } catch {
    return undefined;
  }
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerFunctionCalls(runtime: RuntimeLike, port: FunctionCallsPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[FUNCTION_CALLS_PORT] = port;
  return () => {
    if (holder[FUNCTION_CALLS_PORT] === port) delete holder[FUNCTION_CALLS_PORT];
  };
}
