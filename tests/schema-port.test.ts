import {expect, it} from 'vitest';
import {NamedFunctionsExtension, SCHEMA_BLOCK_OPCODES} from '../src/extension.js';
import {SCHEMAS_PORT, type SchemasPort} from '../src/schema-port.js';
import {FakeRuntime, targetWithSchemas} from './helpers/fake-runtime.js';

it('offers the schemas of the project to other extensions, by name or as JSON text', () => {
  const runtime = new FakeRuntime();
  runtime.targets = [targetWithSchemas([
    {name: 'Player', body: [{kind: 'property', name: 'name', type: 'string'}]}
  ], 'Stage', SCHEMA_BLOCK_OPCODES)];
  const port = () => (runtime as unknown as Record<symbol, SchemasPort | undefined>)[SCHEMAS_PORT];
  const extension = new NamedFunctionsExtension({runtime});
  const player = {type: 'object', properties: {name: {type: 'string'}}, required: ['name']};
  expect(port()?.schema('Player')).toEqual(player);
  expect(port()?.schema(' Player@1.0.0 ')).toEqual(player);
  // The items of a list need not be objects, unlike the arguments of a function.
  expect(port()?.schema('{"type":"array","items":{"type":"number"}}')).toEqual({type: 'array', items: {type: 'number'}});
  expect(() => port()?.schema('Gone')).toThrow('schema refers to unknown schema "Gone"');
  expect(() => port()?.schema('{"type":"text"}')).toThrow('schema.type must be a supported JSON Schema type');

  // An edited definition is read at the next question, and a broken one says why.
  runtime.targets = [targetWithSchemas([{name: 'Player', version: '1'}], 'Stage', SCHEMA_BLOCK_OPCODES)];
  expect(() => port()?.schema('Player')).toThrow('must be a complete SemVer value');
  extension.dispose();
  expect(port()).toBeUndefined();
});
