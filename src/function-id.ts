/**
 * The unique id of a function that is made in the editor.
 *
 * The hat keeps it with the rest of what it defines, so the block is the definition. Whatever names such a function
 * names it by `id:name`: the id finds it, and the name is only for people to read when it is gone.
 */
export interface FunctionKey {
  id: string;
  name: string;
}

const KEY = /^([0-9a-f]{32}):(.*)$/su;

export const isFunctionId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{32}$/u.test(value);

export function newFunctionId(): string {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** How to name a function where one is called: by its id when it has one. */
export const functionKey = ({id, name}: {id?: string | undefined; name: string}): string => id === undefined ? name : `${id}:${name}`;

/** Null for a plain name. A name with a colon cannot be taken for one, as names without an id have none. */
export function readFunctionKey(text: string): FunctionKey | null {
  const found = KEY.exec(text);
  return found && {id: found[1]!, name: found[2]!};
}
