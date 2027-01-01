import {describe, expect, it, vi} from 'vitest';
import {captureScopes, CLOSURES_PORT, offerClosures, readScopes, SCOPES_PORT, type ScopesPort} from '../src/closures-port.js';
import {ANONYMOUS_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import {readFunctionRef} from '../src/function-reference.js';
import type {RuntimeTarget, RuntimeThread} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

const offer = (runtime: FakeRuntime, values: Record<string, unknown>) => {
  const asked: unknown[] = [];
  const port: ScopesPort = {
    capture: (...given) => {
      asked.push(given);
      return values;
    }
  };
  Object.assign(runtime, {[SCOPES_PORT]: port});
  return asked;
};

describe('the variables of scopes in an anonymous function', () => {
  it('come back as they were, through JSON', () => {
    const runtime = new FakeRuntime();
    const f = '{"$function":"#f","sprite":"Cat"}';
    offer(runtime, {n: 1.5, text: '{"a":1}', yes: true, list: [1, {a: 2}], big: Infinity, none: NaN, zero: -0, f, __proto__x: ''});
    const kept = JSON.parse(JSON.stringify(captureScopes(runtime, 'g', {}))) as Record<string, unknown>;
    // Kept as text, its quotes would be escaped once more in each function around.
    expect(kept.f).toEqual(JSON.parse(f));
    expect(readScopes(kept)).toEqual(
      {n: 1.5, text: '{"a":1}', yes: true, list: [1, {a: 2}], big: 'Infinity', none: 'NaN', zero: '-0', f, __proto__x: ''});
  });

  it('are in the value of the function, and reach the script that runs it', async () => {
    const target: RuntimeTarget = {id: 'Cat', isOriginal: true, sprite: {}, getName: () => 'Cat', blocks: {_blocks: {
      p: {id: 'p', opcode: 'text', shadow: true, fields: {TEXT: {value: 'x'}}}, body: {id: 'body', opcode: 'nop'},
      f: {id: 'f', opcode: ANONYMOUS_FUNCTION_OPCODE, inputs: {PARAMETERS: {block: 'p', shadow: 'p'}, SUBSTACK: {block: 'body'}}}
    }}};
    const runtime = new FakeRuntime();
    runtime.targets = [target];
    const scratch = {
      BlockType: {}, ArgumentType: {}, Cast: {toString: String, toNumber: Number, toBoolean: Boolean}, translate: (text: string) => text
    } as never;
    const extension = new NamedFunctionsExtension({runtime, scratch});
    const thread: RuntimeThread = {target, peekStack: () => 'f'};
    expect(readFunctionRef(extension.anonymousFunction({PARAMETERS: 'x'}, {thread}))?.with).toBeUndefined();
    const asked = offer(runtime, {total: 3});
    const value = extension.anonymousFunction({PARAMETERS: 'x'}, {thread});
    expect(asked).toEqual([['f', thread]]);
    expect(readFunctionRef(value)).toEqual({$function: expect.stringMatching(/^#[0-9a-f]{16}$/u) as string, sprite: 'Cat', with: {scope: {total: 3}}});

    const {scopeVariables} = (runtime as unknown as Record<symbol, {scopeVariables(thread: object): unknown}>)[CLOSURES_PORT]!;
    extension.startFunction({NAME: value, FUNCTION: value, ARGS: '[]'}, {thread});
    expect(extension.lastError()).toBe('');
    await vi.waitFor(() => expect(runtime.threads).toHaveLength(1));
    expect(runtime.threads.map(scopeVariables)).toEqual([{total: 3}]);
    expect(scopeVariables(thread)).toBeUndefined();
  });

  it('are withdrawn only by who offered them', () => {
    const runtime = new FakeRuntime();
    const holder = runtime as unknown as Record<symbol, unknown>;
    const withdraw = offerClosures(runtime, {scopeVariables: () => undefined});
    const second = {scopeVariables: () => undefined};
    offerClosures(runtime, second);
    withdraw();
    expect(holder[CLOSURES_PORT]).toBe(second);
  });
});
