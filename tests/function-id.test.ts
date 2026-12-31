import {describe, expect, it} from 'vitest';
import {functionKey, newFunctionId, readFunctionKey} from '../src/function-id.js';
import {keepInputs} from '../src/function-editor.js';
import {resolveFunction, scanFunctionDefinitions} from '../src/function-registry.js';
import {readFunctionRef, resolveFunctionRef, toFunctionRef} from '../src/function-reference.js';
import type {RuntimeTarget} from '../src/runtime-types.js';

const HAT = 'hat';
const ids = [newFunctionId(), newFunctionId(), newFunctionId()] as const;
const sprite = (name: string, ...functions: {id?: string; name: string; scope?: string}[]): RuntimeTarget => ({
  id: name, getName: () => name, sprite: {},
  blocks: {_blocks: Object.fromEntries(functions.map((given, index) => [`${name}${index}`, {
    id: `${name}${index}`, opcode: HAT, topLevel: true,
    mutation: {blockInfo: {namedDefinition: {scope: 'global', schema: '{"type":"object"}', ...given}}}
  }]))}
});

describe('a function with an id', () => {
  const one = sprite('One', {id: ids[0], name: '加算'});
  const two = sprite('Two', {id: ids[1], name: '加算'}, {id: ids[2], name: '内緒', scope: 'sprite'});
  const {functions, errors} = scanFunctionDefinitions([one, two], HAT);
  const found = (name: string, caller?: RuntimeTarget) => resolveFunction(functions, name, caller)?.definition.id;

  it('may have the name of one in another sprite, and is found by its id', () => {
    expect(errors).toEqual([]);
    expect(found(functionKey({id: ids[0], name: '加算'}), two)).toBe(ids[0]);
    expect(found(`${ids[0]}:古い名前`, two)).toBe(ids[0]);
  });
  it('is found by its name only where that says which one', () => {
    expect(found('加算', two)).toBe(ids[1]);
    expect(found('加算')).toBeUndefined();
  });
  it('for one sprite cannot be called from another', () => {
    const key = `${ids[2]}:内緒`;
    expect(found(key, two)).toBe(ids[2]);
    expect(found(key, one)).toBeUndefined();
  });
  it('keeps its id in a value', () => {
    const ref = readFunctionRef(JSON.stringify(toFunctionRef(functions.find(({id}) => id === ids[2])!)))!;
    expect(resolveFunctionRef(functions, ref, two)?.definition.id).toBe(ids[2]);
    expect(resolveFunctionRef(functions, ref, one)).toBeUndefined();
  });
  it('may not have the name of another in its own sprite', () => {
    expect(scanFunctionDefinitions([sprite('A', {id: ids[0], name: 'f'}, {id: ids[1], name: 'f'})], HAT).errors).toHaveLength(1);
  });
  it('is told from a plain name', () => {
    expect(readFunctionKey('add')).toBeNull();
    expect(readFunctionKey(`${ids[0]}:a:b`)).toEqual({id: ids[0], name: 'a:b'});
  });
});

it('keeps the input of each argument in another order, under a new name, and beside a new one', () => {
  const number = (input: string, name: string) => ({input, name, type: 'number' as const});
  expect(keepInputs(
    {name: 'f', parameters: [number('ARG1', 'a'), number('ARG2', 'b')]},
    {name: 'f', parameters: [number('ARG1', 'b'), number('ARG2', 'left'), number('ARG3', 'c')]}, [['a', 'left']]
  ).parameters).toEqual([number('ARG2', 'b'), number('ARG1', 'left'), number('ARG3', 'c')]);
});
