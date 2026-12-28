import type { FunctionDefinition } from './function-registry.js';
import type { BlockUtilityLike } from './runtime-types.js';
export interface ArgumentShape {
    /** Key in the arguments object. Not a path: a dot in it is part of the name. */
    name: string;
    /** A Boolean argument is a hexagonal block, which fits the condition of an `if`. */
    boolean: boolean;
}
/** The arguments of these functions, each name and shape once, in the order of the definitions. */
export declare function argumentShapesOf(definitions: readonly Pick<FunctionDefinition, 'parameters'>[]): ArgumentShape[];
export declare function argumentBlockText(shape: ArgumentShape): string;
/** Reads which argument the running block reports, or null when the block does not say. */
export declare function readArgumentShape(args: Record<string, unknown>, util: BlockUtilityLike | undefined): ArgumentShape | null;
/** The value of an argument for a Scratch block. One that the caller left out is empty, or false. */
export declare function argumentValue(shape: ArgumentShape, args: unknown): string | number | boolean;
