import {defineConfig} from 'vite';

/** The entry sb3-toolchain builds a module bundle from. This package has no runtime dependency to keep external. */
export default defineConfig({
  build: {
    target: 'es2020',
    minify: false,
    sourcemap: false,
    emptyOutDir: false,
    outDir: 'lib-module/src',
    lib: {
      entry: 'src/bundle-module.ts',
      formats: ['es'],
      fileName: () => 'bundle-module.js'
    }
  }
});
