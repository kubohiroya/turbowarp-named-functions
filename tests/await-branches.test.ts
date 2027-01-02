import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import {readFunctionRef} from '../src/function-reference.js';
import {FakeRuntime} from './helpers/fake-runtime.js';

const ID = 'kubohiroyanamedfunctions';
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

describe('await … then', () => {
  it('is a block with two scripts that is not a loop, and its values have no monitor', () => {
    const {blocks} = new NamedFunctionsExtension({runtime: new FakeRuntime()}).getInfo() as {blocks: Json[]};
    const find = (opcode: string) => blocks.find((block) => block.opcode === opcode);
    expect(find('awaitBranches')).toMatchObject({
      blockType: 'conditional', branchCount: 2, text: ['await [PROMISE], then', 'if it fails']
    });
    for (const opcode of ['awaitedResult', 'awaitedError']) expect(find(opcode)).toMatchObject({disableMonitor: true});
  });

  it('has nothing to report outside a script', () => {
    const extension = new NamedFunctionsExtension({runtime: new FakeRuntime()});
    expect([extension.awaitedResult({}), extension.awaitedError({}, {thread: {}})]).toEqual(['', '']);
  });

  it('keeps only what is an outcome in a function value', () => {
    const read = (awaited: unknown) => readFunctionRef({$function: 'f', with: {awaited}})?.with;
    expect(read({value: null})).toEqual({awaited: {value: null}});
    expect(read({error: 'no'})).toEqual({awaited: {error: 'no'}});
    for (const other of [{}, 'x', null, {error: 1}]) expect(read(other)).toBeUndefined();
  });
});

