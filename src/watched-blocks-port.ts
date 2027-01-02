/**
 * Tells which blocks a debugger watches, such as those of a sprite with a breakpoint. A host leaves the port on
 * the runtime. Compiled code runs no blocks the debugger could stop at, so a function with such blocks runs in the
 * interpreter, as a thread of its own. A host that changes its answer also clears the VM's caches (`resetAllCaches`),
 * because scripts already compiled can hold the function, and starts the threads of watched blocks with
 * `runtime.compilerOptions` off, as the VM compiles each new thread itself.
 */
import type {RuntimeLike, RuntimeThread} from './runtime-types.js';

export const WATCHED_BLOCKS_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/watched-blocks/v1');

export interface WatchedBlocksPort {
  /** Whether the blocks of a sprite (its VM `Blocks`, shared with its clones) are watched. */
  watches(blocks: object): boolean;
}

export function areWatched(runtime: RuntimeLike, blocks: object): boolean {
  const port = (runtime as {[WATCHED_BLOCKS_PORT]?: WatchedBlocksPort})[WATCHED_BLOCKS_PORT];
  return port?.watches(blocks) === true;
}

/**
 * Whether the host keeps a new thread of a function in the interpreter on purpose. One that cannot use the port turns
 * the compiler off only while the VM starts the thread: the setting says on, and yet the VM has not tried.
 */
export function mustInterpret(runtime: RuntimeLike, thread: RuntimeThread): boolean {
  if (runtime.compilerOptions?.enabled === true && thread.isCompiled === false && !thread.triedToCompile) return true;
  const blocks = thread.blockContainer ?? thread.target?.blocks;
  return blocks !== undefined && areWatched(runtime, blocks);
}
