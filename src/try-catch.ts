/**
 * `try` and the errors it catches.
 *
 * In the interpreter, the stack is taken back to the `try`, which the VM then runs again, for its other blocks.
 * In compiled code (`compiled-control.ts`), `try` is the one of JavaScript, and an error is thrown to it.
 */
import {CallFailure} from './call-result.js';
import {toScratchValue} from './function-dispatcher.js';
import type {RuntimeThread} from './runtime-types.js';

/** In the state of a running `try`. */
const TRY = 'namedFunctionsTry';
interface TryState {
  phase: 'trying' | 'failed' | 'handling';
  error?: unknown;
}
type BlockState = Record<string, unknown>;

/** What `throw` throws. */
export class ThrownError extends CallFailure {
  public constructor(public readonly value: unknown) {
    const message = partOf(value, 'message');
    super('THROWN', message ?? String(toScratchValue(value)));
  }
}

/** The number of the blocks to run now: 1 to try, 2 after an error. The VM goes on after them by itself. */
export function enterTry(blockState: BlockState): 1 | 2 {
  const state = blockState[TRY] as TryState | undefined;
  if (!state) {
    blockState[TRY] = {phase: 'trying'} satisfies TryState;
    return 1;
  }
  state.phase = 'handling';
  return 2;
}

/** The place on the stack of the innermost `try` that would catch an error now, or -1. Custom blocks let errors through. */
export function findTry(thread: RuntimeThread): number {
  if (thread.isCompiled || !thread.stackFrames) return -1;
  let at = thread.stackFrames.length - 1;
  while (at >= 0 && stateOf(thread.stackFrames[at]!)?.phase !== 'trying') at--;
  return at;
}

/** Leaves everything inside the `try` at this place, which runs next. Returns the states of the blocks that were left. */
export function catchError(thread: RuntimeThread, at: number, error: unknown): BlockState[] {
  const left = thread.stackFrames!.slice(at + 1).flatMap(({executionContext}) => (executionContext ? [executionContext] : []));
  Object.assign(stateOf(thread.stackFrames![at]!)!, {phase: 'failed', error} satisfies TryState);
  while (thread.stack!.length > at + 1) thread.popStack!();
  return left;
}

/** How many `try` the code of a compiled script is in, with its custom blocks. */
const compiledTries = new WeakMap<RuntimeThread, number>();

export const enterCompiledTry = (thread: RuntimeThread): number => {
  const outer = compiledTries.get(thread) ?? 0;
  compiledTries.set(thread, outer + 1);
  return outer;
};
export const leaveCompiledTry = (thread: RuntimeThread, outer: number): void => void compiledTries.set(thread, outer);

/** Whether an error now would be caught in this script. */
export const isTrying = (thread: RuntimeThread): boolean =>
  thread.isCompiled ? (compiledTries.get(thread) ?? 0) > 0 : findTry(thread) >= 0;

/** Lets compiled code that waits for a promise go on with an error, which the VM itself cannot do. */
export function resumeWithError(thread: RuntimeThread, error: unknown): void {
  const {generator} = thread;
  if (!generator) return;
  thread.generator = {
    next: () => {
      thread.generator = generator;
      return generator.throw!(error);
    }
  };
}

/** One part of the error that the blocks around the running one handle. */
export function caughtPart(thread: RuntimeThread | undefined, part: string): unknown {
  const blocks = thread?.blockContainer?._blocks ?? thread?.target?.blocks._blocks ?? {};
  for (let at = (thread?.stackFrames?.length ?? 0) - 2; at >= 0; at--) {
    const frame = thread!.stackFrames![at]!;
    const state = stateOf(frame);
    if (state?.phase === 'handling') return readPart(state.error, part);
    // The script of a custom block ends here.
    if (frame.waitingReporter || blocks[thread!.stack![at] ?? '']?.opcode === 'procedures_call') break;
  }
  throw new Error('caught error can only be used after an error, in the lower part of try.');
}

export function readPart(error: unknown, part: string): unknown {
  const message = error instanceof Error ? error.message : String(error);
  const own = ownCode(error) ?? 'CALL_FAILED';
  const code = error instanceof ThrownError ? partOf(error.value, 'code') ?? own : own;
  if (part === 'message') return message;
  if (part === 'code') return code;
  return error instanceof ThrownError ? error.value : {code, message};
}

/** Errors of other extensions often have a code such as `INVALID_JSON`. */
function ownCode(error: unknown): string | undefined {
  const code = error instanceof Error ? (error as {code?: unknown}).code : undefined;
  return typeof code === 'string' && code !== '' ? code : undefined;
}

function partOf(value: unknown, name: string): string | undefined {
  const part = typeof value === 'object' && value !== null && Object.hasOwn(value, name) ? (value as BlockState)[name] : undefined;
  return typeof part === 'string' ? part : undefined;
}

const stateOf = ({executionContext}: {executionContext?: BlockState | null}) => executionContext?.[TRY] as TryState | undefined;
