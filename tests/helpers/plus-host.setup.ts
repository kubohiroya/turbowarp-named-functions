// Makes the VM of SCRATCH_VM_PATH the one of TurboWarp Plus. Plus Editor adds the thread execution port to the VM
// with `installHostServices` of `@kubohiroya/turbowarp-extension-loader`; scratch-vm alone does not have it. With
// EXTENSION_LOADER_PATH, the folder of that package, every VM that the tests create gets the port the same way.
import {createRequire} from 'node:module';
import path from 'node:path';

const loaderPath = process.env.EXTENSION_LOADER_PATH;
if (loaderPath) {
  const vmPath = process.env.SCRATCH_VM_PATH;
  if (!vmPath) throw new Error('EXTENSION_LOADER_PATH needs SCRATCH_VM_PATH.');
  const require = createRequire(import.meta.url);
  const Original = require(vmPath) as new () => object;
  const loaded = require.cache[require.resolve(vmPath)]!;
  const installed = Symbol.for('kubohiroya.turbowarp-named-functions.tests.plus-host');
  // Test files that share a process share the module too.
  if (!(installed in Original)) {
    const {installHostServices} = require(path.resolve(loaderPath, 'dist/scratch-vm/runtime.js')) as {installHostServices(vm: object): void};
    loaded.exports = class extends Original {
      public static readonly [installed] = true;
      public constructor() {
        super();
        installHostServices(this);
      }
    };
  }
}
