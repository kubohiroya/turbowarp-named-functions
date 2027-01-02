import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {RuntimeThread} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import {compilesJumps, each, item, join, log, number, own, runOnVm, vmPath, wait, type Block} from './helpers/run-on-vm.js';

type Json = Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('break and continue', () => {
  it('declares each block last as a command, after the entry that keeps the compiler away', () => {
    const {blocks} = new NamedFunctionsExtension({runtime: new FakeRuntime()}).getInfo() as {blocks: Json[]};
    for (const opcode of ['breakLoop', 'continueLoop']) {
      const found = blocks.filter((block) => block.opcode === opcode);
      expect(found.map(({blockType, hideFromPalette}) => [blockType, hideFromPalette ?? false])).toEqual([['reporter', true], ['command', false]]);
    }
  });

  it('changes nothing in a compiled script, and says why', () => {
    const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
    const thread: RuntimeThread = {isCompiled: true, stack: ['a'], stackFrames: [{}]};
    extension.breakLoop({}, {thread});
    expect(extension.lastError()).toBe('break cannot be used in a compiled script.');
    expect(thread.stack).toEqual(['a']);
  });
});

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('break and continue, on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  const run = (statements: Block[], more: Partial<Parameters<typeof runOnVm>[1]> = {}) => runOnVm(statements, {compiler, port, ...more});
  const leave = own('breakLoop');
  const next = own('continueLoop');
  const n: Block = {op: 'data_variable', fields: {VARIABLE: ['n', 'v-n']}};
  const setN = (VALUE: string): Block => ({op: 'data_setvariableto', inputs: {VALUE}, fields: {VARIABLE: ['n', 'v-n']}});
  const count: Block = {op: 'data_changevariableby', inputs: {VALUE: '1'}, fields: {VARIABLE: ['n', 'v-n']}};
  const is = (OPERAND1: string | Block, OPERAND2: string): Block => ({op: 'operator_equals', inputs: {OPERAND1, OPERAND2}});
  const when = (CONDITION: Block, ...body: Block[]): Block => ({op: 'control_if', inputs: {CONDITION}, body});
  const repeat = (TIMES: string, ...body: Block[]): Block => ({op: 'control_repeat', inputs: {TIMES}, body});
  const forever = (...body: Block[]): Block => ({op: 'control_forever', body});
  const inLoop = 'can only be used inside a loop.';

  it.each<[string, (...body: Block[]) => Block]>([
    ['repeat', (...body) => repeat('5', ...body)],
    ['repeat until', (...body) => ({op: 'control_repeat_until', inputs: {CONDITION: is(n, '5')}, body})],
    ['while', (...body) => ({op: 'control_while', inputs: {CONDITION: {op: 'operator_lt', inputs: {OPERAND1: n, OPERAND2: '5'}}}, body})],
    ['for each', (...body) => ({op: 'control_for_each', inputs: {VALUE: '5'}, fields: {VARIABLE: ['i', 'v-i']}, body})],
    ['for each item of', (...body) => each('[1,2,3,4,5]', ...body)]
  ])('leaves and continues %s', async (_name, loop) => {
    expect(await run([setN('0'), loop(count, when(is(n, '3'), leave), log(n)), log('after')])).toEqual([1, 2, 'after', '']);
    expect(await run([setN('0'), loop(count, when(is(n, '3'), next, log('never')), log(n)), log('after')]))
      .toEqual([1, 2, 4, 5, 'after', '']);
  });

  it('leaves forever, also as the last block of a loop around it', async () => {
    expect(await run([setN('0'), repeat('2', forever(count, when(is(n, '3'), leave), when(is(n, '4'), leave), log(n))), log('after')]))
      .toEqual([1, 2, 'after', '']);
  });

  it('leaves only the innermost loop, through nested ifs', async () => {
    expect(await run([each('["a","b"]', each('[1,2,3]', when(is(item, '2'), when(is(number, '1'), leave)), log(item)), log(item)), log(join('[', item))]))
      .toEqual([1, 'a', 1, 'b', '[', '']);
  });

  it('keeps the item of the outer loop after a loop of Control in it was left', async () => {
    expect(await run([each('["a","b"]', repeat('3', log(item), leave), log(number))])).toEqual(['a', 0, 'b', 1, '']);
  });

  it('works after a wait', async () => {
    expect(await run([each('[1,2,3]', wait, when(is(item, '2'), next), log(item), wait)])).toEqual([1, 3, '']);
  });

  it('draws a frame after each round that it cut short, as after a whole one', async () => {
    const rounds = async (...body: Block[]) => {
      const seen: number[] = [];
      await run([setN('0'), repeat('4', count, log(n), ...body)], {onStep: (logged) => seen.push(logged.length)});
      return seen;
    };
    // Something must be drawn, or the VM runs several rounds in a step.
    const show: Block = {op: 'looks_changesizeby', inputs: {CHANGE: '1'}};
    expect(await rounds(show, next)).toEqual(await rounds(show));
  });

  it('works in a named function, which a loop calls', async () => {
    const definition = [
      own('defineFunction', {NAME: 'find', DESCRIPTION: 'find', SCHEMA: '{"type":"object"}', RETURNS: ''},
        {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}),
      each('[1,2,3]', when(is(item, '2'), leave), log(item)),
      own('returnValue', {VALUE: 'done'})
    ];
    const call = own('callFunction', {NAME: 'find', ARGS: '{}'});
    expect(await run([repeat('2', log(call))], {definitions: [definition]})).toEqual([1, 'done', 1, 'done', '']);
  });

  it('does not leave a custom block or a function for the loop that calls it', async () => {
    const mutation = {tagName: 'mutation', children: [], proccode: 'inner', argumentids: '[]', warp: 'false'};
    const inner: Block[] = [
      {op: 'procedures_definition', inputs: {custom_block: {op: 'procedures_prototype', mutation: {...mutation, argumentnames: '[]', argumentdefaults: '[]'}}}},
      leave, log(own('lastError'))
    ];
    expect(await run([repeat('2', {op: 'procedures_call', mutation}, log('on'))], {definitions: [inner]}))
      .toEqual([`break ${inLoop}`, 'on', `break ${inLoop}`, 'on', `break ${inLoop}`]);
  });

  it('does nothing outside a loop, and says why', async () => {
    expect(await run([next, log('on')])).toEqual(['on', `continue ${inLoop}`]);
    expect(await run([when(is('1', '1'), leave, log('on'))])).toEqual(['on', `break ${inLoop}`]);
  });

  it('passes the scope of Named Values, and stays in the blocks of other extensions', async () => {
    const ended = vi.fn();
    const wrapper = (id: string, opcode: string) => ({
      getInfo: () => ({id, name: id, blocks: [{opcode, blockType: 'loop', text: opcode}]}),
      [opcode]: (_args: unknown, util: {stackFrame: Json; startBranch(branch: number, isLoop: boolean): void}) => {
        if (util.stackFrame.entered) return void ended();
        util.stackFrame.entered = true;
        util.startBranch(1, true);
      }
    });
    const extensions = {kubohiroyanamedvalues: wrapper('kubohiroyanamedvalues', 'scope'), other: wrapper('other', 'build')};
    const inside = (op: string, ...body: Block[]): Block => ({op, body});
    expect(await run([repeat('3', log('in'), inside('kubohiroyanamedvalues_scope', leave, log('never')))], {extensions})).toEqual(['in', '']);
    expect(await run([repeat('2', inside('other_build', leave, log('on')))], {extensions}))
      .toEqual(['on', 'on', 'break cannot leave the block other_build of another extension.']);
    // Compiled code ends the scope itself. Otherwise Named Values notices that it was left.
    expect(ended).toHaveBeenCalledTimes(compiler && compilesJumps() ? 3 : 2);
  });

  it('keeps only the scripts that hold it from a compiler that it cannot extend', async () => {
    const compiled: unknown[] = [];
    const onEnd = ({isCompiled}: {isCompiled?: boolean}) => compiled.push(isCompiled);
    await run([repeat('1', log('x'))], {onEnd});
    await run([repeat('1', leave)], {onEnd});
    expect(compiled).toEqual([compiler, compiler && compilesJumps()]);
  });
});
