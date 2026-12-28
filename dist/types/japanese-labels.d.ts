/**
 * The Japanese labels, by opcode. They are chosen here rather than registered with
 * `Scratch.translate.setup`, which replaces every registered message: extensions bundled into one
 * share that function, and would erase each other's labels.
 */
export declare const japaneseLabels: Readonly<Record<string, string>>;
/** Menu texts whose saved value is separate, by their English text. */
export declare const japaneseMenuTexts: Readonly<Record<string, string>>;
/** Whether the editor shows Japanese. Read on every call, because the language can change. */
export declare function isJapanese(translate: {
    readonly language?: string;
}): boolean;
