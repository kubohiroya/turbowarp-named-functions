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
    const result = port().callResult('own', {a: 1}, 'Cat');
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own');
    expect(extension.defineFunction({NAME: 'own'}, {thread})).toBe(true);
    extension.returnValue({VALUE: '7'}, {thread});
    await expect(result).resolves.toEqual({ok: true, value: 7});
    const message = async (args: object, targetId: string) => {
      const failed = await port().callResult('own', args, targetId);
      return failed.ok ? '' : failed.message;
    };
    await expect(message({a: 1}, 'Dog')).resolves.toContain('belongs to Cat');
    await expect(message({}, 'Cat')).resolves.toContain('$.a is required');
    await expect(message({a: 1}, 'gone')).resolves.toContain('gone');
  });

  it('tells which thread runs the function, before its first block', async () => {
    const onThread = vi.fn((thread: object) => {
      // The arguments are there already, and nothing has run.
      expect(extension.functionArgument({PATH: 'a'}, {thread: thread as never})).toBe(1);
    });
    const result = port().callResult('own', {a: 1}, 'Cat', {onThread});
    const thread = runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own');
    expect(onThread.mock.calls).toEqual([[thread]]);
    extension.returnValue({VALUE: '7'}, {thread});
    await expect(result).resolves.toEqual({ok: true, value: 7});
    await expect(port().callResult('own', {}, 'Cat', {onThread})).resolves.toMatchObject({code: 'INVALID_ARGUMENTS'});
    expect(onThread).toHaveBeenCalledTimes(1);
  });

  it('tells by a code why a call has no result', async () => {
    const ask = (callee: unknown, args: unknown, targetId: string) => port().callResult(callee as string, args, targetId);
    const failed = (code: string) => ({ok: false, code, message: expect.any(String) as unknown});
    runtime.targets.push(
      sprite('Bird', [{name: 'own', scope: 'sprite', schema: SCHEMA}])
    );
    runtime.emit('PROJECT_CHANGED');
    await expect(ask('own', {a: 1}, 'gone')).resolves.toEqual(failed('NO_TARGET'));
    await expect(ask('own', {a: 1}, 'Dog')).resolves.toEqual(failed('OUT_OF_SCOPE'));
    await expect(ask({$function: 'own', sprite: 'Cat'}, {a: 1}, 'Dog')).resolves.toEqual(failed('OUT_OF_SCOPE'));
    // Another sprite's function of the same name is not the one that is meant.
    await expect(ask({$function: 'own', sprite: 'Cow'}, {a: 1}, 'Cat')).resolves.toEqual(failed('NOT_FOUND'));
    for (const callee of ['none', '', null, 5, {}, '{"$function":', {$function: 'id:none'}]) {
      await expect(ask(callee, {a: 1}, 'Cat')).resolves.toEqual(failed('NOT_FOUND'));
    }
    for (const args of [{}, {a: 'x'}, null, []]) await expect(ask('own', args, 'Cat')).resolves.toEqual(failed('INVALID_ARGUMENTS'));

    const settled = async (value: string) => {
      const result = ask({$function: 'own', sprite: 'Cat'}, [1], 'Cat');
      extension.returnValue({VALUE: value}, {thread: runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own')});
      return result;
    };
    await expect(settled('7')).resolves.toEqual({ok: true, value: 7});
    await expect(settled('seven')).resolves.toEqual(failed('INVALID_RETURN'));
  });

  it('stops only the call whose signal is aborted, and takes its signal once', async () => {
    const stopped: unknown[] = [];
    Object.assign(runtime, {_stopThread: (thread: object) => stopped.push(Object.assign(thread, {isKilled: true}))});
    const [first, second] = [new AbortController(), new AbortController()];
    const results = [first, second].map(({signal}) => port().callResult('own', {a: 1}, 'Cat', {signal}));
    const threads = [0, 1].map(() => runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own'));
    first.abort();
    await expect(results[0]).resolves.toMatchObject({ok: false, code: 'CANCELLED'});
    expect(stopped).toEqual([threads[0]]);
    extension.returnValue({VALUE: '7'}, {thread: threads[1]!});
    await expect(results[1]).resolves.toEqual({ok: true, value: 7});
    second.abort();
    expect(stopped).toHaveLength(1);
    await expect(port().callResult('own', {a: 1}, 'Cat', {signal: first.signal})).resolves.toMatchObject({ok: false, code: 'CANCELLED'});
    expect(() => runtime.startedThread(DEFINE_FUNCTION_OPCODE, 'own')).toThrow('No call started');
  });

  it('says that a call was stopped, and not that its sprite is gone, when both are true', async () => {
    const control = new AbortController();
    control.abort();
    await expect(port().callResult('own', {a: 1}, 'gone', {signal: control.signal})).resolves.toMatchObject({ok: false, code: 'CANCELLED'});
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
