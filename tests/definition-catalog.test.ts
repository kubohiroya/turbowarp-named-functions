import {describe, expect, it} from 'vitest';
import {createNamedFunctions} from '../src/composition.js';
import {outcomeToPromise} from '../src/function-dispatcher.js';
import type {RuntimeTarget} from '../src/runtime-types.js';
import {FakeRuntime, targetWithFunctions, targetWithSchemas, testSchemaOpcodes} from './helpers/fake-runtime.js';

const OPCODE = 'consumer_defineFunction';

/** Gives a target a block table with a version, as the VM has, and counts how often all its blocks are read. */
function versioned(target: RuntimeTarget) {
  let reads = 0;
  target.blocks._blocks = new Proxy(target.blocks._blocks, {
    ownKeys(blocks) {
      reads += 1;
      return Reflect.ownKeys(blocks);
    }
  });
  target.blocks._cache = {scripts: {}};
  return {
    target,
    reads: () => reads,
    /** What `Blocks.resetCache` of the VM does. */
    resetCache: () => {
      target.blocks._cache!.scripts = {};
    },
    rename: (hat: string, name: string) => {
      target.blocks._blocks[`${hat}_NAME`]!.fields!.TEXT!.value = name;
    }
  };
}

function setup() {
  const runtime = new FakeRuntime();
  const sprite = versioned(targetWithFunctions(OPCODE, [
    {name: 'add', schema: 'Args', returns: 'Args', scope: 'global'},
    {name: 'own', scope: 'sprite', exportAs: 'none'}
  ]));
  const schemas = versioned(targetWithSchemas([{name: 'Args', body: [{kind: 'property', name: 'a', type: 'number'}]}], 'Schemas'));
  runtime.targets = [sprite.target, schemas.target];
  const functions = createNamedFunctions({runtime, functionHatOpcode: OPCODE, schemaBlockOpcodes: testSchemaOpcodes});
  const names = () => functions.scan().functions.map(({name}) => name);
  return {runtime, sprite, schemas, functions, names};
}

