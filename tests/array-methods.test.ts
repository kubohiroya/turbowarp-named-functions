import {describe, expect, it, vi} from 'vitest';
import {applyToList, type ArrayFunctionRequest, type ArrayOperation} from '../src/array-functions.js';
import {
  arrayFrom, copyWithin, fill, includes, isArray, plainMethod, searchFrom, slice, toSpliced, valueMethod, withItem
} from '../src/array-methods.js';
import type {CallOutcome} from '../src/function-dispatcher.js';

type Body = (a: never, b: never) => unknown;

function request(operation: ArrayOperation, list: unknown[], body: Body, later: boolean, initial?: unknown) {
  const call = vi.fn(({a, b}: Record<string, unknown>): CallOutcome => {
    const value = body(a as never, b as never);
    return later ? {state: 'pending', promise: Promise.resolve(value)} : {state: 'fulfilled', value};
  });
  const given: ArrayFunctionRequest = {
    operation, list: JSON.stringify(list), initial, call, nextFrame: () => Promise.resolve(),
    definition: {name: 'f', parameters: {type: 'object', properties: {a: {}, b: {}}}}
  };
  return {call, run: async () => {
    const outcome = applyToList(given);
    if (outcome.state === 'rejected') throw outcome.error;
    return outcome.state === 'pending' ? outcome.promise : outcome.value;
  }};
}

describe.each([{later: false}, {later: true}])('methods with a function (calls settle later: $later)', ({later}) => {
  const numbers = [5, 12, 8, 130, 44];
  const over10 = (n: number) => n > 10;

  // The methods of the JavaScript engine say what is right.
  const cases: [string, ArrayOperation, unknown[], Body, unknown, unknown?][] = [
    ['flatMap', 'flatMap', [1, 2], (n: number, i: number) => (i ? n : [n, [n]]), [1, 2].flatMap((n, i) => (i ? n : [n, [n]] as never))],
    ['find', 'find', numbers, over10, numbers.find(over10)],
    ['find without a match', 'find', numbers, () => false, undefined],
    ['findIndex', 'findIndex', numbers, over10, numbers.findIndex(over10)],
    ['findIndex without a match', 'findIndex', numbers, () => false, -1],
    ['findLast', 'findLast', numbers, (n: number) => n < 10, 8],
    ['findLastIndex', 'findLastIndex', numbers, (n: number) => n < 10, 2],
    ['some', 'some', numbers, over10, true],
    ['some of none', 'some', [], over10, false],
    ['every', 'every', numbers, over10, false],
    ['every of none', 'every', [], over10, true],
    ['groupBy', 'groupBy', numbers, (n: number) => (n > 10 ? 'big' : 1), {1: [5, 8], big: [12, 130, 44]}],
    ['reduceRight', 'reduceRight', ['a', 'b'], (sum: string, x: string) => sum + x, '-ba', '-'],
    ['forEach', 'forEach', numbers, () => 1, undefined]
  ];
  it.each(cases)('%s', async (_name, operation, list, body, expected, initial) => {
    expect(await request(operation, list, body, later, initial).run()).toEqual(expected);
  });

  it('sort is right and stable for every length', async () => {
    for (let length = 0; length <= 33; length++) {
      const list = Array.from({length}, (_, index) => ({key: (index * 7919) % 5, index}));
      const compare = (a: {key: number}, b: {key: number}) => a.key - b.key;
      expect(await request('toSorted', list, compare as Body, later).run()).toEqual([...list].sort(compare));
    }
  });

  it('stops as soon as the answer is known', async () => {
    for (const operation of ['find', 'findIndex', 'some'] as const) {
      const {call, run} = request(operation, numbers, over10, later);
      await run();
      expect(call).toHaveBeenCalledTimes(2);
    }
  });

  it('says which result it cannot use', async () => {
    await expect(request('find', [1], () => 'yes', later).run()).rejects.toThrow('Item 0 (from 0): find needs true or false from f, not "yes".');
    await expect(request('toSorted', [1, 2], () => true, later).run()).rejects.toThrow('Comparing 1 and 2: toSorted needs a number from f, not true.');
    await expect(request('groupBy', [1], () => ({}), later).run()).rejects.toThrow('groupBy needs text, a number, true or false from f, not {}.');
  });

  it('reduces without an initial value, as JavaScript does', async () => {
    const without = (operation: 'reduce' | 'reduceRight', list: unknown[]) => {
      const call = vi.fn(({a, b}: Record<string, unknown>): CallOutcome => {
        const value = `${String(a)}${String(b)}`;
        return later ? {state: 'pending', promise: Promise.resolve(value)} : {state: 'fulfilled', value};
      });
      const outcome = applyToList({
        operation, list: JSON.stringify(list), call, nextFrame: () => Promise.resolve(),
        definition: {name: 'f', parameters: {type: 'object', properties: {a: {}, b: {}}}}
      });
      return outcome.state === 'pending' ? outcome.promise : outcome.state === 'fulfilled' ? outcome.value : outcome.error;
    };
    expect(await without('reduce', ['x', 'y', 'z'])).toBe('xyz');
    expect(await without('reduceRight', ['x', 'y', 'z'])).toBe('zyx');
    expect(await without('reduce', [7])).toBe(7);
    expect(await without('reduce', [])).toEqual(new Error('reduce of an empty array needs an initial value.'));
  });

  it('groups under any key', async () => {
    const groups = await request('groupBy', [1], () => '__proto__', later).run();
    expect(JSON.stringify(groups)).toBe('{"__proto__":[1]}');
  });
});

