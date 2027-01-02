import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {NamedFunctionsExtension} from '../src/extension.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import {each, item, join, log, own, runOnVm, vmPath, wait, type Block} from './helpers/run-on-vm.js';

type Json = Record<string, unknown>;

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {
      COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'
    },
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('try', () => {
  it('is declared last as a block with two branches, after the entry that keeps the compiler away', () => {
    const {blocks} = new NamedFunctionsExtension({runtime: new FakeRuntime()}).getInfo() as {blocks: Json[]};
    const [first, last, ...more] = blocks.filter(({opcode}) => opcode === 'tryCatch');
    expect(first).toMatchObject({blockType: 'reporter', hideFromPalette: true});
    expect(last).toMatchObject({blockType: 'conditional', branchCount: 2, text: ['try', 'if it fails']});
    expect(more).toEqual([]);
  });

  it('reports nothing about an error elsewhere, and says why', () => {
    const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
    expect(extension.caughtError({PART: 'message'}, {thread: {}})).toBe('');
    expect(extension.lastError()).toBe('caught error can only be used after an error, in the lower part of try.');
  });
});

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('try, on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  const run = (statements: Block[], definitions: Block[][] = []) => runOnVm(statements, {compiler, port, definitions});
  const attempt = (body: Block[], otherwise: Block[]): Block => ({...own('tryCatch'), body, otherwise});
  const raise = (VALUE: string | Block) => own('throwError', {VALUE});
  const caught = (part = 'message') => own('caughtError', {}, {PART: [part, null]});
  const call = (NAME: string, ARGS: string | Block = '{}') => own('callFunction', {NAME, ARGS});
  const define = (name: string, ...body: Block[]): Block[] => [
    own('defineFunction', {NAME: name, DESCRIPTION: name, SCHEMA: '{"type":"object"}', RETURNS: ''},
      {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}),
    ...body
  ];
  const needsNumber = (name: string): Block[] => {
    const [hat, ...rest] = define(name, own('returnValue', {VALUE: own('functionArgument', {PATH: 'n'})}));
    const SCHEMA = JSON.stringify({type: 'object', properties: {n: {type: 'number'}}, required: ['n']});
    return [{...hat!, inputs: {...hat!.inputs, SCHEMA}}, ...rest];
  };
  const repeat = (TIMES: string, ...body: Block[]): Block => ({op: 'control_repeat', inputs: {TIMES}, body});
  const when = (left: Block, right: string, ...body: Block[]): Block =>
    ({op: 'control_if', inputs: {CONDITION: {op: 'operator_equals', inputs: {OPERAND1: left, OPERAND2: right}}}, body});

  it('skips the lower blocks without an error, and may be empty', async () => {
    expect(await run([attempt([log('a')], [log('never')]), attempt([], [log('never')]), log('after')])).toEqual(['a', 'after', '']);
    expect(await run([{...own('tryCatch'), body: [raise('x')]}, log('after')])).toEqual(['after', '']);
  });

  it('goes on in the lower blocks from loops, ifs and waits', async () => {
    expect(await run([
      attempt([repeat('3', wait, each('[1,2]', when(item, '2', raise('two')), log(item))), log('never')], [log(caught())]), log('after')
    ])).toEqual([1, 'two', 'after', '']);
  });

  it('starts anew in each round of a loop, and keeps its item', async () => {
    expect(await run([each('["a","b","c"]', attempt([each('[1]', when(own('currentItem'), '1', raise('x')))], [log(item)]))]))
      .toEqual(['a', 'b', 'c', '']);
  });

  it('tells about what was thrown', async () => {
    const parts = [log(caught()), log(caught('code')), log(caught('value'))];
    expect(await run([attempt([raise('oops')], parts)])).toEqual(['oops', 'THROWN', 'oops', '']);
    const box = '{"code":"EMPTY","message":"The box is empty","box":7}';
    expect(await run([attempt([raise(box)], parts)])).toEqual(['The box is empty', 'EMPTY', box, '']);
    expect(await run([attempt([raise('[1,2]')], parts)])).toEqual(['[1,2]', 'THROWN', '[1,2]', '']);
  });

  it('nests, and throws a caught error again', async () => {
    expect(await run([
      attempt([
        attempt([raise('{"code":"A","message":"first"}')], [log(caught()), attempt([raise('second')], [log(caught())]), log(caught()), raise(caught('value'))]),
        log('never')
      ], [log(join('outer ', caught('code')))])
    ])).toEqual(['first', 'second', 'first', 'outer A', '']);
  });

  it('catches what a custom block throws, which cannot see the error itself', async () => {
    const custom = (proccode: string, ...body: Block[]) => {
      const mutation = {tagName: 'mutation', children: [], proccode, argumentids: '[]', warp: 'false'};
      return {
        call: {op: 'procedures_call', mutation} as Block,
        script: [{op: 'procedures_definition', inputs: {custom_block: {
          op: 'procedures_prototype', mutation: {...mutation, argumentnames: '[]', argumentdefaults: '[]'}
        }}}, ...body] as Block[]
      };
    };
    const thrower = custom('thrower', repeat('2', raise('inside')), log('never'));
    const reader = custom('reader', log(join('[', caught())));
    expect(await run([attempt([thrower.call, log('never')], [log(caught()), reader.call])], [thrower.script, reader.script]))
      .toEqual(['inside', '[', 'caught error can only be used after an error, in the lower part of try.']);
  });

  it('catches a call that fails, before the block that wanted its result', async () => {
    expect(await run([attempt([log(join('never ', call('nobody')))], [log(caught('code')), log(caught('value'))])]))
      .toEqual(['NOT_FOUND', expect.stringContaining('"code":"NOT_FOUND"') as string, '']);
    expect(await run([attempt([log(call('f', '{"n":"x"}'))], [log(caught('code'))])], [needsNumber('f')])).toEqual(['INVALID_ARGUMENTS', '']);
  });

  it('catches what a function throws, through the functions in between, which end', async () => {
    const definitions = [
      define('inner', log('in'), raise('{"code":"DEEP","message":"deep"}'), log('never')),
      define('middle', log(call('inner')), log('never')),
      define('slow', wait, log(call('middle')), log('never'))
    ];
    for (const name of ['inner', 'middle', 'slow']) {
      expect(await run([repeat('2', attempt([log(call(name)), log('never')], [log(caught('code'))])), log('after')], definitions))
        .toEqual(['in', 'DEEP', 'in', 'DEEP', 'after', '']);
    }
  });

  it('catches in a function, whose call then succeeds', async () => {
    const definitions = [
      define('inner', raise('x')),
      define('safe', attempt([log(call('inner'))], [own('returnValue', {VALUE: join('caught ', caught())})]), log('never'))
    ];
    expect(await run([attempt([log(call('safe'))], [log('never')]), log(call('safe'))], definitions)).toEqual(['caught x', 'caught x', '']);
  });

  it('lets a script without try go on as before, with an empty result', async () => {
    const definitions = [define('inner', raise('x'), log('never')), define('middle', log(join('[', call('inner'))), own('returnValue', {VALUE: 'on'}))];
    expect(await run([log(call('middle')), log(join('[', call('inner')))], definitions)).toEqual(['[', 'on', '[', 'x']);
  });

  it('ends only its own script when nothing catches the error', async () => {
    expect(await run([wait, wait, wait, log('on')], [[{op: 'event_whenflagclicked'}, log('other'), raise('x'), log('never')]]))
      .toEqual(['other', 'on', 'x']);
  });

  it('keeps what a function for items throws, and catches the other failures of these blocks', async () => {
    const values = (name: string): Block => own('functionReference', {}, {FUNCTION: [name, null]});
    const named = (name: string, LIST: string) => own('arrayWithFunction', {LIST, FUNCTION: values(name)}, {METHOD: ['map', null]});
    expect(await run([attempt([log(named('f', '[1,2]'))], [log(caught('value'))])],
      [[...needsNumber('f').slice(0, 1), raise('{"code":"ITEM"}')]])).toEqual(['{"code":"ITEM"}', '']);
    const message = expect.stringContaining('Invalid arguments for f') as string;
    expect(await run([attempt([log(named('f', '["x"]'))], [log(caught())])], [needsNumber('f')])).toEqual([message, '']);
    // The compiler calls `f` directly from `outer`.
    expect(await run([attempt([log(call('outer'))], [log(caught())])], [needsNumber('f'), define('outer', log(named('f', '["x"]')), log('never'))]))
      .toEqual([message, '']);
  });

  it('catches the error of a result that it awaits', async () => {
    const started = own('startFunction', {NAME: 'f', ARGS: '{}'});
    expect(await run([attempt([log(own('awaitResult', {PROMISE: started})), log('never')], [log(caught())])], [define('f', wait, raise('late'))]))
      .toEqual(['late', '']);
  });

  it('can be left with break and continue', async () => {
    expect(await run([each('[1,2,3]', attempt([when(item, '2', raise('x')), log(item), own('continueLoop')], [own('breakLoop')]), log('never')), log('after')]))
      .toEqual([1, 'after', '']);
  });

  it('comes back from a deep recursion', async () => {
    const n = own('functionArgument', {PATH: 'n'});
    const down: Block = {op: 'operator_subtract', inputs: {NUM1: n, NUM2: '1'}};
    const deep = define('deep', when(n, '0', raise('bottom')), log(call('deep', join('{"n":', join(down, '}')))), log('never'));
    expect(await run([attempt([log(call('deep', '{"n":200}'))], [log(caught())])], [deep])).toEqual(['bottom', '']);
  });
});
