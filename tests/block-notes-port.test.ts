import {expect, it} from 'vitest';
import {BLOCK_NOTES_PORT, type BlockNotesPort} from '../src/block-notes-port.js';
import {ANONYMOUS_FUNCTION_OPCODE, DEFINE_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import type {SerializedBlock} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';

const PARAMETERS = '{"type":"object","properties":{"n":{"type":"number"}}}';

/** A sprite with the function add(n), whose script holds an anonymous function around these blocks. */
function sprite(name: string, inside: SerializedBlock[]) {
  const target = targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: `add${name}`, schema: PARAMETERS}], name);
  const blocks = target.blocks._blocks;
  const hat = Object.values(blocks).find(({opcode}) => opcode === DEFINE_FUNCTION_OPCODE)!;
  hat.next = 'keep';
  Object.assign(blocks, {
    keep: {id: 'keep', opcode: 'data_addtolist', inputs: {ITEM: {block: 'f', shadow: null}}},
    f: {id: 'f', opcode: ANONYMOUS_FUNCTION_OPCODE, inputs: {PARAMETERS: {block: 'names', shadow: 'names'}, SUBSTACK: {block: inside[0]?.id ?? null, shadow: null}}},
    names: {id: 'names', opcode: 'text', shadow: true, fields: {TEXT: {value: 'x'}}},
    ...Object.fromEntries(inside.map((block, index) => [block.id, {...block, next: inside[index + 1]?.id ?? null}]))
  });
  return target;
}

it('offers the errors and warnings of every sprite, not only the edited one, in the language that is asked for', () => {
  const runtime = new FakeRuntime();
  runtime.targets = [
    sprite('Cat', [
      {id: 'set', opcode: 'data_setvariableto', fields: {VARIABLE: {value: 'n'}}, inputs: {VALUE: {block: 'size', shadow: null}}}
    ]),
    sprite('Dog', [])
  ];
  Object.assign(runtime.targets[0]!.blocks._blocks, {
    size: {id: 'size', opcode: 'argument_reporter_string_number', fields: {VALUE: {value: 'size'}}}
  });
  const port = () => (runtime as unknown as Record<symbol, BlockNotesPort | undefined>)[BLOCK_NOTES_PORT];
  const extension = new NamedFunctionsExtension({runtime});

  const notes = port()!.notes('Cat', 'ja');
  expect(notes.map(({blockId, level}) => [blockId, level])).toEqual([['set', 'caution'], ['size', 'problem']]);
  // The reader shows the level.
  expect(notes[0]!.message).toMatch(/^変数「n」/u);
  expect(notes[1]!.message).toMatch(/^無名関数の中では/u);
  expect(port()!.notes('Cat', 'en')[1]!.message).toMatch(/^An anonymous function cannot read "size"/u);
  expect(port()!.notes('Dog', 'ja')).toEqual([]);
  expect(port()!.notes('Gone', 'ja')).toEqual([]);

  delete runtime.targets[0]!.blocks._blocks.size;
  expect(port()!.notes('Cat', 'ja')).toHaveLength(1);
  extension.dispose();
  expect(port()).toBeUndefined();
});
