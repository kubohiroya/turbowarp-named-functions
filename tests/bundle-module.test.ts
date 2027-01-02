import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createExtension, bundleModuleMetadata, type ScratchApi} from '../src/bundle-module.js';
import {
  CALL_WITH_INPUTS_OPCODE, DEFINE_FUNCTION_OPCODE, DEFINE_WITH_ARGUMENTS_OPCODE, NAMED_ARGUMENT_OPCODE
} from '../src/extension.js';
import {CALL_BLOCKS_PORT, type CallBlocksPort} from '../src/call-block-port.js';
import {DEFINITION_BLOCKS_PORT, type DefinitionBlocksPort} from '../src/definition-block-port.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';

const inBundle = (opcode: string) => opcode.replace('kubohiroyanamedfunctions_', 'bundle_kubohiroyanamedfunctions__');

/** What a bundle gives one member. `label` shows which host a text came from. */
function makeHost(label: string, language?: string) {
  const runtime = new FakeRuntime();
  const listeners = new Map<string, number>();
  const on = runtime.on.bind(runtime);
  const off = runtime.off.bind(runtime);
  runtime.on = (event, listener) => {
    listeners.set(event, (listeners.get(event) ?? 0) + 1);
    on(event, listener);
  };
  runtime.off = (event, listener) => {
    listeners.set(event, (listeners.get(event) ?? 0) - 1);
    off(event, listener);
  };
  const removers: ReturnType<typeof vi.fn>[] = [];
  const registerEditor = vi.fn(() => {
    const remove = vi.fn();
    removers.push(remove);
    return remove;
  });
  const register = vi.fn();
  const scratch = {
    extensions: {unsandboxed: true, register, projectOpcode: inBundle},
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {
      toString: (value: unknown) => String(value),
      toNumber: (value: unknown) => Number(value),
      toBoolean: (value: unknown) => Boolean(value)
    },
    translate: Object.assign(
      (message: string | {default: string}) => label + (typeof message === 'string' ? message : message.default),
      language ? {language} : {}
    ),
    gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: registerEditor, registerSchemaBundle: registerEditor}},
    vm: {runtime}
  } satisfies ScratchApi & {gui: unknown};
  return {scratch, runtime, listeners, removers, register, registerEditor};
}

beforeEach(() => {
  // In a bundle, the page's `Scratch` is not the one this member may use.
  vi.stubGlobal('Scratch', undefined);
  Object.defineProperty(globalThis, 'Scratch', {
    configurable: true,
    get() {
      throw new Error('The page global was read.');
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the bundle module', () => {
  it('describes itself without creating anything', () => {
    expect(bundleModuleMetadata).toEqual({formatVersion: 1, id: 'kubohiroyanamedfunctions', unsandboxed: 'required'});
    expect(Object.isFrozen(bundleModuleMetadata)).toBe(true);
  });

  it('registers the editors once for each project, also after a change of language', () => {
    const host = makeHost('a:', 'en');
    const extension = createExtension(host.scratch);
    const registered = () => host.registerEditor.mock.calls.length - host.removers.reduce((sum, remove) => sum + remove.mock.calls.length, 0);
    const count = registered();
    expect(count).toBeGreaterThan(0);
    host.runtime.emit('RUNTIME_DISPOSED');
    expect(registered()).toBe(0);
    host.runtime.emit('PROJECT_LOADED');
    expect(registered()).toBe(count);
    Object.assign(host.scratch.translate, {language: 'ja'});
    extension.getInfo();
    expect(registered()).toBe(count);
    extension.dispose();
    expect(registered()).toBe(0);
  });

  it('uses only the host it was given, and leaves the registration to the caller', () => {
    const first = makeHost('a:');
    const second = makeHost('b:', 'ja');
    const a = createExtension(first.scratch);
    const b = createExtension(second.scratch);
    expect(first.register).not.toHaveBeenCalled();
    expect(String(a.getInfo().name)).toMatch(/^a:/u);
    expect(String(b.getInfo().name)).toMatch(/^b:/u);
    expect(a.functionMenu()).toEqual([{text: 'a:(no functions)', value: ''}]);
    expect(b.functionMenu()).toEqual([{text: '（関数がありません）', value: ''}]);
    a.dispose();
    b.dispose();
  });

  it('finds blocks and offers its ports under the opcodes of the bundle', () => {
    const {scratch, runtime} = makeHost('');
    const extension = createExtension(scratch);
    const definition = [{name: 'add', schema: '{"type":"object","properties":{"yes":{"type":"boolean"}}}'}];
    runtime.targets = [targetWithFunctions(DEFINE_FUNCTION_OPCODE, definition)];
    expect(extension.isDefined({NAME: 'add'})).toBe(false);
    runtime.targets = [targetWithFunctions(inBundle(DEFINE_FUNCTION_OPCODE), definition)];
    expect(extension.isDefined({NAME: 'add'})).toBe(true);
    const ports = runtime as unknown as {[CALL_BLOCKS_PORT]: CallBlocksPort; [DEFINITION_BLOCKS_PORT]: DefinitionBlocksPort};
    expect(ports[CALL_BLOCKS_PORT].opcode).toBe(inBundle(CALL_WITH_INPUTS_OPCODE));
    expect(ports[DEFINITION_BLOCKS_PORT].hatOpcode).toBe(inBundle(DEFINE_WITH_ARGUMENTS_OPCODE));
    expect(ports[DEFINITION_BLOCKS_PORT].argumentOpcode).toBe(inBundle(NAMED_ARGUMENT_OPCODE));
    extension.dispose();
  });

  it('converts the inputs of a call with the host it was given', async () => {
    const {scratch, runtime} = makeHost('');
    const extension = createExtension(scratch);
    runtime.targets = [
      targetWithFunctions(inBundle(DEFINE_FUNCTION_OPCODE), [{name: 'add', schema: '{"type":"object"}'}])
    ];
    const toBoolean = vi.spyOn(scratch.Cast, 'toBoolean');
    const namedFunction = {
      name: 'add',
      parameters: [{input: 'ARG1', name: 'yes', type: 'boolean'}, {input: 'ARG2', name: 'text', type: 'string'}]
    };
    void extension.callFunctionWithInputs({ARG1: 1, ARG2: 2, mutation: {blockInfo: {namedFunction}}});
    expect(toBoolean).toHaveBeenCalledWith(1);
    extension.dispose();
  });

  it('removes every listener and editor once, however often it is disposed', () => {
    const {scratch, listeners, removers} = makeHost('');
    const extension = createExtension(scratch);
    expect(removers.length).toBeGreaterThan(0);
    expect([...listeners.values()].some((count) => count > 0)).toBe(true);
    extension.dispose();
    const left = [...listeners].filter(([, count]) => count > 0);
    expect(left).toEqual([]);
    extension.dispose();
    for (const remove of removers) expect(remove).toHaveBeenCalledOnce();
  });

  it('says what is missing when the host has no runtime', () => {
    const {scratch} = makeHost('');
    expect(() => createExtension({...scratch, vm: {}})).toThrow('requires access to the TurboWarp VM runtime');
  });
});
