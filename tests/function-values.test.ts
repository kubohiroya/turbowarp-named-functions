import {describe, expect, it, vi} from 'vitest';
import {createNamedFunctions, readFunctionRef} from '../src/composition.js';
import {DEFINE_FUNCTION_OPCODE, FUNCTION_REFERENCE_OPCODE, NamedFunctionsExtension} from '../src/extension.js';
import {FUNCTION_VALUES_PORT, type FunctionValuesPort} from '../src/function-value-port.js';
import {FakeRuntime, targetWithFunctions, targetWithSchemas, testSchemaOpcodes, type FunctionHatSpec} from './helpers/fake-runtime.js';

const HAT = 'test_defineFunction';
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  JSON.stringify({type: 'object', properties, required});
const number = {type: 'number'};
const takes = (signature: unknown) => object({f: {'x-function': signature}});

function setup(cat: FunctionHatSpec[], dog: FunctionHatSpec[] = [], schemas: Parameters<typeof targetWithSchemas>[0] = []) {
  const runtime = new FakeRuntime();
  const none = (specs: FunctionHatSpec[]) => specs.map((spec) => ({exportAs: 'none' as const, ...spec}));
  runtime.targets = [
    targetWithFunctions(HAT, none(cat), 'Cat'), targetWithFunctions(HAT, none(dog), 'Dog'), targetWithSchemas(schemas, 'Types')
  ];
  const functions = createNamedFunctions({runtime, functionHatOpcode: HAT, schemaBlockOpcodes: testSchemaOpcodes});
  const [Cat, Dog] = runtime.targets as [typeof runtime.targets[0], typeof runtime.targets[0]];
  const caller = (target = Cat) => ({caller: {target}});
  /** The error of a call, or `started` once its script was asked to start. */
  const tryCall = (name: string | {$function: string; sprite?: string}, args: unknown, target = Cat) => {
    const outcome = functions.callNow(name, args, caller(target));
    if (outcome.state === 'pending') outcome.promise.catch(() => undefined);
    return outcome.state === 'rejected' ? outcome.error.message : 'started';
  };
  return {runtime, functions, Cat, Dog, tryCall};
}

describe('the value of a function', () => {
  it('names the sprite only when no other sprite can call it', () => {
    const {functions, Cat, Dog} = setup([{name: 'all', scope: 'global'}, {name: 'own', scope: 'sprite'}]);
    expect(functions.reference('all', Dog)).toEqual({$function: 'all'});
    expect(functions.reference('own', Cat)).toEqual({$function: 'own', sprite: 'Cat'});
    expect(() => functions.reference('own', Dog)).toThrow('Function own belongs to Cat');
    expect(() => functions.reference('gone', Cat)).toThrow('Unknown function: gone');
  });

  it('is read from JSON or its text, and nothing else', () => {
    expect(readFunctionRef(' {"$function":"a"}')).toEqual({$function: 'a'});
    expect(readFunctionRef({$function: 'a', sprite: 'Cat'})).toEqual({$function: 'a', sprite: 'Cat'});
    for (const other of ['a', '{', '{}', '[]', 1, null, {$function: 1}, {$function: 'a', sprite: 1}]) expect(readFunctionRef(other)).toBeNull();
  });

  it('never stands for a function of the same name in another sprite', () => {
    const {functions, Cat, Dog, tryCall} = setup([{name: 'f', scope: 'sprite'}], [{name: 'f', scope: 'sprite'}]);
    const ref = functions.reference('f', Cat);
    expect(functions.resolve(ref, Cat)?.definition.target).toBe(Cat);
    expect(functions.resolve(JSON.stringify(ref), Cat)?.definition.target).toBe(Cat);
    expect(functions.resolve(ref, Dog)).toBeUndefined();
    expect(tryCall(ref, {}, Dog)).toMatch('Function f belongs to Cat; make it for all sprites');
    expect(tryCall({$function: 'f'}, {})).toBe('Function f belongs to Cat; a function value for it is {"$function":"f","sprite":"Cat"}.');
  });

  it('still works after the function was made available to all sprites', () => {
    const {functions, Cat, Dog} = setup([{name: 'f', scope: 'global'}]);
    expect(functions.resolve({$function: 'f', sprite: 'Cat'}, Cat)?.definition.name).toBe('f');
    expect(functions.resolve({$function: 'f', sprite: 'Dog'}, Dog)).toBeUndefined();
  });
});

