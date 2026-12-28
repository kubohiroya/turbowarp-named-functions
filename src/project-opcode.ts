import type {ScratchApi} from './runtime-api.js';

/**
 * The opcode a block of this extension has in the project. It differs from the one declared here when
 * the extension is bundled with others into one: sb3-toolchain then renames the blocks and offers
 * `projectOpcode`. Use it to find or compare saved blocks. `getInfo()` and the registration of block
 * editors keep the declared opcode, which the bundle renames itself.
 */
export function projectOpcode(opcode: string, scratch: ScratchApi): string {
  return scratch.extensions?.projectOpcode?.(opcode) ?? opcode;
}
