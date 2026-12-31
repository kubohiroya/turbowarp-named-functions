import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFINE_FUNCTION_OPCODE, NAMED_ARGUMENT_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import {FUNCTION_CALLS_PORT, type FunctionCallsPort} from '../src/function-calls-port.js';
import type {SerializedBlock} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions, type FunctionHatSpec} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
const SCHEMA = JSON.stringify({type: 'object', properties: {a: {type: 'number'}}, required: ['a']});
let runtime: FakeRuntime;
let extension: NamedFunctionsExtension;
const port = () => (runtime as unknown as Record<symbol, FunctionCallsPort | undefined>)[FUNCTION_CALLS_PORT]!;

function sprite(name: string, specs: FunctionHatSpec[]) {
  const target = targetWithFunctions(DEFINE_FUNCTION_OPCODE, specs.map((spec) => ({exportAs: 'none' as const, ...spec})), name);
  target.id = name;
  return target;
}

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    extensions: {}, translate: (text: string) => text, Cast: {toString: String},
    BlockType: {}, ArgumentType: {}
  });
  runtime = new FakeRuntime();
  runtime.targets = [
    sprite('Cat', [{name: 'own', scope: 'sprite', schema: SCHEMA, returns: '{"type":"number"}'}]),
    sprite('Dog', [{name: 'all', scope: 'global', schema: SCHEMA}])
  ];
  extension = new NamedFunctionsExtension({runtime});
});
afterEach(() => vi.unstubAllGlobals());

describe('the function calls port', () => {
  it('finds what a sprite can call and where its script is', () => {
    const own = port().resolve('own', 'Cat')!;
    expect(own).toMatchObject({name: 'own', targetId: 'Cat', parameters: JSON.parse(SCHEMA), returns: {type: 'number'}});
    expect(runtime.targets[0]!.blocks._blocks[own.blockId]?.opcode).toBe(DEFINE_FUNCTION_OPCODE);
    expect(port().resolve('{"$function":"own","sprite":"Cat"}', 'Cat')?.blockId).toBe(own.blockId);
    expect(port().resolve('all', 'Cat')).toMatchObject({targetId: 'Dog'});
    expect(port().resolve('own', 'Dog')).toBeUndefined();
    expect(port().resolve('own', 'gone')).toBeUndefined();
  });

  it('calls a function of the sprite although no script of it runs', async () => {
    const result = port().call('own', {a: 1}, 'Cat');
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own');
    expect(extension.defineFunction({NAME: 'own'}, {thread})).toBe(true);
    extension.returnValue({VALUE: '7'}, {thread});
    await expect(result).resolves.toBe(7);
    await expect(port().call('own', {a: 1}, 'Dog')).rejects.toThrow('belongs to Cat');
    await expect(port().call('own', {}, 'Cat')).rejects.toThrow('$.a is required');
    await expect(port().call('own', {a: 1}, 'gone')).rejects.toThrow('gone');
  });

  it('tells which thread runs the function, before its first block', async () => {
    const onThread = vi.fn((thread: object) => {
      // The arguments are there already, and nothing has run.
      expect(extension.functionArgument({PATH: 'a'}, {thread: thread as never})).toBe(1);
    });
    const result = port().call('own', {a: 1}, 'Cat', {onThread});
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own');
    expect(onThread.mock.calls).toEqual([[thread]]);
    extension.returnValue({VALUE: '7'}, {thread});
    await expect(result).resolves.toBe(7);
    await expect(port().call('own', {}, 'Cat', {onThread})).rejects.toThrow('$.a is required');
    expect(onThread).toHaveBeenCalledTimes(1);
  });

  it('lets the await blocks take a promise made elsewhere', async () => {
    let finish!: (value: unknown) => void;
    const PROMISE = JSON.stringify(port().adopt(new Promise((resolve) => { finish = resolve; })));
    expect(extension.isSettled({PROMISE})).toBe(false);
    finish([1, 2]);
    await expect(extension.awaitResult({PROMISE})).resolves.toBe('[1,2]');
    expect(extension.isSettled({PROMISE})).toBe(true);
    const failed = JSON.stringify(port().adopt(Promise.reject(new Error('no'))));
    await expect(extension.awaitResult({PROMISE: failed})).resolves.toBe('');
    expect(extension.lastError()).toBe('no');
  });

  it('tells which argument a saved block reports', () => {
    const blocks: Record<string, SerializedBlock> = {
      text: {id: 'text', opcode: 'text', fields: {TEXT: {value: ' a '}}},
      part: {id: 'part', opcode: 'text', fields: {TEXT: {value: 'a.0'}}},
      none: {id: 'none', opcode: 'text', fields: {TEXT: {value: ''}}}
    };
    const reads = (input: string, over = input): SerializedBlock =>
      ({id: 'x', opcode: `${ID}_functionArgument`, inputs: {PATH: {block: over, shadow: input}}});
    expect(port().argumentName(reads('text'), blocks)).toBe('a');
    expect(port().argumentName(reads('part'), blocks)).toBeUndefined();
    expect(port().argumentName(reads('none'), blocks)).toBeUndefined();
    expect(port().argumentName(reads('text', 'computed'), blocks)).toBeUndefined();
    expect(port().argumentName({id: 'y', opcode: NAMED_ARGUMENT_OPCODE, mutation: {blockInfo: {argumentName: 'b'}}}, blocks)).toBe('b');
    expect(port().argumentName({id: 'z', opcode: 'operator_add'}, blocks)).toBeUndefined();
    expect(port().returnOpcode).toBe(`${ID}_returnValue`);
  });
});
