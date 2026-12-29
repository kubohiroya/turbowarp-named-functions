import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compareWith, type CompareRequest} from '../src/array-functions.js';
import {deepEqual, readItem, shallowEqual} from '../src/equality.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {CallOutcome} from '../src/function-dispatcher.js';
import type {RuntimeTarget} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

describe('comparing two values', () => {
  it.each([
    // left, right, shallow, deep
    ['', '', true, true],
    ['Apple', 'Apple', true, true],
    ['Apple', 'apple', false, false],
    ['a', 'a ', false, false],
    ['1.0', '1', false, false],
    ['0', '', false, false],
    ['12345678901234567890', '12345678901234567891', false, false],
    ['null', '', false, false],
    ['[1,2]', '[1, 2]', true, true],
    ['[1,2]', '[2,1]', false, false],
    ['[1,2]', '[1,2,3]', false, false],
    ['[1,2]', '1,2', false, false],
    ['[3,true]', '["3","true"]', true, true],
    ['["a"]', '["A"]', false, false],
    ['[null]', '[null]', true, true],
    ['[null]', '["null"]', false, false],
    ['[]', '{}', false, false],
    ['[]', '', false, false],
    ['{"a":1,"b":2}', '{"b":2,"a":1}', true, true],
    ['{"a":1}', '{"b":1}', false, false],
    ['{"a":1}', '{"a":1,"b":2}', false, false],
    ['{"toString":1}', '{"a":1}', false, false],
    ['[[1]]', '[[1]]', false, true],
    ['{"a":{"b":[1]}}', '{"a":{"b":[1]}}', false, true],
    ['[[1,[2]]]', '[[1,[3]]]', false, false]
  ])('%s and %s', (left, right, shallow, deep) => {
    expect([shallowEqual(left, right), deepEqual(left, right)]).toEqual([shallow, deep]);
    expect([shallowEqual(right, left), deepEqual(right, left)]).toEqual([shallow, deep]);
  });

  it('reads the items of a list', () => {
    expect(['3', '-1.5', 'true', '[1]', '', '007', '1.0', '1e3', 'null', '"a"', ' 3', '12345678901234567890'].map(readItem))
      .toEqual([3, -1.5, true, [1], '', '007', '1.0', '1e3', 'null', '"a"', ' 3', '12345678901234567890']);
  });
});

describe.each([{later: false}, {later: true}])('comparing with a function (calls settle later: $later)', ({later}) => {
  async function compare(left: unknown, right: unknown, body: (a: never, b: never) => unknown, names = ['a', 'b']) {
    const call = vi.fn(({a, b}: Record<string, unknown>): CallOutcome => {
      const value = body(a as never, b as never);
      return later ? {state: 'pending', promise: Promise.resolve(value)} : {state: 'fulfilled', value};
    });
    const request: CompareRequest = {
      left, right, call, nextFrame: () => Promise.resolve(),
      definition: {name: 'f', parameters: {type: 'object', properties: Object.fromEntries(names.map((name) => [name, {}]))}}
    };
    const outcome = compareWith(request);
    if (outcome.state === 'rejected') throw outcome.error;
    return {result: outcome.state === 'pending' ? await outcome.promise : outcome.value, calls: call.mock.calls.length};
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 1;

  it('gives it the items in pairs until one differs', async () => {
    expect(await compare([1, 2], [1.5, 2.5], near)).toEqual({result: true, calls: 2});
    expect(await compare([1, 2, 3], [5, 2, 3], near)).toEqual({result: false, calls: 1});
  });

  it('answers without a call when the shapes differ', async () => {
    expect(await compare([1], [1, 2], near)).toEqual({result: false, calls: 0});
    expect(await compare([1], 1, near)).toEqual({result: false, calls: 0});
    expect(await compare([], [], near)).toEqual({result: true, calls: 0});
  });

  it('gives it two values that are not arrays as they are', async () => {
    expect(await compare(1, 1.5, near)).toEqual({result: true, calls: 1});
    expect(await compare({x: 1}, {x: 1}, (a: {x: number}, b: {x: number}) => a.x === b.x)).toEqual({result: true, calls: 1});
  });

  it('reports a function that cannot compare', async () => {
    await expect(compare([1], [1], () => 1)).rejects.toThrow('Item 0 (from 0): equals needs true or false from f, not 1.');
    await expect(compare(1, 1, () => 'x')).rejects.toThrow(/^equals needs true or false from f, not "x"\.$/u);
    await expect(compare([1], [1], near, ['a'])).rejects.toThrow('equals gives a function two values to compare, but f has 1 argument.');
  });
});

describe('the menu of lists', () => {
  beforeEach(() => {
    vi.stubGlobal('Scratch', {
      BlockType: {}, ArgumentType: {}, Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
      translate: (message: string) => message
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lets a new block start with the first list instead of an empty name', () => {
    const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
    const {blocks} = extension.getInfo() as {blocks: {opcode: string; arguments: Record<string, object>}[]};
    // The VM writes any default, also an empty one, into the block; without one the menu picks its first item.
    expect(blocks.find(({opcode}) => opcode === 'listAsArray')?.arguments.NAME).not.toHaveProperty('defaultValue');
    extension.dispose();
  });

  it('has the lists of the edited sprite and those for all sprites', () => {
    const target = (id: string, isStage: boolean, variables: object): RuntimeTarget =>
      ({id, isStage, isOriginal: true, sprite: {}, getName: () => id, variables, blocks: {_blocks: {}}}) as RuntimeTarget;
    const list = (name: string) => ({[name]: {name, type: 'list'}});
    const runtime = new FakeRuntime();
    runtime.targets = [
      target('Stage', true, {...list('scores'), v: {name: 'count', type: ''}}),
      target('Cat', false, list('names')),
      target('Dog', false, {})
    ];
    Object.assign(runtime, {getEditingTarget: () => runtime.targets[1]});
    const extension = new NamedFunctionsExtension({runtime});
    const names = (id?: string) => extension.listMenu(id).map(({value}) => value);
    expect(names()).toEqual(['names', 'scores']);
    expect(names('Dog')).toEqual(['scores']);
    runtime.targets = [target('Stage', true, {})];
    expect(extension.listMenu('Stage')).toEqual([{text: '(no lists)', value: ''}]);
    extension.dispose();
  });
});
