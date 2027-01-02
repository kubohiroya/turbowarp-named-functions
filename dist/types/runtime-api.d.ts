import type { ExtensionHost } from '@kubohiroya/turbowarp-runtime-adapter/extension';
import type { CompilerParts } from './compiled-calls.js';
export type { ExtensionModuleMetadata, ScratchTranslate, TurboWarpExtension } from '@kubohiroya/turbowarp-runtime-adapter/extension';
export interface ScratchApi extends ExtensionHost<'LOOP' | 'CONDITIONAL' | 'XML', 'IMAGE'> {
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
}