describe('keeping the definitions', () => {
  it('reads the blocks once for any number of uses', () => {
    const {runtime, sprite, schemas, functions} = setup();
    functions.scan();
    const [before, schemasBefore] = [sprite.reads(), schemas.reads()];
    expect(before).toBeGreaterThan(0);
    const thread = runtime.spawnThread('caller', sprite.target);
    for (let count = 0; count < 20; count += 1) {
      expect(functions.callNow('add', {a: 'wrong'}, {caller: thread}).state).toBe('rejected');
      const outcome = functions.callNow('add', {a: count}, {caller: thread});
      expect(outcome.state).toBe('pending');
      outcomeToPromise(outcome).catch(() => undefined);
      expect(functions.isDefined('own', sprite.target)).toBe(true);
      expect(functions.isDefined('missing')).toBe(false);
      functions.reference('add');
      functions.schemas();
      functions.tools();
      functions.visible(sprite.target);
    }
    functions.cancelAll('done');
    expect([sprite.reads(), schemas.reads()]).toEqual([before, schemasBefore]);
  });

  it('does not read again when clones come and go, and a clone finds the functions of its sprite', () => {
    const {runtime, sprite, functions} = setup();
    functions.scan();
    const before = sprite.reads();
    const clone: RuntimeTarget = {...sprite.target, id: 'clone', isOriginal: false};
    runtime.targets.splice(1, 0, clone);
    expect(functions.resolve('own', clone)?.runAs).toBe(clone);
    runtime.targets.splice(1, 1);
    expect(functions.isDefined('own', clone)).toBe(true);
    expect(sprite.reads()).toBe(before);
  });

  it.each(['resetCache', 'PROJECT_CHANGED', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'])('reads a changed block after %s', (signal) => {
    const {runtime, sprite, functions, names} = setup();
    expect(names()).toEqual(['add', 'own']);
    sprite.rename('hat0', 'plus');
    if (signal === 'resetCache') sprite.resetCache();
    else runtime.emit(signal);
    expect(names()).toEqual(['own', 'plus']);
    expect(functions.isDefined('add')).toBe(false);
    expect(functions.isDefined('plus')).toBe(true);
  });

  it('follows a schema that changed in another sprite', () => {
    const {schemas, functions} = setup();
    expect(functions.scan().functions[0]!.parameters.properties).toEqual({a: {type: 'number'}});
    schemas.target.blocks._blocks.schemaHat0_body0!.fields!.TYPE!.value = 'string';
    schemas.resetCache();
    expect(functions.scan().functions[0]!.parameters.properties).toEqual({a: {type: 'string'}});
  });

  // The VM adds, removes, and renames sprites without a report at that moment.
  it('follows the sprites without any event', () => {
    const {runtime, sprite, functions, names} = setup();
    const own = () => functions.reference('own', sprite.target);
    expect(own()).toEqual({$function: 'own', sprite: 'Sprite1'});
    sprite.target.getName = () => 'Renamed';
    expect(own()).toEqual({$function: 'own', sprite: 'Renamed'});

    const added = versioned(targetWithFunctions(OPCODE, [{name: 'add', scope: 'global'}, {name: 'more', scope: 'global'}], 'Added'));
    runtime.targets.push(added.target);
    expect(names()).toEqual(['add', 'more', 'own']);
    expect(functions.scan().errors).toEqual([expect.stringMatching(/^Added .*already defined in Renamed/u)]);
    runtime.targets.reverse();
    expect(functions.scan().errors).toEqual([expect.stringMatching(/^Renamed .*already defined in Added/u)]);
    runtime.targets.shift();
    expect(names()).toEqual(['add', 'own']);
  });

  it('follows a block table that was replaced', () => {
    const {sprite, names} = setup();
    expect(names()).toEqual(['add', 'own']);
    sprite.target.blocks._blocks = targetWithFunctions(OPCODE, [{name: 'other'}]).blocks._blocks;
    expect(names()).toEqual(['other']);
  });

  it('does not keep the empty project from before loading', () => {
    const {runtime, names} = setup();
    const {targets} = runtime;
    runtime.targets = [];
    expect(names()).toEqual([]);
    runtime.targets = targets;
    expect(names()).toEqual(['add', 'own']);
  });

  it('keeps nothing where the block tables have no version', () => {
    const {sprite, names} = setup();
    delete sprite.target.blocks._cache;
    expect(names()).toEqual(['add', 'own']);
    sprite.rename('hat0', 'plus');
    expect(names()).toEqual(['own', 'plus']);
  });

  it('is not affected by changes to what it returned', () => {
    const {sprite, functions} = setup();
    const expected = JSON.stringify([functions.tools(), functions.schemas()]);
    const ruin = (schema: Record<string, unknown> | undefined) => {
      expect(schema).toBeDefined();
      schema!.type = 'string';
      delete (schema!.properties as Record<string, unknown> | undefined)?.a;
    };
    const definitions = () => [
      functions.scan().functions[0]!, functions.visible(sprite.target)[1]!, functions.resolve('add')!.definition
    ];
    for (const definition of definitions()) {
      expect(definition.name).toBe('add');
      ruin(definition.parameters);
      ruin(definition.returns);
      definition.name = 'ruined';
    }
    ruin(functions.tools()[0]!.parameters);
    ruin(functions.schemas().schemas[0]!.schema);
    for (const scan of [functions.scan(), functions.schemas()]) scan.errors.push('ruined');
    functions.scan().functions.length = 0;
    functions.schemas().schemas.length = 0;

    expect(JSON.stringify([functions.tools(), functions.schemas()])).toBe(expected);
    expect(functions.callNow('add', {})).toMatchObject({state: 'rejected', error: {message: expect.stringContaining('$.a is required')}});
    const outcome = functions.callNow('add', {a: 1});
    expect(outcome.state).toBe('pending');
    outcomeToPromise(outcome).catch(() => undefined);
    functions.cancelAll('done');
  });

  it('stops listening when released', () => {
    const {runtime, functions} = setup();
    const removed: string[] = [];
    runtime.off = (event) => void removed.push(event);
    functions.release();
    expect(removed).toEqual(expect.arrayContaining(['PROJECT_CHANGED', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']));
  });
});
