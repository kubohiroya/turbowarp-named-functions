import type {RuntimeLike} from './runtime-types.js';

/**
 * Where an editor finds, on the VM's runtime, what is wrong with the blocks of any sprite, to list it for the
 * whole project. This extension draws its own icons on the blocks, so a reader does not mark them again.
 */
export const BLOCK_NOTES_PORT = Symbol.for('@kubohiroya/turbowarp-named-functions/block-notes/v1');

export interface BlockNote {
  blockId: string;
  /** Without the level, as a list shows that in its own way. May have several lines. */
  message: string;
  /** `problem` never does what it looks like; `caution` may be meant. */
  level: 'problem' | 'caution';
}

export interface BlockNotesPort {
  /** The notes on the blocks of this sprite or stage, as they are now. `locale` is a language tag, such as `ja`. */
  notes(targetId: string, locale: string): BlockNote[];
}

/** Offers the port on the runtime; the returned function withdraws it. */
export function offerBlockNotes(runtime: RuntimeLike, port: BlockNotesPort): () => void {
  const holder = runtime as unknown as Record<symbol, unknown>;
  holder[BLOCK_NOTES_PORT] = port;
  return () => {
    if (holder[BLOCK_NOTES_PORT] === port) delete holder[BLOCK_NOTES_PORT];
  };
}
