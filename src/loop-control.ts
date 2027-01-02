/**
 * `break` and `continue`: unwinds the stack of a script that the interpreter runs, as the VM's own
 * `stop this script` does, but only up to the innermost loop.
 */
import type {RuntimeThread} from './runtime-types.js';

const LOOPS: ReadonlySet<string> = new Set([
  'control_repeat', 'control_repeat_until', 'control_while', 'control_for_each', 'control_forever'
]);
/** The `scope` block of Named Values runs as a loop to end its scope. It notices by itself when it was left. */
const SCOPE = 'kubohiroyanamedvalues_scope';

/** Returns the state of the loop that a `break` ended. Throws, and changes nothing, when there is no loop to leave. */
export function leaveLoop(
  thread: RuntimeThread | undefined,
  how: 'break' | 'continue',
  itemLoops: ReadonlySet<string>
): Record<string, unknown> | undefined {
  if (!thread?.stack || !thread.stackFrames || thread.isCompiled) {
    throw new Error(`${how} cannot be used in a compiled script.`);
  }
  const at = findLoop(thread, how, itemLoops);
  const state = thread.stackFrames[at]!.executionContext ?? undefined;
  // `continue` keeps the level of the blocks in the loop, and ends them there. So the VM goes on as after the
  // last of them: it draws a frame if it would, and runs the loop block again.
  const levels = how === 'break' ? at + 1 : at + 2;
  while (thread.stack.length > levels) thread.popStack!();
  if (how === 'continue') {
    thread.reuseStackForNextBlock!(null);
    return undefined;
  }
  thread.goToNextBlock!();
  return state;
}

/** The place of the innermost loop on the stack. */
function findLoop(thread: RuntimeThread, how: string, itemLoops: ReadonlySet<string>): number {
  const blocks = thread.blockContainer?._blocks ?? thread.target?.blocks._blocks ?? {};
  for (let at = thread.stack!.length - 2; at >= 0; at--) {
    const opcode = blocks[thread.stack![at] ?? '']?.opcode ?? '';
    const frame = thread.stackFrames![at]!;
    // The script of a custom block ends here. Its caller may be in a loop, which is not around this block.
    if (frame.waitingReporter || opcode === 'procedures_call') break;
    if (LOOPS.has(opcode) || itemLoops.has(opcode)) return at;
    // Other extensions finish their work when their block runs again, which leaving it would skip.
    if (frame.isLoop && !opcode.endsWith(SCOPE)) throw new Error(`${how} cannot leave the block ${opcode} of another extension.`);
  }
  throw new Error(`${how} can only be used inside a loop.`);
}
