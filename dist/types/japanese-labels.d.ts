/**
 * The Japanese labels, by opcode. They are chosen here rather than registered with
 * `Scratch.translate.setup`, which replaces every registered message: extensions bundled into one
 * share that function, and would erase each other's labels.
 */
export declare const japaneseLabels: Readonly<Record<string, string>>;
/** Menu texts whose saved value is separate, by their English text. */
export declare const japaneseMenuTexts: Readonly<Record<string, string>>;
/** The inputs of the definition form, named as in the label of `define function`. */
export declare const japaneseInputLabels: Readonly<Record<string, string>>;
/** The block shows the saved EXPORT values themselves, so the form keeps them next to the Japanese. */
export declare const japaneseExportLabels: Readonly<Record<string, string>>;
/** Whether the editor shows Japanese. Read on every call, because the language can change. */
export declare function isJapanese(translate: {
    readonly language?: string;
} | undefined): boolean;
