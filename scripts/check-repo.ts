// What only this extension needs. `turbowarp-extension-tools repo check` runs first and checks
// what the whole family shares.
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {promisify} from 'node:util';
import {
  API_MANIFEST,
  DISTRIBUTION_DESCRIPTOR,
  assertDistributionPackage,
  verifyExtensionDistribution
} from '@kubohiroya/turbowarp-extension-manifest/distribution';

const errors: string[] = [];

try {
  const {distribution} = await verifyExtensionDistribution(
    JSON.parse(await readFile(`dist/${DISTRIBUTION_DESCRIPTOR}`, 'utf8')),
    {
      bundle: await readFile('dist/turbowarp-named-functions.js'),
      api: await readFile(`dist/${API_MANIFEST}`)
    }
  );
  assertDistributionPackage(distribution, JSON.parse(await readFile('package.json', 'utf8')));
} catch (error) {
  errors.push(`dist/${DISTRIBUTION_DESCRIPTOR} must describe the built files: ${String(error)}`);
}

const {stdout} = await promisify(execFile)('npm', [
  'pack', '--dry-run', '--ignore-scripts', '--foreground-scripts=false', '--json'
]);
const [pack] = JSON.parse(stdout) as {files: {path: string}[]}[];
const files = new Set(pack?.files.map((file) => file.path));
for (const file of [DISTRIBUTION_DESCRIPTOR, API_MANIFEST]) {
  if (!files.has(`dist/${file}`)) errors.push(`npm pack must include dist/${file}`);
}

if (errors.length > 0) {
  throw new Error(`Repository policy check failed:\n- ${errors.join('\n- ')}`);
}