// See vm-integration.test.ts for SCRATCH_VM_PATH.
const vmPath = process.env.SCRATCH_VM_PATH;

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('await … then, on a real VM (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  type Input = string | Block;
  type Block = {
    op: string; inputs?: Record<string, Input>; fields?: Record<string, [string, string | null]>;
    body?: Block[]; body2?: Block[]; mutation?: Json;
  };
  const own = (opcode: string, inputs: Block['inputs'] = {}, fields: Block['fields'] = {}): Block => ({op: `${ID}_${opcode}`, inputs, fields});
  const log = (ITEM: Input): Block => ({op: 'data_addtolist', inputs: {ITEM}, fields: {LIST: ['log', 'l-log']}});
  const join = (STRING1: Input, STRING2: Input): Block => ({op: 'operator_join', inputs: {STRING1, STRING2}});
  const wait = (DURATION = '0'): Block => ({op: 'control_wait', inputs: {DURATION}});
  const repeat = (TIMES: string, ...body: Block[]): Block => ({op: 'control_repeat', inputs: {TIMES}, body});
  const start = (NAME: Input, ARGS: Input = '{}') => own('startFunction', {NAME, ARGS});
  const awaiting = (PROMISE: Input, body: Block[], body2: Block[] = []): Block => ({...own('awaitBranches', {PROMISE}), body, body2});
  const result = own('awaitedResult');
  const reason = own('awaitedError');
  const give = (VALUE: Input) => own('returnValue', {VALUE});
  const fail = (VALUE: Input) => own('throwError', {VALUE});
  const trying = (body: Block[], body2: Block[]): Block => ({...own('tryCatch'), body, body2});
  const caught = (part: string) => own('caughtError', {}, {PART: [part, null]});
  const define = (NAME: string, ...body: Block[]): Block[] => [
    own('defineFunction', {NAME, DESCRIPTION: NAME, SCHEMA: '{"type":"object"}', RETURNS: ''},
      {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}),
    ...body
  ];
  const definitions = [
    define('now', log('started'), give('{"n":1}')),
    define('later', log('started'), wait(), give('later')),
    define('echo', wait(), give(own('functionArgument', {PATH: 'v'}))),
    define('broken', wait(), fail('no luck'), log('never')),
    define('coded', fail('{"code":"EMPTY","message":"no box"}')),
    define('nothing')
  ];

  /** Runs the statements and returns what they logged. */
  async function run(statements: Block[], more: Block[][] = [], until = 'end'): Promise<unknown[]> {
    const blocks: Record<string, Json> = {};
    let count = 0;
    const add = ({op, inputs = {}, fields = {}, body, body2, mutation}: Block, parent: string | null): string => {
      const id = `b${count++}`;
      const saved: Json = {};
      blocks[id] = {opcode: op, next: null, parent, inputs: saved, fields, shadow: false, topLevel: parent === null, x: 0, y: 0, ...(mutation ? {mutation} : {})};
      for (const [name, input] of Object.entries(inputs)) {
        saved[name] = typeof input === 'string' ? [1, [10, input]] : [3, add(input, id), [10, '']];
      }
      if (body?.length) saved.SUBSTACK = [2, stack(body, id)];
      if (body2?.length) saved.SUBSTACK2 = [2, stack(body2, id)];
      return id;
    };
    const stack = (list: Block[], parent: string | null): string => {
      const ids: string[] = [];
      for (const block of list) {
        const id = add(block, ids.at(-1) ?? parent);
        if (ids.length > 0) blocks[ids.at(-1)!]!.next = id;
        ids.push(id);
      }
      return ids[0]!;
    };
    for (const definition of [...definitions, ...more]) stack(definition, null);
    stack([{op: 'event_whenflagclicked'}, ...statements, log('end')], null);

    const asset = 'cd21514d0531fdffb22204e0ec5ed84a';
    const base = {
      variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
      costumes: [{name: 'c', assetId: asset, md5ext: `${asset}.svg`, dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
    };
    const vm = new (createRequire(import.meta.url)(vmPath as string) as new () => any)(); // eslint-disable-line @typescript-eslint/no-explicit-any
    vm.setCompilerOptions({enabled: compiler});
    if (!port) vm.runtime.getThreadExecutionPort = undefined;
    const extension = new NamedFunctionsExtension({runtime: vm.runtime, ...compilerOf(vm)});
    vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
    try {
      await vm.loadProject({
        targets: [
          {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
          {
            ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
            draggable: false, rotationStyle: 'all around', lists: {'l-log': ['log', []]}, variables: {'v-p': ['p', '']}
          }
        ],
        monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
      });
      const logged = () => vm.runtime.getSpriteTargetByName('S').lookupVariableByNameAndType('log', 'list').value as unknown[];
      vm.runtime.greenFlag();
      const steps = async (most: number, done: () => boolean) => {
        for (let step = 0; step < most && !done(); step++) {
          vm.runtime._step();
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      };
      await steps(300, () => logged().at(-1) === until);
      expect(logged().at(-1)).toBe(until);
      if (until !== 'end') {
        vm.runtime.stopAll();
        await steps(20, () => false);
        return logged();
      }
      // Nothing may still be running, such as a function started twice.
      await steps(20, () => false);
      expect(logged().at(-1)).toBe('end');
      expect(vm.runtime.threads).toHaveLength(0);
      return logged().slice(0, -1);
    } finally {
      extension.dispose();
      vm.quit();
    }
  }

  it('runs every block of the first script with the result, and starts the function once', async () => {
    const body = [log('first'), log(result), log(join('[', reason)), wait(), log(result)];
    expect(await run([awaiting(start('now'), body, [log('never')]), log(join('after', result))]))
      .toEqual(['started', 'first', '{"n":1}', '[', '{"n":1}', 'after']);
    expect(await run([awaiting(start('later'), body, [log('never')])]))
      .toEqual(['started', 'first', 'later', '[', 'later']);
  });

  it('runs every block of the second script with the reason of a failure', async () => {
    const other = [log('failed'), log(reason), log(join('[', result)), wait(), log(own('lastError'))];
    expect(await run([awaiting(start('broken'), [log('never')], other), log(join('after', reason))]))
      .toEqual(['failed', 'no luck', '[', 'no luck', 'after']);
    expect(await run([awaiting(start('coded'), [], [log(reason)])])).toEqual(['no box']);
    expect(await run([awaiting(start('unknown'), [], [log(reason)])])).toEqual([expect.stringContaining('unknown')]);
  });

  it('says why when the input is not a started call', async () => {
    const reasons = (input: Input) => run([awaiting(input, [log('never')], [log(reason)])]);
    expect(await reasons('5')).toEqual(['Unknown or expired promise reference.']);
    expect(await reasons(start('now', 'not JSON'))).toEqual(['ARGS must be JSON text, for example {"a":1}.']);
  });

  it('goes on after the block when the script to run is empty, also as the last block of others', async () => {
    const inIf = (...body: Block[]): Block => ({op: 'control_if', inputs: {CONDITION: {op: 'operator_not'}}, body});
    expect(await run([
      awaiting(start('nothing'), [], [log('never')]),
      awaiting(start('broken'), [log('never')]),
      repeat('2', log('round'), inIf(awaiting(start('later'), []))),
      repeat('2', awaiting(start('later'), [log(result)]))
    ])).toEqual(['round', 'started', 'round', 'started', 'started', 'later', 'started', 'later']);
  });

  it('keeps the outcomes of nested blocks apart', async () => {
    const echo = (value: Input) => start('echo', join('{"v":"', join(value, '"}')));
    expect(await run([
      awaiting(echo('outer'), [
        // The input of the inner block still means the outer one.
        awaiting(echo(join(result, '+')), [log(result)]),
        log(result),
        awaiting(start('broken'), [], [log(reason), log(join('[', result))]),
        log(join(result, reason))
      ])
    ])).toEqual(['outer+', 'outer', 'no luck', '[', 'outer']);
  });

  it('waits for calls that were started together, through a variable', async () => {
    const p: Block = {op: 'data_variable', fields: {VARIABLE: ['p', 'v-p']}};
    expect(await run([
      {op: 'data_setvariableto', inputs: {VALUE: start('later')}, fields: {VARIABLE: ['p', 'v-p']}},
      log('meanwhile'),
      awaiting(p, [log(result)]),
      // A reference can be awaited again.
      awaiting(p, [log(result)])
    ])).toEqual(expect.arrayContaining(['meanwhile', 'later', 'later']));
  });

  it('takes a function started with one input per argument', async () => {
    const startWith = (name: string, type: string, value?: Input): Block => ({
      ...own('startFunctionWithInputs', value === undefined ? {} : {ARG1: value}),
      mutation: {tagName: 'mutation', children: [], blockInfo: {
        opcode: 'startFunctionWithInputs', blockType: 'reporter', isDynamic: true, text: 'start', arguments: {},
        namedFunction: {name, parameters: [{input: 'ARG1', name: 'v', type}]}
      }}
    });
    expect(await run([
      // Two in one statement, each with its own arguments.
      log(own('awaitAll', {PROMISES: join('[', join(startWith('echo', 'number', '1'), join(',', join(startWith('echo', 'string', 'x'), ']'))))})),
      awaiting(startWith('echo', 'string', join('a', 'b')), [log(result)]),
      awaiting(startWith('broken', 'number', '1'), [log('never')], [log(reason)]),
      awaiting(startWith('gone', 'number', '1'), [log('never')], [log(join('no ', own('awaitedError')))])
    ])).toEqual(['[1,"x"]', 'ab', 'no luck', expect.stringMatching(/^no .*gone/)]);
  });

  it('works in a function, where it can return and fail', async () => {
    const more = [
      define('wrap', awaiting(start('later'), [give(join('got ', result))], [give('never')]), log('never')),
      define('rethrow', awaiting(start('broken'), [], [fail(join('because: ', reason))]), log('never'))
    ];
    const call = (NAME: string) => own('callFunction', {NAME, ARGS: '{}'});
    expect(await run([log(call('wrap')), log(join('[', call('rethrow'))), log(own('lastError'))], more))
      .toEqual(['started', 'got later', '[', 'because: no luck']);
    expect(await run([log(own('awaitAll', {PROMISES: join('[', join(start('broken'), ']'))}))]))
      .toEqual(['[{"$error":"no luck"}]']);
  });

  it('keeps a failure from a try around it, which still gets what is thrown inside', async () => {
    expect(await run([
      trying([awaiting(start('broken'), [], [log(reason)]), log('on')], [log('never')]),
      trying([awaiting(start('later'), [fail(join('not ', result))]), log('never')], [log(caught('message'))]),
      trying([awaiting(start('broken'), [], [fail(reason), log('never')])], [log(caught('code'))]),
      // A try inside gets what is thrown there, and the block still has its result.
      awaiting(start('later'), [trying([fail('x')], [log(caught('message'))]), log(result)]),
      trying([log(own('awaitResult', {PROMISE: start('broken')})), log('never')], [log(caught('message'))])
    ])).toEqual(['no luck', 'on', 'started', 'not later', 'THROWN', 'started', 'x', 'later', 'no luck']);
  });

  it('is read by an anonymous function in the block', async () => {
    const anonymous = (...body: Block[]): Block => ({...own('anonymousFunction', {PARAMETERS: 'x'}), body});
    const call = (NAME: Block) => own('callFunction', {NAME, ARGS: '[1]'});
    expect(await run([
      awaiting(start('later'), [log(call(anonymous(wait(), give(join('in ', result)))))]),
      awaiting(start('now'), [log(call(anonymous(give(call(anonymous(give(result)))))))]),
      awaiting(start('broken'), [], [log(call(anonymous(give(reason))))])
    ])).toEqual(['started', 'in later', 'started', '{"n":1}', 'no luck']);
  });

  it('runs neither script once the project was stopped', async () => {
    const more = [define('long', wait('0.05'), give('1'))];
    expect(await run([log('go'), awaiting(start('long'), [log('never')], [log('never')])], more, 'go')).toEqual(['go']);
  });
});
