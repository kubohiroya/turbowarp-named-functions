import type { CompilerParts } from './compiled-calls.js';
export interface TurboWarpExtension {
    getInfo(): Record<string, unknown>;
}
export interface ScratchTranslate {
    /** The language the editor shows, when the host tells it. */
    readonly language?: string;
    (text: string): string;
    (message: {
        default: string;
        description?: string;
    }, placeholders?: Record<string, string | number>): string;
}
export interface ScratchApi {
    extensions: {
        unsandboxed: boolean;
        register(extension: TurboWarpExtension): void;
        /** Only in a bundle made by sb3-toolchain: the opcode a block of this extension has in the project. */
        projectOpcode?(opcode: string): string;
    };
    vm?: {
        runtime?: unknown;
        on?(event: string, listener: () => void): unknown;
        off?(event: string, listener: () => void): unknown;
        /** Only the TurboWarp Plus VM: the modules it is made of. */
        getHostParts?(): {
            compiler?: CompilerParts;
        };
    };
    gui?: {
        /** Only in the editor: resolves with ScratchBlocks when it opens. */
        getBlockly?(): Promise<unknown>;
        /** Read where the forms are registered. */
        blockEditors?: unknown;
    };
    BlockType: Record<'COMMAND' | 'REPORTER' | 'BOOLEAN' | 'HAT' | 'LOOP' | 'XML', string> & {
        BUTTON?: string;
    };
    ArgumentType: Record<'STRING' | 'NUMBER' | 'BOOLEAN' | 'IMAGE', string>;
    Cast: {
        toString(value: unknown): string;
        toNumber(value: unknown): number;
        toBoolean(value: unknown): boolean;
    };
    translate: ScratchTranslate;
}
export interface ExtensionModuleMetadata {
    readonly formatVersion: 1;
    readonly id: string;
    readonly unsandboxed: 'required' | 'optional' | 'not-needed';
}
