/**
 * `break` and `continue`: unwinds the stack of a script that the interpreter runs, as the VM's own
 * `stop this script` does, but only up to the innermost loop.
 */
import type { RuntimeThread } from './runtime-types.js';
/** Returns the state of the loop that a `break` ended. Throws, and changes nothing, when there is no loop to leave. */
export declare function leaveLoop(thread: RuntimeThread | undefined, how: 'break' | 'continue', itemLoops: ReadonlySet<string>): Record<string, unknown> | undefined;
