/**
 * Lets `try` catch what fails in the blocks of other extensions.
 *
 * A block that throws, or whose promise is rejected, needs to know nothing of this. An extension that handles its
 * failures itself, and only keeps them for a block such as `last error`, asks the port first: where an error would be
 * caught, it throws the error and does nothing else about it.
 */
import type {BlockUtilityLike, RuntimeLike, RuntimeThread} from './runtime-types.js';

export const ERRORS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/errors/v1');

export interface ErrorsPort {
  /** Whether an error of a block that this script runs now would be caught, by it or by a script that waits for it. */
  catches(thread: object | undefined): boolean;
}

export interface ErrorCatcher extends ErrorsPort {
  /** Takes the error to where it is caught. What the block gives the VM instead of its result, if the VM needs one. */
  fail(thread: RuntimeThread, error: unknown, waited: boolean): unknown;
}

type Primitive = (args: object, util: BlockUtilityLike) => unknown;
type PrimitiveHolder = {getOpcodeFunction?(opcode: string): Primitive | undefined};

/** Offers the port, and watches the blocks of every extension but the one with this prefix. */
export function catchErrors(runtime: RuntimeLike, ownPrefix: string, catcher: ErrorCatcher): () => void {
  const holder = runtime as unknown as Record<symbol, unknown> & PrimitiveHolder;
  const port: ErrorsPort = {catches: (thread) => catcher.catches(thread)};
  holder[ERRORS_PORT] = port;
  const original = holder.getOpcodeFunction;
  const watched = new WeakMap<Primitive, Primitive>();
  let active = true;
  const watch = (primitive: Primitive): Primitive => {
    let found = watched.get(primitive);
    if (found) return found;
    found = function (this: unknown, args, util) {
      // The VM reuses `util` for the blocks of other threads.
      const thread = util?.thread;
      let result: unknown;
      try {
        result = primitive.call(this, args, util);
      } catch (error) {
        if (!active || !thread || !catcher.catches(thread)) throw error;
        return catcher.fail(thread, error, false);
      }
      if (!isThenable(result) || !active || !thread || !catcher.catches(thread)) return result;
      const waiting = result;
      // Not a new promise: what a block returns can be more than one.
      return {
        then: (done: (value: unknown) => unknown, failed: (error: unknown) => unknown) => waiting.then(done, (error: unknown) =>
          active && catcher.catches(thread) ? catcher.fail(thread, error, true) : failed(error))
      };
    };
    watched.set(primitive, found);
    return found;
  };
  const replacement = function (this: unknown, opcode: string): Primitive | undefined {
    const primitive = original!.call(this, opcode);
    return primitive && isOfExtension(runtime, opcode) && !opcode.startsWith(ownPrefix) ? watch(primitive) : primitive;
  };
  if (original) holder.getOpcodeFunction = replacement;
  return () => {
    active = false;
    if (holder[ERRORS_PORT] === port) delete holder[ERRORS_PORT];
    if (holder.getOpcodeFunction === replacement) holder.getOpcodeFunction = original!;
  };
}

/** The blocks of the VM itself do not fail. */
function isOfExtension(runtime: RuntimeLike, opcode: string): boolean {
  const extensions = (runtime as unknown as {_blockInfo?: readonly {id: string}[]})._blockInfo ?? [];
  return extensions.some(({id}) => opcode.startsWith(`${id}_`));
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === 'object' && value !== null && typeof (value as {then?: unknown}).then === 'function';
