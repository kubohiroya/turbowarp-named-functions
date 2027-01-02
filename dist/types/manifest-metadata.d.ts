/**
 * What the API manifest says for a compiler that turns a project into a server (`turbowarp-http-server`).
 * Only the build reads it, so it stays out of the extension. Leaving loops and error handling run on a server; functions do not yet.
 */
import type { ExtensionManifestBlockMetadata } from '@kubohiroya/turbowarp-extension-manifest';
export declare function manifestMetadata(blocks: readonly {
    opcode: string;
    blockType: string;
}[]): Record<string, ExtensionManifestBlockMetadata>;
