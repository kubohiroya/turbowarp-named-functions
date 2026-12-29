import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ANONYMOUS_FUNCTION_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import {showBlockWarnings} from '../src/block-warnings.js';
import type {ScratchApi} from '../src/runtime-api.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function editor(...ids: string[]) {
  const moved = vi.fn();
  const make = () => {
    const block = {
      text: null as string | null,
      setWarningText(this: {text: string | null; bumpNeighbours_(): void}, text: string | null) {
        this.text = text;
        this.bumpNeighbours_();
      }
    };
    Object.setPrototypeOf(block, {bumpNeighbours_: moved});
    return block as typeof block & {bumpNeighbours_(): void};
  };
  const listeners = new Set<() => void>();
  const workspace = {
    blocks: new Map(ids.map((id) => [id, make()])),
    dragging: false,
    isDragging: () => workspace.dragging,
    getBlockById: (id: string) => workspace.blocks.get(id) ?? null,
    addChangeListener: (listener: () => void) => listeners.add(listener),
    removeChangeListener: (listener: () => void) => void listeners.delete(listener)
  };
  return {
    workspace, moved, listeners, make,
    blockly: {getMainWorkspace: () => workspace},
    text: (id: string) => workspace.blocks.get(id)!.text,
    change: () => {
      for (const listener of listeners) listener();
      vi.runAllTimers();
    }
  };
}

it('follows what is wrong, without moving other scripts', () => {
  const {blockly, text, change, moved, workspace, listeners, make} = editor('a', 'b');
  let texts = new Map([['a', 'one'], ['gone', 'none']]);
  const warnings = showBlockWarnings(blockly, () => texts);
  vi.runAllTimers();
  expect([text('a'), text('b')]).toEqual(['one', null]);
  texts = new Map([['b', 'two']]);
  change();
  expect([text('a'), text('b')]).toEqual([null, 'two']);
  // The editor made the block again.
  workspace.blocks.set('b', make());
  change();
  expect(text('b')).toBe('two');
  expect(moved).not.toHaveBeenCalled();
  workspace.blocks.get('b')!.bumpNeighbours_();
  expect(moved).toHaveBeenCalledOnce();
  warnings.dispose();
  expect(text('b')).toBeNull();
  expect(listeners.size).toBe(0);
});

it('opens in its own colours instead of those of the block', () => {
  const {blockly, workspace} = editor('a');
  const lines = [{setAttribute: vi.fn()}, {setAttribute: vi.fn()}];
  const text = {style: {fill: ''}, children: lines, getBBox: () => ({height: lines[1]!.setAttribute.mock.calls.length ? 34 : 30})};
  const bubble = {setColour: vi.fn(), getBubbleSize: () => ({width: 100, height: 42}), setBubbleSize: vi.fn(), content_: text};
  const icon = {isVisible: () => true, setVisible: vi.fn(), updateColour: () => bubble.setColour('#ff6680'), bubble_: null as typeof bubble | null};
  Object.assign(workspace.blocks.get('a')!, {setWarningText(this: {warning?: unknown}) { this.warning = icon; }});
  showBlockWarnings(blockly, () => new Map([['a', 'one\ntwo']]));
  vi.runAllTimers();
  icon.updateColour();
  expect(bubble.setColour).not.toHaveBeenCalled();
  icon.bubble_ = bubble;
  icon.updateColour();
  expect(bubble.setColour.mock.calls).toEqual([['#fff7d6']]);
  expect(text.style.fill).toBe('#1f2430');
  expect(lines[0]!.setAttribute).not.toHaveBeenCalled();
  expect(bubble.setBubbleSize).toHaveBeenCalledWith(100, 46);
});

it('waits for the end of a drag', () => {
  const {blockly, text, workspace} = editor('a');
  workspace.dragging = true;
  showBlockWarnings(blockly, () => new Map([['a', 'one']]));
  vi.advanceTimersByTime(1000);
  expect(text('a')).toBeNull();
  workspace.dragging = false;
  vi.advanceTimersByTime(1000);
  expect(text('a')).toBe('one');
});

it('is what the extension shows in an editor, in its language, until it goes away', async () => {
  const {blockly, text, change} = editor('body');
  const runtime = new FakeRuntime();
  const target = {
    id: 'Cat', isOriginal: true, sprite: {}, getName: () => 'Cat',
    blocks: {_blocks: {
      f: {id: 'f', opcode: ANONYMOUS_FUNCTION_OPCODE, topLevel: true, inputs: {SUBSTACK: {block: 'body', shadow: null}}},
      body: {id: 'body', opcode: 'argument_reporter_string_number', fields: {VALUE: {value: 'size'}}}
    }}
  };
  runtime.targets = [target];
  Object.assign(runtime, {getEditingTarget: () => target});
  const translate = Object.assign((message: string | {default: string}) => (typeof message === 'string' ? message : message.default), {language: 'ja'});
  const scratch = {translate, gui: {getBlockly: () => Promise.resolve(blockly)}} as unknown as ScratchApi;
  const extension = new NamedFunctionsExtension({runtime, scratch});
  await vi.runAllTimersAsync();
  expect(text('body')).toMatch('エラー: 無名関数の中では、ブロック定義の引数「size」を読めません。');
  translate.language = 'en';
  change();
  expect(text('body')).toMatch('Error: an anonymous function cannot read "size"');
  extension.dispose();
  expect(text('body')).toBeNull();
});
