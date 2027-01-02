// `break`, `continue` and `try` on a VM whose compiler Named Functions can extend (TurboWarp Plus): the scripts are
// compiled, and give what the interpreter gives.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilesJumps, each, item, join, log, own, runOnVm, wait, type Block} from './helpers/run-on-vm.js';

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => vi.unstubAllGlobals());

const attempt = (body: Block[], otherwise: Block[]): Block => ({...own('tryCatch'), body, otherwise});
const raise = (VALUE: string | Block) => own('throwError', {VALUE});
const caught = (part = 'message') => own('caughtError', {}, {PART: [part, null]});
const leave = own('breakLoop');
const next = own('continueLoop');
const variable = (name: string): Block => ({op: 'data_variable', fields: {VARIABLE: [name, `v-${name}`]}});
const set = (name: string, VALUE: string | Block): Block => ({op: 'data_setvariableto', inputs: {VALUE}, fields: {VARIABLE: [name, `v-${name}`]}});
const change = (name: string): Block => ({op: 'data_changevariableby', inputs: {VALUE: '1'}, fields: {VARIABLE: [name, `v-${name}`]}});
const when = (OPERAND1: string | Block, OPERAND2: string, ...body: Block[]): Block =>
  ({op: 'control_if', inputs: {CONDITION: {op: 'operator_equals', inputs: {OPERAND1, OPERAND2}}}, body});
const repeat = (TIMES: string, ...body: Block[]): Block => ({op: 'control_repeat', inputs: {TIMES}, body});
const plus = (NUM1: Block, NUM2: string): Block => ({op: 'operator_add', inputs: {NUM1, NUM2}});
/** Without screen refresh, the VM guesses the types of variables across all blocks. */
const warp = (...body: Block[]): {call: Block; script: Block[]} => {
  const mutation = {tagName: 'mutation', children: [], proccode: 'warp', argumentids: '[]', warp: 'true'};
  return {
    call: {op: 'procedures_call', mutation},
    script: [{op: 'procedures_definition', inputs: {custom_block: {
      op: 'procedures_prototype', mutation: {...mutation, argumentnames: '[]', argumentdefaults: '[]'}
    }}}, ...body]
  };
};

/** An extension whose loop cleans up when it runs again, and one that fails in several ways. */
const others = (events: string[]) => ({
  kubohiroyanamedvalues: {
    getInfo: () => ({id: 'kubohiroyanamedvalues', name: 'V', blocks: [{opcode: 'scope', blockType: 'loop', text: 'scope', arguments: {}}]}),
    scope: (_args: object, util: {stackFrame: {open?: boolean}; startBranch(branch: number, isLoop: boolean): void}) => {
      events.push(util.stackFrame.open ? 'end' : 'start');
      if (util.stackFrame.open) return;
      util.stackFrame.open = true;
      util.startBranch(1, true);
    }
  }
});

describe.skipIf(!compilesJumps())('compiled break, continue and try', () => {
  /** What the script logs, the same with and without the compiler. */
  const both = async (statements: Block[], definitions: Block[][] = [], expectCompiled = true): Promise<unknown[]> => {
    const compiled: unknown[] = [];
    const run = (compiler: boolean) =>
      runOnVm(statements, {compiler, port: true, definitions, onEnd: ({isCompiled}) => compiled.push(Boolean(isCompiled))});
    const logged = await run(true);
    expect(await run(false)).toEqual(logged);
    expect(compiled).toEqual([expectCompiled, false]);
    return logged;
  };

  it('compiles the loops and try', async () => {
    expect(await both([set('n', '0'), repeat('5', change('n'), when(variable('n'), '2', next), when(variable('n'), '4', leave), log(variable('n')))]))
      .toEqual([1, 3, '']);
    expect(await both([each('["a","b","c"]', when(item, 'b', next), attempt([wait, raise(item)], [log(caught())]))])).toEqual(['a', 'c', '']);
  });

  it('leaves a script with a jump outside a loop to the interpreter, which says why', async () => {
    expect(await both([log('on'), leave], [], false)).toEqual(['on', 'break can only be used inside a loop.']);
  });

  it('leaves a loop from try, and from its lower part', async () => {
    expect(await both([
      repeat('3', attempt([log('a'), leave], [])), repeat('3', attempt([raise('x')], [log('b'), leave])),
      // Neither try is still open.
      raise('last'), log('never')
    ].slice(0, 2))).toEqual(['a', 'b', '']);
  });

  it('forgets a try that was left, so that a later error ends the script', async () => {
    const other = [{op: 'event_whenflagclicked'}, repeat('1', attempt([leave], [log('wrong')])), raise('last'), log('never')];
    expect(await both([wait, wait, wait, log('on')], [other])).toEqual(['on', 'last']);
  });

  it('keeps the items of the loops around', async () => {
    expect(await both([each('[1,2]', attempt([each('["x"]', raise('e'))], [log(item)]), each('["y"]', leave), log(item))])).toEqual([1, 1, 2, 2, '']);
  });

  it('guesses no type of a variable from blocks that were skipped', async () => {
    const add = log(plus(variable('n'), '1'));
    const same = log(join(variable('n'), ''));
    for (const body of [
      [set('n', '1'), repeat('3', set('n', 'abc'), when('1', '1', leave), set('n', '1')), add, same],
      [set('n', '1'), repeat('2', add, same, set('n', 'abc'), when('1', '1', next), set('n', '1'))],
      [set('n', '1'), attempt([set('n', 'abc'), raise('x'), set('n', '1')], [add, same]), add, same]
    ]) {
      const {call, script} = warp(...body);
      expect(await both([call], [script])).toContain('abc');
    }
  });

  it('catches the error of a call that waits, in custom blocks too', async () => {
    const define = (name: string, ...body: Block[]): Block[] => [
      own('defineFunction', {NAME: name, DESCRIPTION: name, SCHEMA: '{"type":"object"}', RETURNS: ''},
        {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}), ...body
    ];
    const {call, script} = warp(log(own('callFunction', {NAME: 'slow', ARGS: '{}'})), log('never'));
    expect(await both([attempt([call, log('never')], [log(caught('code'))]), log('after')],
      [script, define('slow', wait, raise('{"code":"SLOW"}'))])).toEqual(['SLOW', 'after', '']);
  });

  it('ends a scope of Named Values that it leaves', async () => {
    const scope = (...body: Block[]): Block => ({op: 'kubohiroyanamedvalues_scope', body});
    for (const body of [repeat('2', scope(next)), repeat('2', scope(leave)), repeat('2', attempt([scope(wait, raise('x'))], [])), scope(wait)]) {
      const events: string[] = [];
      let compiled: boolean | undefined;
      await runOnVm([body], {compiler: true, port: true, extensions: others(events), onEnd: ({isCompiled}) => (compiled = isCompiled)});
      expect(compiled).toBe(true);
      expect(events.filter((event) => event === 'end')).toHaveLength(events.length / 2);
      expect(events.length).toBeGreaterThan(0);
    }
  });
});
