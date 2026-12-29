import {describe, expect, it} from 'vitest';
import {closureIssues, closureIssueText} from '../src/closure-issues.js';
import type {SerializedBlock} from '../src/runtime-types.js';

const ANONYMOUS = 'x_anonymousFunction';
type Given = Omit<SerializedBlock, 'id'>;
const report = (name: string, opcode = 'argument_reporter_string_number'): Given => ({opcode, fields: {VALUE: {value: name}}});
const assign = (name: string, opcode = 'data_changevariableby'): Given => ({opcode, fields: {VARIABLE: {value: name}}});
const anonymous = (body: string): Given =>
  ({opcode: ANONYMOUS, inputs: {PARAMETERS: {block: 'text', shadow: 'text'}, SUBSTACK: {block: body, shadow: null}}});
const giveBack = (value: string): Given => ({opcode: 'x_returnValue', inputs: {VALUE: {block: value, shadow: null}}});

/** The issues of a function with the argument n that returns an anonymous one with the argument x and this body. */
function issues(body: Given, more: Record<string, Given> = {}) {
  const given: Record<string, Given> = {
    hat: {opcode: 'hat', topLevel: true, next: 'return'}, return: giveBack('f'), f: anonymous('body'),
    text: {opcode: 'text', shadow: true, fields: {TEXT: {value: 'x'}}}, body, ...more
  };
  const blocks = Object.fromEntries(Object.entries(given).map(([id, block]) => [id, {...block, id}]));
  return closureIssues(blocks, ANONYMOUS, ({opcode}) => (opcode === 'hat' ? ['n'] : []))
    .map(({kind, blockId, name}) => [kind, blockId, name]);
}

describe('what an anonymous function cannot do', () => {
  it('reads an argument of a custom block', () => {
    expect(issues(report('size'))).toEqual([['custom-block-argument', 'body', 'size']]);
    expect(issues(report('big?', 'argument_reporter_boolean'))).toEqual([['custom-block-argument', 'body', 'big?']]);
    expect(issues(giveBack('g'), {g: anonymous('inner'), inner: report('size')})).toEqual([['custom-block-argument', 'inner', 'size']]);
  });

  it('assigns to a variable named like an argument', () => {
    expect(issues(assign('n'))).toEqual([['assigned-argument', 'body', 'n']]);
    expect(issues(assign('x', 'data_setvariableto'))).toEqual([['assigned-argument', 'body', 'x']]);
  });

  it('leaves everything else alone', () => {
    expect(issues(assign('score'))).toEqual([]);
    expect(issues(report('Last key pressed'))).toEqual([]);
    // Around the function, not in it.
    expect(issues({opcode: 'nop'}, {hat: {opcode: 'hat', topLevel: true, next: 'set'}, set: {...assign('n'), next: 'say'}, say: {...report('size'), next: 'return'}})).toEqual([]);
  });

  it.each([true, false])('says it in two lines (Japanese: %s)', (japanese) => {
    for (const kind of ['custom-block-argument', 'assigned-argument'] as const) {
      const text = closureIssueText({kind, blockId: 'b', name: 'n'}, japanese);
      expect(text.split('\n')).toHaveLength(2);
      expect(text).toContain('n');
    }
  });
});
