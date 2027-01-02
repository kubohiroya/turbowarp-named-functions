/**
 * What the API manifest says for a compiler that turns a project into a server (`turbowarp-http-server`).
 * Only the build reads it, so it stays out of the extension. Leaving loops and error handling run on a server; functions do not yet.
 */
import type {ExtensionManifestBlockMetadata} from '@kubohiroya/turbowarp-extension-manifest';

const SERVER_OPERATIONS: Readonly<Record<string, Pick<ExtensionManifestBlockMetadata, 'effect'> & {irOperation: string}>> = {
  breakLoop: {irOperation: 'namedFunctions.break', effect: 'control'},
  continueLoop: {irOperation: 'namedFunctions.continue', effect: 'control'},
  tryCatch: {irOperation: 'namedFunctions.try', effect: 'control'},
  throwError: {irOperation: 'namedFunctions.throw', effect: 'control'},
  caughtError: {irOperation: 'namedFunctions.caughtError', effect: 'pure'}
};

export function manifestMetadata(blocks: readonly {opcode: string; blockType: string}[]): Record<string, ExtensionManifestBlockMetadata> {
  return Object.fromEntries(blocks.map(({opcode, blockType}) => {
    const operation = SERVER_OPERATIONS[opcode];
    return [opcode, {
      resultType: blockType === 'BOOLEAN' ? 'boolean' : blockType === 'REPORTER' ? 'string' : 'void',
      // Of a block that no server runs, nothing is promised.
      effect: operation?.effect ?? 'state',
      immutable: operation !== undefined,
      errors: [],
      server: operation ? {supported: true, irOperation: operation.irOperation} : {supported: false}
    }];
  }));
}
