import {defineConfig} from 'vite';
import {extensionManifestPlugin} from '@kubohiroya/turbowarp-extension-manifest';
import {turboWarpExtension} from '@kubohiroya/vite-plugin-turbowarp-extension';
import definitions from './src/block-definitions.json' with {type: 'json'};
import {extensionConfig} from './src/config.js';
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

export default defineConfig({
  plugins: [
    turboWarpExtension({
      id: extensionConfig.id,
      name: extensionConfig.name,
      description: extensionConfig.description,
      author: extensionConfig.author,
      license: extensionConfig.license,
      header,
      fileName: `${extensionConfig.slug}.js`
    }),
    extensionManifestPlugin({
      id: extensionConfig.id,
      definitions
    })
  ]
});