describe('methods without a function', () => {
  const list = [1, 'a', 1, {k: 1, l: [2]}, null];

  it('leave the array as it was', () => {
    const items = [10, 9, 1];
    expect(plainMethod(items, 'toSorted')).toEqual([1, 10, 9]);
    expect(plainMethod(items, 'toReversed')).toEqual([1, 9, 10]);
    expect(withItem(items, '-1', '"x"')).toEqual([10, 9, 'x']);
    expect(toSpliced(items, '1', '1', '["a","b"]')).toEqual([10, 'a', 'b', 1]);
    expect(items).toEqual([10, 9, 1]);
    expect(plainMethod(items, 'length')).toBe(3);
    expect(plainMethod(items, 'keys')).toEqual([0, 1, 2]);
    expect(plainMethod(['a'], 'entries')).toEqual([[0, 'a']]);
  });

  it('compare values by their type and contents', () => {
    expect(valueMethod(list, 'indexOf', '1')).toBe(0);
    expect(valueMethod(list, 'lastIndexOf', '1')).toBe(2);
    expect(valueMethod(list, 'indexOf', '"1"')).toBe(-1);
    expect(valueMethod(list, 'lastIndexOf', 'b')).toBe(-1);
    expect(valueMethod(list, 'indexOf', '{"l":[2],"k":1}')).toBe(3);
    expect([includes(list, 'a'), includes(list, 'null'), includes(list, 'b')]).toEqual([true, true, false]);
  });

  it('take one value', () => {
    expect(valueMethod(list, 'at', '-1')).toBeNull();
    expect(valueMethod(list, 'at', '9')).toBeUndefined();
    expect(valueMethod([1], 'concat', '[2,[3]]')).toEqual([1, 2, [3]]);
    expect(valueMethod([1], 'concat', 'x')).toEqual([1, 'x']);
    expect(valueMethod(['a', null, 2], 'join', ' ')).toBe('a  2');
    expect(valueMethod([[1, [2]]], 'flat', '')).toEqual([1, [2]]);
    expect(valueMethod([[1, [2]]], 'flat', 'Infinity')).toEqual([1, 2]);
  });

  it('cut out a part', () => {
    expect(slice([1, 2, 3], '1', '')).toEqual([2, 3]);
    expect(slice([1, 2, 3], '-2', '-1')).toEqual([2]);
  });

  // The JavaScript engine says what is right.
  it('report the array as the method of JavaScript leaves it', () => {
    const items = [1, 2, 3, 4, 5];
    const after = (change: (copy: unknown[]) => unknown) => {
      const copy: unknown[] = [...items];
      change(copy);
      return copy;
    };
    expect(plainMethod(items, 'pop')).toEqual(after((copy) => copy.pop()));
    expect(plainMethod(items, 'shift')).toEqual(after((copy) => copy.shift()));
    expect(valueMethod(items, 'push', '[6]')).toEqual(after((copy) => copy.push([6])));
    expect(valueMethod(items, 'unshift', 'x')).toEqual(after((copy) => copy.unshift('x')));
    for (const start of [-9, -2, 0, 1, 9]) {
      for (const end of [-9, -1, 0, 3, 9]) {
        expect(fill(items, '"z"', String(start), String(end))).toEqual(after((copy) => copy.fill('z', start, end)));
        expect(toSpliced(items, String(start), String(end), '["a"]')).toEqual(after((copy) => copy.splice(start, end, 'a')));
        for (const target of [-2, 0, 3]) {
          expect(copyWithin(items, String(target), String(start), String(end)))
            .toEqual(after((copy) => copy.copyWithin(target, start, end)));
        }
      }
    }
    expect(fill(items, '0', '', '')).toEqual([0, 0, 0, 0, 0]);
    expect(copyWithin(items, '0', '3', '')).toEqual([4, 5, 3, 4, 5]);
    for (const method of ['pop', 'shift']) expect(plainMethod([], method)).toEqual([]);
    expect(items).toEqual([1, 2, 3, 4, 5]);
  });

  it('search from an item', () => {
    const items = [1, 2, 1, 2, 1];
    for (const start of [-9, -5, -2, 0, 1, 3, 9]) {
      expect(searchFrom(items, 'indexOf', '1', String(start))).toBe(items.indexOf(1, start));
      expect(searchFrom(items, 'lastIndexOf', '1', String(start))).toBe(items.lastIndexOf(1, start));
    }
    expect([searchFrom(items, 'indexOf', '1', ''), searchFrom(items, 'lastIndexOf', '1', '')]).toEqual([0, 4]);
    expect(() => searchFrom(items, 'at', '1', '0')).toThrow('Unknown array method: at');
  });

  it('make an array, and tell one', () => {
    expect(arrayFrom('a😀')).toEqual(['a', '😀']);
    expect(arrayFrom('123')).toEqual(['1', '2', '3']);
    expect(arrayFrom('"12"')).toEqual(['1', '2']);
    expect(arrayFrom('')).toEqual([]);
    expect(arrayFrom('[1,[2]]')).toEqual([1, [2]]);
    expect(arrayFrom('{"length":3}')).toEqual([null, null, null]);
    expect(['[]', '[1]', '{"length":1}', '1', 'x', ''].map(isArray)).toEqual([true, true, false, false, false, false]);
  });

  it('write the items as text', () => {
    expect(plainMethod([1, 'a', null, [2, 3]], 'toString')).toBe('1,a,,[2,3]');
    expect(plainMethod([1234.5, 'a'], 'toLocaleString')).toBe(`${(1234.5).toLocaleString()},a`);
    expect(plainMethod([1, 'a'], 'values')).toEqual([1, 'a']);
  });

  it('refuse a number that is none, and an item that does not exist', () => {
    expect(() => valueMethod(list, 'at', 'x')).toThrow('at needs the number of an item, not "x".');
    expect(() => slice(list, 'x', '')).toThrow('slice needs a start');
    expect(() => withItem([1], '1', '0')).toThrow('There is no item 1; the list has 1 (from 0).');
    expect(() => toSpliced([1], '0', '0', 'x')).toThrow('must be a JSON array');
    expect(() => valueMethod(list, 'other', '')).toThrow('Unknown array method: other');
  });
});
