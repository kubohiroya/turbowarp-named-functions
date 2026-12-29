import { type FunctionDefinition, type ResolvedFunction } from './function-registry.js';
import type { BlockUtilityLike, RuntimeTarget, SerializedBlock } from './runtime-types.js';
/** The input with the script of the function. */
export declare const ANONYMOUS_BODY = "SUBSTACK";
export declare const anonymousFunctionId: (name: string) => string | null;
/** What `$function` holds in the value of the function in this block. */
export declare const anonymousReferenceName: (blockId: string) => string;
/** The arguments of the block, typed as `x, y`. */
export declare function anonymousParameters(block: SerializedBlock, blocks: Record<string, SerializedBlock>): string[];
/** Throws when the arguments cannot be read. */
export declare function readAnonymousFunction(target: RuntimeTarget, block: SerializedBlock): FunctionDefinition;
/**
 * Finds the function by its value. Any sprite that was given the value can call it. It runs as the sprite
 * that holds the block, or as the caller when that is a clone of the same sprite.
 */
export declare function resolveAnonymousFunction(targets: readonly RuntimeTarget[], opcode: string, blockId: string, sprite: string | undefined, caller: RuntimeTarget | undefined): ResolvedFunction | undefined;
/**
 * The anonymous function block that is running. Compiled code puts the id of this very block on the stack.
 * The interpreter leaves the statement there, which may hold several of these blocks; its arguments
 * object, one per block, then tells them apart.
 */
export declare function runningAnonymousBlock(args: Record<string, unknown>, util: BlockUtilityLike | undefined, opcode: string): SerializedBlock | undefined;
