import {describe, expect, it} from 'vitest';
import {anonymousFunctionIdOf, findAnonymousFunction, identifyAnonymousFunctions} from '../src/anonymous-id.js';
import type {RuntimeTarget, SerializedBlock} from '../src/runtime-types.js';

type Container = RuntimeTarget['blocks'];

/** Functions that return a text, by the id of their block. */
function container(functions: Record<string, string>): Container {
  return {_blocks: Object.fromEntries(Object.entries(functions).flatMap(([id, returns]) => [
    [id, {id, opcode: 'anonymous', inputs: {SUBSTACK: {block: `${id}-body`}}}],
    [`${id}-body`, {id: `${id}-body`, opcode: 'return', fields: {VALUE: {value: returns}}}]
  ] satisfies [string, SerializedBlock][]))};
}

const identify = (blocks: Container) => identifyAnonymousFunctions([{blocks}], 'anonymous');
const idOf = (blocks: Container, block: string) => anonymousFunctionIdOf(blocks._blocks[block]!, blocks);
const find = (blocks: Container, id: string) => findAnonymousFunction(id, blocks, 'anonymous')?.id;

/** As the VM saves and loads a project: every block gets a new id, in the order of the blocks. */
function reopen({_blocks}: Container): Container {
  const names = new Map(Object.keys(_blocks).map((id, index) => [id, String.fromCharCode(97 + index)]));
  return {_blocks: Object.fromEntries(Object.entries(_blocks).map(([id, block]) => [names.get(id)!, {
    ...block,
    id: names.get(id)!,
    ...(block.inputs ? {inputs: Object.fromEntries(Object.entries(block.inputs).map(([name, {block: inner}]) => [name, {block: names.get(inner!)!}]))} : {})
  }]))};
}

describe('the id of a function without a name', () => {
  it('finds the same function after blocks were deleted and the project was saved, or none', () => {
    let blocks = container({one: '1', two: '2', three: '3'});
    identify(blocks);
    blocks = reopen(blocks);
    const ids = Object.values(blocks._blocks).filter(({opcode}) => opcode === 'anonymous').map(({id}) => idOf(blocks, id));
    expect(new Set(ids).size).toBe(3);
    const [first] = Object.keys(blocks._blocks);
    delete blocks._blocks[first!];
    delete blocks._blocks[`${first}-body`];
    blocks = reopen(blocks);
    identify(blocks);
    const returned = (id: string) => {
      const block = blocks._blocks[find(blocks, id) ?? ''];
      return block && blocks._blocks[block.inputs!.SUBSTACK!.block!]!.fields!.VALUE!.value;
    };
    expect(ids.map(returned)).toEqual([undefined, '2', '3']);
  });

  it('is the same each time a project without ids is opened, and another for other blocks with the same id', () => {
    expect(idOf(container({a: '1'}), 'a')).toBe(idOf(container({a: '1'}), 'a'));
    expect(idOf(container({a: '1'}), 'a')).not.toBe(idOf(container({a: '2'}), 'a'));
    expect(idOf(container({a: '1'}), 'a')).not.toBe(idOf(container({b: '1'}), 'b'));
  });

  it('stays when the blocks inside change', () => {
    const blocks = container({a: '1'});
    const id = idOf(blocks, 'a');
    blocks._blocks['a-body']!.fields!.VALUE!.value = 'other';
    expect(idOf(blocks, 'a')).toBe(id);
    expect(find(blocks, id)).toBe('a');
  });

  it('is not shared by a copy that the VM made', () => {
    const blocks = container({a: '1'});
    const id = idOf(blocks, 'a');
    blocks._blocks.copy = {...blocks._blocks.a!, id: 'copy'};
    identify(blocks);
    expect(find(blocks, id)).toBe('a');
    expect(find(blocks, idOf(blocks, 'copy'))).toBe('copy');
    expect(idOf(blocks, 'copy')).not.toBe(id);
    // The original may be deleted. The copy does not take its place.
    delete blocks._blocks.a;
    expect(find(blocks, id)).toBeUndefined();
  });

  it('comes back with a deleted block', () => {
    const blocks = container({a: '1'});
    const id = idOf(blocks, 'a');
    const {mutation, ...block} = blocks._blocks.a!;
    expect(mutation).toMatchObject({functionid: id});
    delete blocks._blocks.a;
    expect(find(blocks, id)).toBeUndefined();
    blocks._blocks.a = block;
    expect(find(blocks, id)).toBe('a');
    expect(block).toMatchObject({mutation: {functionid: id}});
  });
});
