import assert from 'node:assert/strict';

for (const name of ['Scratch', 'window', 'document']) {
  Object.defineProperty(globalThis, name, {get() {throw new Error(`Unexpected global: ${name}`);}});
}
const {bundleModuleMetadata, createExtension} = await import('@kubohiroya/turbowarp-named-functions/bundle-module');
assert.deepEqual({...bundleModuleMetadata}, {formatVersion: 1, id: 'kubohiroyanamedfunctions', unsandboxed: 'required'});
const same = new Proxy({}, {get: (_target, key) => key});
const extension = createExtension({
  extensions: {unsandboxed: true, register() {throw new Error('The caller registers the extension.');}},
  BlockType: same,
  ArgumentType: same,
  Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
  translate: (text) => text,
  vm: {runtime: {targets: [], threads: [], on() {}, off() {}, startHats: () => []}}
});
assert.equal(extension.getInfo().id, 'kubohiroyanamedfunctions');
extension.dispose();
