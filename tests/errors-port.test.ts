// What fails in the blocks of other extensions, on a real VM.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ERRORS_PORT, type ErrorsPort} from '../src/errors-port.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {BlockUtilityLike} from '../src/runtime-types.js';
import {FakeRuntime} from './helpers/fake-runtime.js';
import {join, log, own, runOnVm, vmPath, wait, type Block} from './helpers/run-on-vm.js';

beforeEach(() => {
  vi.stubGlobal('Scratch', {
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional', XML: 'xml'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean', IMAGE: 'image'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
  });
});
afterEach(() => vi.unstubAllGlobals());

it('offers the port until the extension goes, and puts the runtime back', () => {
  const runtime = new FakeRuntime() as FakeRuntime & {getOpcodeFunction?: unknown; [ERRORS_PORT]?: ErrorsPort};
  const original = () => undefined;
  runtime.getOpcodeFunction = original;
  const extension = new NamedFunctionsExtension({runtime});
  expect(runtime[ERRORS_PORT]?.catches(undefined)).toBe(false);
  expect(runtime[ERRORS_PORT]?.catches({})).toBe(false);
  extension.dispose();
  expect(runtime[ERRORS_PORT]).toBeUndefined();
  expect(runtime.getOpcodeFunction).toBe(original);
});

describe.skipIf(!vmPath).each([
  {compiler: true, port: true},
  {compiler: false, port: true},
  {compiler: true, port: false},
  {compiler: false, port: false}
])('failures of other extensions (compiler: $compiler, Plus port: $port)', ({compiler, port}) => {
  const later = () => new Promise((resolve) => setTimeout(resolve, 0));
  const block = (opcode: string, blockType: string) => ({opcode, blockType, text: opcode, arguments: {}});
  const other = {
    getInfo: () => ({id: 'other', name: 'Other', blocks: [
      block('throws', 'command'), block('throwsValue', 'reporter'), block('rejects', 'command'), block('rejectsValue', 'reporter'),
      block('works', 'reporter'), block('asks', 'reporter')
    ]}),
    throws: () => { throw Object.assign(new Error('thrown'), {code: 'OWN_CODE'}); },
    throwsValue: () => { throw new Error('thrown value'); },
    rejects: async () => { await later(); throw new Error('rejected'); },
    rejectsValue: async () => { await later(); throw new Error('rejected value'); },
    works: async () => { await later(); return 'fine'; },
    /** Handles its failures itself, unless they are caught. */
    asks: (_args: object, {thread}: BlockUtilityLike) => {
      const runtime = (thread!.target as unknown as {runtime: {[ERRORS_PORT]?: ErrorsPort}}).runtime;
      if (runtime[ERRORS_PORT]?.catches(thread)) throw new Error('asked');
      return 'handled';
    }
  };
  const of = (opcode: string): Block => ({op: `other_${opcode}`});
  const run = (statements: Block[], definitions: Block[][] = []) => runOnVm(statements, {compiler, port, definitions, extensions: {other}});
  const attempt = (body: Block[], otherwise: Block[]): Block => ({...own('tryCatch'), body, otherwise});
  const caught = (part = 'message') => own('caughtError', {}, {PART: [part, null]});

  it('catches what is thrown and what is rejected, in commands and in values', async () => {
    for (const [body, message] of [
      [of('throws'), 'thrown'], [log(join('[', of('throwsValue'))), 'thrown value'],
      [of('rejects'), 'rejected'], [log(join('[', of('rejectsValue'))), 'rejected value'], [log(of('asks')), 'asked']
    ] as const) {
      expect(await run([attempt([log(of('works')), body, log('never')], [log(caught())]), log('after')])).toEqual(['fine', message, 'after', '']);
    }
  });

  it('catches it from a function, with the error as a value', async () => {
    const define = (name: string, ...body: Block[]): Block[] => [
      own('defineFunction', {NAME: name, DESCRIPTION: name, SCHEMA: '{"type":"object"}', RETURNS: ''},
        {SCOPE: ['sprite', null], EXPORT: ['none', null], RUN: ['instant', null]}), ...body
    ];
    for (const [opcode, message] of [['throwsValue', 'thrown value'], ['rejectsValue', 'rejected value'], ['asks', 'asked']] as const) {
      expect(await run([attempt([log(own('callFunction', {NAME: 'f', ARGS: '{}'}))], [log(caught('value'))])],
        [define('f', log(of(opcode)), log('never'))])).toEqual([JSON.stringify({code: 'CALL_FAILED', message}), '']);
    }
  });

  it('tells the code that the error has', async () => {
    expect(await run([attempt([of('throws')], [log(caught('code'))]), attempt([of('rejects')], [log(caught('code'))])])).toEqual(['OWN_CODE', 'CALL_FAILED', '']);
  });

  it('leaves a script without try as it was', async () => {
    expect(await run([log(of('rejectsValue')), log(of('asks')), wait, log('on')])).toEqual(['Error: rejected value', 'handled', 'on', '']);
    expect(await run([attempt([log('a')], []), log(of('asks')), log(of('rejectsValue'))])).toEqual(['a', 'handled', 'Error: rejected value', '']);
  });
});
