/**
 * The id by which the value of a function without a name finds its block again.
 *
 * It is not the id of the block: saving a project gives its blocks new, short ids, so a value from before would
 * find nothing, or, after an edit, another function. The block keeps this id in its mutation, which the VM saves
 * and editors do not show.
 *
 * - The id is made from the block and the blocks in it. So a project that was saved without ids gives the same
 *   ones each time it is opened, and values kept outside the project still find their functions.
 * - Editors leave the mutation out when they copy a block, so the copy gets an id of its own. Copies made by
 *   the VM have it, and the later one in the sprite gets another.
 * - Editors also leave it out when deleting a block is undone. The block then gets its id back.
 */
import type {RuntimeTarget, SerializedBlock} from './runtime-types.js';

type Container = RuntimeTarget['blocks'];

/** Attributes of mutations are kept in lower case. */
const ATTRIBUTE = 'functionid';
const ID = /^[0-9a-f]{16}$/u;

interface Known {
  /** Blocks by the id of their function. */
  blocks: Map<string, string>;
  ids: Map<string, string>;
}

/** Clones share the blocks of their sprite, and so this. */
const known = new WeakMap<Container, Known>();

function knownOf(container: Container): Known {
  let found = known.get(container);
  if (!found) known.set(container, found = {blocks: new Map(), ids: new Map()});
  return found;
}

const readId = ({mutation}: SerializedBlock): string | undefined => {
  const id = (mutation as Record<string, unknown> | null | undefined)?.[ATTRIBUTE];
  return typeof id === 'string' && ID.test(id) ? id : undefined;
};

const blockOf = ({_blocks}: Container, id: string | undefined): SerializedBlock | undefined =>
  id !== undefined && Object.hasOwn(_blocks, id) ? _blocks[id] : undefined;

/** The id of the function in this block. A block without one, or with that of another block, is given one. */
export function anonymousFunctionIdOf(block: SerializedBlock, container: Container): string {
  const {blocks, ids} = knownOf(container);
  const saved = readId(block);
  let id = saved ?? ids.get(block.id) ?? digest(block, container, 0);
  for (let attempt = 1; isTaken(id); attempt++) id = digest(block, container, attempt);
  blocks.set(id, block.id);
  ids.set(block.id, id);
  if (id !== saved) {
    const mutation = typeof block.mutation === 'object' && block.mutation !== null ? block.mutation : {tagName: 'mutation', children: []};
    block.mutation = {...mutation, [ATTRIBUTE]: id};
  }
  return id;

  function isTaken(wanted: string): boolean {
    const holder = blocks.get(wanted);
    if (holder === undefined || holder === block.id) return false;
    const other = blockOf(container, holder);
    return other !== undefined && readId(other) === wanted;
  }
}

/** Gives every function without a name its id, so that the project is saved with them. */
export function identifyAnonymousFunctions(targets: readonly RuntimeTarget[], opcode: string): void {
  for (const {isOriginal, blocks} of targets) {
    if (isOriginal === false) continue;
    for (const block of Object.values(blocks._blocks)) {
      if (block.opcode === opcode) anonymousFunctionIdOf(block, blocks);
    }
  }
}

export function findAnonymousFunction(id: string, container: Container, opcode: string): SerializedBlock | undefined {
  const isIt = (block: SerializedBlock | undefined): block is SerializedBlock =>
    block?.opcode === opcode && anonymousFunctionIdOf(block, container) === id;
  const last = blockOf(container, knownOf(container).blocks.get(id));
  return isIt(last) ? last : Object.values(container._blocks).find(isIt);
}

/** Two hashes of 32 bits. This tells functions apart, it does not protect anything. */
function digest(block: SerializedBlock, container: Container, attempt: number): string {
  const text = JSON.stringify([attempt, block.id, content(block, container)]);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [a, b].map((part) => (part >>> 0).toString(16).padStart(8, '0')).join('');
}

/** What the block and those in it say, without their ids. */
function content(block: SerializedBlock, container: Container): unknown {
  const inside = (id: string | null | undefined): unknown[] => {
    const stack: unknown[] = [];
    for (let at = blockOf(container, id ?? undefined); at; at = blockOf(container, at.next ?? undefined)) stack.push(content(at, container));
    return stack;
  };
  return [
    block.opcode,
    Object.entries(block.fields ?? {}).map(([name, {value}]) => [name, value]),
    Object.entries(block.inputs ?? {}).map(([name, input]) => [name, inside(input.block)])
  ];
}
