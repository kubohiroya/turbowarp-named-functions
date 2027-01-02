/** What the palette shows, in order. Every other block is declared hidden, so that saved projects keep working. */
export interface PaletteSection {
    label: string;
    labelJa: string;
    opcodes: readonly string[];
    /** Shown after the button for more blocks is pressed. */
    more?: boolean;
}
/** Blocks for arrays and comparing. They leave this palette once an extension of their own offers them. */
export declare const ITEM_BLOCKS: readonly ["mapList", "filterList", "reduceList", "forEachItem", "currentItem", "currentItemNumber", "arrayWithFunction", "arrayTest", "arrayReduce", "arrayForEach", "arrayPlain", "arrayWithValue", "arrayIncludes", "arraySlice", "arraySplice", "arrayReplace", "arraySearchFrom", "arrayFill", "arrayCopyWithin", "arrayFromValue", "arrayIsArray", "listAsArray", "shallowEquals", "deepEquals", "equalsWithFunction"];
export declare const PALETTE: readonly PaletteSection[];
