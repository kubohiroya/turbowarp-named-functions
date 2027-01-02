import {
  createExtensionManifest,
  serializeExtensionManifest
} from '@kubohiroya/turbowarp-extension-manifest';
import {describe, expect, it} from 'vitest';
import definitions from '../src/block-definitions.json';
import {extensionConfig} from '../src/config.js';
import {manifestMetadata} from '../src/manifest-metadata.js';

describe('extension API manifest', () => {
  it('serializes the canonical block definitions deterministically', () => {
    const first = serializeExtensionManifest(extensionConfig.id, definitions);
    const second = serializeExtensionManifest(extensionConfig.id, structuredClone(definitions));
    const manifest = createExtensionManifest(extensionConfig.id, definitions);

    expect(first).toBe(second);
    expect(first).toBe(`${JSON.stringify(manifest, null, 2)}\n`);
    expect(manifest.id).toBe(extensionConfig.id);
    expect(manifest.blocks).toHaveLength(definitions.blocks.length);
    expect(manifest.blocks.map((block) => block.opcode)).toEqual(
      definitions.blocks.map((block) => block.opcode).sort()
    );
  });

  it('offers a server the blocks about loops and errors, and no other', () => {
    const manifest = createExtensionManifest(extensionConfig.id, definitions, {formatVersion: 2, blockMetadata: manifestMetadata(definitions.blocks)});
    expect(manifest.blocks.filter(({server}) => server?.supported).map(({opcode, server}) => [opcode, server?.irOperation])).toEqual([
      ['breakLoop', 'namedFunctions.break'], ['caughtError', 'namedFunctions.caughtError'],
      ['continueLoop', 'namedFunctions.continue'], ['throwError', 'namedFunctions.throw'], ['tryCatch', 'namedFunctions.try']
    ]);
  });

  it('declares every menu a block argument references', () => {
    const manifest = createExtensionManifest(extensionConfig.id, definitions);
    const declared = new Set(manifest.menus.map((menu) => menu.id));
    const referenced = manifest.blocks.flatMap((block) =>
      block.arguments.flatMap((argument) => (argument.menu === undefined ? [] : [argument.menu]))
    );

    expect([...new Set(referenced)].filter((menu) => !declared.has(menu))).toEqual([]);
  });
});
