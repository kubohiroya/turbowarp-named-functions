import {execFile} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

/** Uses the module entry the way an installed package offers it: from the packed files, without this repository. */
const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const temporary = await mkdtemp(path.join(tmpdir(), 'named-functions-module-'));
try {
  const {stdout} = await run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', temporary], {cwd: root});
  const [packed] = JSON.parse(stdout) as {filename: string}[];
  if (!packed) throw new Error('npm pack must report a package');
  // The package has no runtime dependencies, so unpacking it is installing it.
  const installed = path.join(temporary, 'node_modules/@kubohiroya/turbowarp-named-functions');
  await mkdir(installed, {recursive: true});
  await run('tar', ['-xzf', path.join(temporary, packed.filename), '--strip-components=1', '-C', installed]);
  await writeFile(path.join(temporary, 'package.json'), JSON.stringify({private: true, type: 'module'}));
  await copyFile(path.join(root, 'tests/fixtures/bundle-module-consumer.mjs'), path.join(temporary, 'consumer.mjs'));
  await run(process.execPath, ['consumer.mjs'], {cwd: temporary});
  await writeFile(
    path.join(temporary, 'consumer.ts'),
    `import {createExtension, bundleModuleMetadata, type ScratchApi,
  type TurboWarpExtension, type ExtensionModuleMetadata} from '@kubohiroya/turbowarp-named-functions/bundle-module';
declare const host: ScratchApi;
const instance: TurboWarpExtension = createExtension(host);
const entry: ExtensionModuleMetadata = bundleModuleMetadata;
createExtension(host).dispose();
void [instance, entry];
// @ts-expect-error Module consumers do not get a global Scratch declaration.
void Scratch;
`
  );
  await run(
    process.execPath,
    [
      path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--module', 'NodeNext',
      '--moduleResolution', 'NodeNext', '--target', 'ES2020', '--lib', 'ES2022,DOM', 'consumer.ts'
    ],
    {cwd: temporary}
  );
  process.stdout.write('The packed bundle module works.\n');
} catch (error) {
  const {stdout, stderr} = error as {stdout?: string; stderr?: string};
  process.stderr.write(`${stdout ?? ''}${stderr ?? ''}`);
  throw error;
} finally {
  await rm(temporary, {recursive: true, force: true});
}
