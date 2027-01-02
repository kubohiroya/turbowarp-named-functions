/**
 * `await … then / if it fails`: waits for a call once, and runs one of its two scripts.
 *
 * The block is a CONDITIONAL, never a LOOP: a loop is run again after its script, with its inputs, and a
 * `start function` in the input would start the function once more.
 *
 * What was awaited belongs to the blocks inside the block, found by where they are written. So after an
 * inner `await`, the outer one still has its own result, and there is nothing to clean up after the block.
 */
import {ANONYMOUS_BODY} from './anonymous-functions.js';
import type {BlockUtilityLike, RuntimeThread, SerializedBlock} from './runtime-types.js';

export type Awaited = {readonly value: unknown} | {readonly error: string};

/** The scripts of the block, by their number for the VM. */
export const ON_RESULT = 1;
export const ON_FAILURE = 2;
const BRANCH_INPUTS: ReadonlySet<string> = new Set([ANONYMOUS_BODY, `${ANONYMOUS_BODY}2`]);

export const isBranchInput = (name: string): boolean => BRANCH_INPUTS.has(name);

/** `Thread.STATUS_RUNNING` and `Thread.STATUS_PROMISE_WAIT` of the VM. */
const RUNNING = 0;
const PROMISE_WAIT = 1;

/**
 * Gives the VM what makes it wait, and then run the script with the number that `branch` resolves to.
 *
 * Compiled code takes the promise of the number. The interpreter does not: it would go on after the first
 * block of the script, as it takes the promise for that of a command. So it gets a thenable that starts the
 * script itself, and tells the VM only when there is none, which then goes on after the block.
 */
export function waitForBranch(util: BlockUtilityLike, branch: Promise<number>): PromiseLike<number | undefined> {
  // The VM reuses `util` for the blocks of other threads.
  const {thread, sequencer} = util;
  if (!thread || thread.isCompiled || !sequencer) return branch;
  const running = thread.peekStack?.();
  const resume = (number: number, goOn: (value: undefined) => unknown): void => {
    // The script was stopped meanwhile.
    if (thread.status !== PROMISE_WAIT) return;
    const block = running ? thread.target?.blocks._blocks[running] : undefined;
    if (!block?.inputs?.[number === ON_RESULT ? ANONYMOUS_BODY : `${ANONYMOUS_BODY}${number}`]?.block) {
      goOn(undefined);
      return;
    }
    sequencer.stepToBranch(thread, number, false);
    thread.status = RUNNING;
  };
  return {
    then: (goOn: (value: undefined) => unknown) => branch.then((number) => resume(number, goOn))
  } as unknown as PromiseLike<undefined>;
}

/** What each script has awaited, by the block that did. */
export class AwaitedResults {
  private readonly byThread = new WeakMap<RuntimeThread, Map<string, Awaited>>();

  public constructor(
    private readonly isAwait: (opcode: string) => boolean,
    private readonly isAnonymousFunction: (opcode: string) => boolean
  ) {}

  public keep(thread: RuntimeThread, blockId: string, awaited: Awaited): void {
    const results = this.byThread.get(thread) ?? new Map<string, Awaited>();
    this.byThread.set(thread, results.set(blockId, awaited));
  }

  /**
   * Of the innermost `await` that the running block is inside. Undefined when there is none in its function:
   * a function without a name has that in what it captured.
   */
  public around(thread: RuntimeThread | undefined): Awaited | undefined {
    const blocks = thread?.target?.blocks._blocks;
    let id = thread?.peekStack?.();
    while (blocks && id) {
      const parentId: string | null | undefined = blocks[id]?.parent;
      const parent: SerializedBlock | undefined = parentId ? blocks[parentId] : undefined;
      // The parent of a block further down in a script is the block above it.
      if (!parent) return undefined;
      const inBranch = Object.entries(parent.inputs ?? {}).some(([name, input]) => isBranchInput(name) && input.block === id);
      if (inBranch && this.isAnonymousFunction(parent.opcode)) return undefined;
      if (inBranch && this.isAwait(parent.opcode)) return this.byThread.get(thread!)?.get(parent.id);
      id = parent.id;
    }
    return undefined;
  }
}
