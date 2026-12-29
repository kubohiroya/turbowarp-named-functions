/** Shows texts on the blocks of the code area, with the warning icon that the block editor has. */

/** The part of ScratchBlocks this uses. */
interface BlocklyLike {
  getMainWorkspace?(): WorkspaceLike | null | undefined;
}
interface WorkspaceLike {
  getBlockById(id: string): BlockLike | null | undefined;
  isDragging?(): boolean;
  addChangeListener?(listener: () => void): unknown;
  removeChangeListener?(listener: () => void): void;
}
interface BlockLike {
  setWarningText?(text: string | null, id?: string): void;
  bumpNeighbours_?: () => void;
  warning?: IconLike | null;
}
interface IconLike {
  iconGroup_?: Element | null;
  isVisible(): boolean;
  setVisible(visible: boolean): void;
}

/** Keeps the warnings of this extension apart from those of others on the same block. */
const WARNING_ID = 'kubohiroyanamedfunctions';
const DELAY_MS = 100;

export interface BlockWarnings {
  /** Reads the warnings again soon. One edit can report several changes. */
  schedule(): void;
  dispose(): void;
}

/** `read` gives the texts for the sprite that is edited, by block id. */
export function showBlockWarnings(blockly: unknown, read: () => ReadonlyMap<string, string>): BlockWarnings {
  const workspace = () => (blockly as BlocklyLike | undefined)?.getMainWorkspace?.();
  /** The blocks themselves: the editor makes new ones when it shows another sprite. */
  let shown = new Map<BlockLike, string>();
  let listening: WorkspaceLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, DELAY_MS);
  };
  const refresh = () => {
    const main = workspace();
    if (!main) return;
    if (main !== listening) {
      listening?.removeChangeListener?.(schedule);
      main.addChangeListener?.(schedule);
      listening = main;
    }
    // The editor would put off a change during a drag, and make it in its own way.
    if (main.isDragging?.()) return schedule();
    const next = new Map<BlockLike, string>();
    for (const [id, text] of read()) {
      const block = main.getBlockById(id);
      if (block?.setWarningText) next.set(block, text);
    }
    for (const block of shown.keys()) if (!next.has(block)) setText(block, null);
    for (const [block, text] of next) if (shown.get(block) !== text) setText(block, text);
    shown = next;
  };

  schedule();
  return {
    schedule,
    dispose() {
      if (timer !== null) clearTimeout(timer);
      listening?.removeChangeListener?.(schedule);
      for (const block of shown.keys()) setText(block, null);
      shown.clear();
    }
  };
}

function setText(block: BlockLike, text: string | null): void {
  // The editor would push other scripts away from the wider block. That is an edit of the project, and can be undone.
  block.bumpNeighbours_ = () => undefined;
  try {
    const before = block.warning;
    block.setWarningText!(text, WARNING_ID);
    if (block.warning && block.warning !== before) openWithoutRunning(block.warning);
  } catch {
    // The block was deleted.
  } finally {
    delete block.bumpNeighbours_;
  }
}

/** A click on the icon is also a click on the block, which would run the script. */
function openWithoutRunning(icon: IconLike): void {
  const group = icon.iconGroup_;
  if (!group) return;
  for (const event of ['mousedown', 'pointerdown', 'touchstart']) group.addEventListener(event, (given) => given.stopPropagation());
  group.addEventListener('click', () => icon.setVisible(!icon.isVisible()));
}