describe('arguments as a list', () => {
  it('follow the order of the definition, and extra ones are dropped', async () => {
    const {runtime, functions, Cat} = setup([{name: 'f', scope: 'sprite', schema: object({b: number, a: number})}]);
    const result = functions.call('f', [1, 2, 3], {caller: {target: Cat}});
    const thread = runtime.spawnHatThread(HAT, 'f', Cat);
    expect(functions.matchHat('f', thread)).toBe(true);
    expect(functions.argumentsFor(thread)).toEqual({b: 1, a: 2});
    functions.returnFrom(thread, 0);
    await result;
  });

  it('are checked like named ones, and refused without declared arguments', () => {
    const {tryCall} = setup([{name: 'f', schema: object({a: number, b: number})}, {name: 'free', schema: '{"type":"object"}'}]);
    expect(tryCall('f', [1])).toBe('Invalid arguments for f: $.b is required');
    expect(tryCall('free', [1])).toBe('Invalid arguments for free: $ must be object');
  });
});

describe('the type of a function', () => {
  const compare: FunctionHatSpec = {name: 'compare', schema: object({x: number, y: number}), returns: '{"type":"number"}'};
  const using = (signature: unknown, ...given: FunctionHatSpec[]) =>
    setup([{name: 'use', schema: takes(signature)}, compare, ...given]).tryCall;
  const f = ($function: string) => ({f: {$function}});

  it('matches arguments by position, whatever their names', () => {
    const tryCall = using({args: [number, number], returns: number}, {name: 'one', schema: object({x: number}), returns: '{"type":"integer"}'});
    expect(tryCall('use', f('compare'))).toBe('started');
    expect(tryCall('use', f('one'))).toBe('started');
  });

  it.each([
    ['a missing argument', {args: [number]}, 'it is given 1 argument, but also needs y'],
    ['an argument of another type', {args: [number, {type: 'string'}]}, 'argument y is string, but must be number'],
    ['a result of another type', {returns: {type: 'string'}}, 'its result is number, but must be string'],
    ['a result that is less exact', {returns: {type: 'integer'}}, 'its result is number, but must be integer']
  ])('refuses %s', (_name, signature, issue) => {
    expect(using(signature)('use', f('compare'))).toBe(`Invalid arguments for use: $.f: function compare does not fit: ${issue}`);
  });

  it('refuses a result without a declared type, unless any result will do', () => {
    const silent = {name: 'silent'};
    expect(using({returns: number}, silent)('use', f('silent'))).toMatch('its result has no declared type, but must be number');
    expect(using({returns: {}}, silent)('use', f('silent'))).toBe('started');
    expect(using({}, silent)('use', f('silent'))).toBe('started');
  });

  it('refuses what is not a function, or not one the receiver can call', () => {
    const {tryCall} = setup([{name: 'own', scope: 'sprite'}], [{name: 'use', schema: takes({}), scope: 'global'}]);
    expect(tryCall('use', {f: 'own'})).toMatch('$.f must be a function');
    expect(tryCall('use', f('gone'))).toMatch('$.f: Unknown function: gone');
    // `use` runs as Dog, which could not call it.
    expect(tryCall('use', {f: {$function: 'own', sprite: 'Cat'}})).toMatch('$.f: Function own belongs to Cat');
  });

  it('is checked inside lists, and for functions that take functions', () => {
    const inner = {args: [number], returns: number};
    const {tryCall} = setup([
      {name: 'all', schema: object({fs: {type: 'array', items: {'x-function': inner}}})},
      {name: 'higher', schema: takes({args: [{'x-function': inner}]})},
      {name: 'good', schema: takes(inner)},
      {name: 'bad', schema: takes({args: [], returns: number})},
      {name: 'needsText', schema: takes({args: [{type: 'string'}]})},
      {name: 'inc', schema: object({n: number}), returns: '{"type":"number"}'},
      {name: 'none'}
    ]);
    expect(tryCall('all', {fs: [{$function: 'inc'}]})).toBe('started');
    expect(tryCall('all', {fs: [{$function: 'inc'}, {$function: 'none'}]})).toMatch('$.fs[1]: function none does not fit');
    expect(tryCall('higher', f('good'))).toBe('started');
    expect(tryCall('higher', f('bad'))).toMatch('argument f: it is given 0 arguments, but also needs 1');
    expect(tryCall('higher', f('needsText'))).toMatch('argument f: argument 1 is string, but must be number');
    expect(tryCall('higher', f('inc'))).toMatch('argument n');
  });

  it('is checked for a returned function too', async () => {
    const {runtime, functions, Cat} = setup([{name: 'pick', scope: 'sprite', returns: JSON.stringify({'x-function': {returns: number}})}, compare, {name: 'none'}]);
    const run = async (name: string) => {
      const result = functions.call('pick', {}, {caller: {target: Cat}});
      const settled = result.then(() => 'ok', (error: Error) => error.message);
      const thread = runtime.spawnHatThread(HAT, 'pick', Cat);
      functions.matchHat('pick', thread);
      functions.returnFrom(thread, {$function: name});
      runtime.endThread(thread);
      return settled;
    };
    expect(await run('compare')).toBe('ok');
    expect(await run('none')).toMatch('Invalid return value for pick: $: function none does not fit');
  });

  it('must be well formed, and cannot be asked from a model', () => {
    const errors = (spec: FunctionHatSpec) => setup([spec]).functions.scan().errors.join();
    expect(errors({name: 'f', schema: takes(1)})).toMatch('x-function must be an object');
    expect(errors({name: 'f', schema: takes({args: {}})})).toMatch('x-function.args must be an array');
    expect(errors({name: 'f', schema: takes({args: [{type: 'function'}]})})).toMatch('x-function.args[0].type must be a supported');
    expect(errors({name: 'f', schema: takes({}), exportAs: 'tool'})).toMatch('cannot take a function as an argument');
  });

  it('can be built from blocks', () => {
    const {functions} = setup([], [], [
      {name: 'Point', body: [{kind: 'property', name: 'x', type: 'number'}]},
      {name: 'Args', body: [
        {kind: 'function', name: 'near', args: 'Point, array of number, any', returns: 'boolean'},
        {kind: 'function', name: 'run', args: '', returns: '', presence: 'optional'}
      ]}
    ]);
    expect(functions.schemas().errors).toEqual([]);
    const reference = {type: 'object', properties: {$function: {type: 'string'}, sprite: {type: 'string'}}, required: ['$function']};
    expect(functions.schemas().schemas.find(({name}) => name === 'Args')?.schema).toEqual({
      type: 'object', required: ['near'],
      properties: {
        near: {...reference, 'x-function': {
          args: [{type: 'object', properties: {x: number}, required: ['x']}, {type: 'array', items: number}, {}], returns: {type: 'boolean'}
        }},
        run: {...reference, 'x-function': {args: []}}
      }
    });
    const broken = setup([], [], [{name: 'A', body: [{kind: 'function', name: 'f', args: 'A', returns: ''}]}, {name: 'B', body: [{kind: 'function', name: 'f', args: 'a,,b', returns: ''}]}]);
    expect(broken.functions.schemas().errors.join()).toMatch(/argument 2 of function property "f".*schema reference cycle/su);
  });
});

it('does not start a script for a refused function', () => {
  const {runtime, tryCall} = setup([{name: 'use', schema: takes({})}]);
  const start = vi.spyOn(runtime, 'startHats');
  tryCall('use', {f: {$function: 'gone'}});
  expect(start).not.toHaveBeenCalled();
});

it('is offered to extensions that read the project without running it', () => {
  const runtime = new FakeRuntime();
  runtime.targets = [targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'own', scope: 'sprite', exportAs: 'none'}], 'Cat')];
  const port = () => (runtime as unknown as Record<symbol, FunctionValuesPort | undefined>)[FUNCTION_VALUES_PORT];
  const extension = new NamedFunctionsExtension({runtime});
  expect(port()?.opcode).toBe(FUNCTION_REFERENCE_OPCODE);
  expect(port()?.functionValue('Cat', 'own')).toBe('{"$function":"own","sprite":"Cat"}');
  expect(port()?.functionValue('Cat', 'gone')).toBeUndefined();
  expect(port()?.functionValue('Dog', 'own')).toBeUndefined();
  extension.dispose();
  expect(port()).toBeUndefined();
});
