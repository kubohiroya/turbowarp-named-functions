import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {defineConfig, type Plugin} from 'vite';
import {extensionManifestPlugin} from '@kubohiroya/turbowarp-extension-manifest';
import {API_MANIFEST, DISTRIBUTION_DESCRIPTOR, createExtensionDistribution} from '@kubohiroya/turbowarp-extension-manifest/distribution';
import {turboWarpExtension} from '@kubohiroya/vite-plugin-turbowarp-extension';
import definitions from './src/block-definitions.json' with {type: 'json'};
import {extensionConfig} from './src/config.js';
import {manifestMetadata} from './src/manifest-metadata.js';
import packageJson from './package.json' with {type: 'json'};

/** A project can hold the code itself, with no address. Then only this header tells an editor the version, and where a newer one is. */
const header = ({name, id, description, author, license}: Record<'name' | 'id' | 'description' | 'author' | 'license', string>) => [
  `Name: ${name}`,
  `ID: ${id}`,
  `Description: ${description}`,
  `By: ${author}`,
  `License: ${license}`,
  `Version: ${packageJson.version}`,
  `Package: ${packageJson.name}`,
  `Repository: https://github.com/kubohiroya/${extensionConfig.slug}`
].map((line) => `// ${line}`).join('\n');

const bundleFile = `${extensionConfig.slug}.js`;

/**
 * An editor that moves a project to another version checks the npm package against this file first,
 * and refuses a package without it. It holds the hashes of the finished files, so it is written last.
 */
const distributionDescriptor = (): Plugin => ({
  name: 'extension-distribution-descriptor',
  apply: 'build',
  writeBundle: {
    order: 'post',
    sequential: true,
    async handler({dir}, written) {
      if (dir === undefined) throw new Error('Missing extension output directory');
      const bytes = (file: string) => {
        const entry = written[file];
        if (!entry) throw new Error(`Missing distribution file ${file}`);
        return Buffer.from(entry.type === 'chunk' ? entry.code : entry.source);
      };
      const descriptor = await createExtensionDistribution(
        packageJson, extensionConfig, {file: bundleFile, bytes: bytes(bundleFile)}, bytes(API_MANIFEST)
      );
      await writeFile(path.join(dir, DISTRIBUTION_DESCRIPTOR), `${JSON.stringify(descriptor)}\n`);
    }
  }
});

export default defineConfig({
  plugins: [
    turboWarpExtension({
      id: extensionConfig.id,
      name: extensionConfig.name,
      description: extensionConfig.description,
      author: extensionConfig.author,
      license: extensionConfig.license,
      header,
      fileName: bundleFile
    }),
    extensionManifestPlugin({
      id: extensionConfig.id,
      definitions,
      formatVersion: 2,
      blockMetadata: manifestMetadata(definitions.blocks)
    }),
    distributionDescriptor()
  ]
});
