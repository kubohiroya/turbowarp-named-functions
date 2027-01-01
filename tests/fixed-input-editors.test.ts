import {readFileSync} from 'node:fs';
import {NamedFunctionsExtension, DEFINE_FUNCTION_OPCODE} from '../src/extension.js';
import {FakeRuntime, targetWithFunctions} from './helpers/fake-runtime.js';
import {scanFunctionDefinitions} from '../src/function-registry.js';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createFixedInputEditor, EditorRegistry} from '@kubohiroya/turbowarp-extension-data-editor';
import type {BlockEditorHost, FixedBlockSnapshot, FixedInputDraft, JsonObject, JsonValue, LiteralArgumentChange} from '@kubohiroya/turbowarp-extension-data-editor';
import {compileSchemaBundle} from '@kubohiroya/turbowarp-extension-data-editor/schema';
import {ArgumentRenames} from '../src/definition-block.js';
import {createFixedInputEditorDefinitions, registerFixedInputEditors} from '../src/fixed-input-editors.js';
import {fixedInputSchemaBundle} from '../src/fixed-input-schema.js';
import type {FunctionScope} from '../src/function-registry.js';
import type {DefinitionValues} from '../src/definition-block.js';

/** Names other hats already use, as the conflict check sees them. */
let taken: Array<{name: string; scope: FunctionScope}> = [];
const conflicts = vi.fn((_where: {targetId: string; blockId: string}, name: string, scope: FunctionScope) =>
  taken.some((other) => other.name === name && (scope === 'global' || other.scope === 'global' || other.scope === scope)));
/** `define schema` names the SCHEMA and RETURNS inputs can use. */
const schemaNames = {
  list: () => ['Point'],
  resolve: (reference: string, label: string) => {
    if (reference !== 'Point') throw new Error(`${label} refers to unknown schema "${reference}"`);
    return {type: 'object', properties: {x: {type: 'number'}}};
  }
};
const definitionBlock = vi.fn((values: DefinitionValues) => ({
  info: {namedDefinition: values}, arguments: [{input: 'ARG1', name: 'a', info: {argumentName: 'a'}}]
}));
const fixedInputEditorDefinitions = createFixedInputEditorDefinitions(conflicts, schemaNames, definitionBlock);
const options = fixedInputEditorDefinitions[0]!;
const argument = 'EXPORT';
const opening = 'none';
const retainedArguments: Record<string, string> = {"DESCRIPTION": " keep description ", "SCHEMA": "Point", "RETURNS": ""};
const replacement = 'tool';
const definition = () => createFixedInputEditor(options);
afterEach(() => {
  vi.unstubAllGlobals();
  taken = [];
});

function fixture(raw = opening, reporter = false, name = 'sample', scope = 'sprite') {
  const registry = new EditorRegistry();
  const remove = registerFixedInputEditors({gui: {blockEditors: {apiVersion: 1,
    registerFixedInputEditor: (value: typeof options) => registry.registerFixed(createFixedInputEditor(value))}}}, fixedInputEditorDefinitions);
  const snapshot: FixedBlockSnapshot = {
    targetId: 'sprite', blockId: 'owner-block', opcode: options.opcodes[0]!, revision: '1',
    arguments: {[argument]: reporter ? {kind: 'reporter'} : {kind: 'literal', value: raw},
      NAME: {kind: 'literal', value: name}, SCOPE: {kind: 'literal', value: scope},
      RUN: {kind: 'literal', value: 'instant'},
      UNBOUND: {kind: 'literal', value: '  untouched source  '},
      ...Object.fromEntries(Object.entries(retainedArguments).map(([name, value]) => [name, {kind: 'literal' as const, value}]))},
    fixedContext: {contractId: options.contractId, contractRevision: options.contractRevision,
      generation: 'generation-1', dependencies: [{selector: 'SCOPE', dependents: ['NAME']}], readOnlyArguments: [], inputs: {
        NAME: {role: 'editable', source: 'shadow', identity: 'name-1', field: {blockId: 'name-shadow', name: 'TEXT', type: 'text'}},
        SCOPE: {role: 'editable', source: 'field', identity: 'scope-1', field: {blockId: 'owner-block', name: 'SCOPE', type: 'field_dropdown'}},
        RUN: {role: 'editable', source: 'field', identity: 'run-1', field: {blockId: 'owner-block', name: 'RUN', type: 'field_dropdown'}},
        ...Object.fromEntries(Object.keys(retainedArguments).map((name) => [name,
          {role: 'editable', source: 'shadow', identity: `${name}-1`, field: {blockId: `${name}-shadow`, name: 'TEXT', type: 'text'}}])),
        [argument]: reporter ? {role: 'editable', source: 'reporter', identity: 'reporter-1'}
          : {role: 'editable', source: 'field', identity: 'literal-1',
            field: {blockId: 'literal-block', name: 'EXPORT', type: 'field_dropdown'}}
      }}
  };
  const commits: (readonly LiteralArgumentChange[])[] = [];
  const host: BlockEditorHost = {readBlock: () => snapshot, commit: () => {throw new Error('Legacy port was used.');},
    fixedInputs: {capability: 'fixed-inputs-v1', readBlock: () => snapshot, commit: request => {commits.push(request.changes);}}};
  const session = registry.open({targetId: 'sprite', blockId: 'owner-block'}, host)!;
  function edit(value: JsonValue, buffer?: string, input = argument) {
    const draft = session.getDraft();
    (draft.inputs as JsonObject)[input] = {value, changed: true, ...(buffer === undefined ? {} : {buffer})};
    session.setDraft(draft);
  }
  return {session, snapshot, commits, remove, edit};
}

describe('fixed input owner contract', () => {
  it('compiles the on-disk canonical field and registers exactly the planned argument', () => {
    for (const input of ['NAME', 'SCOPE', 'EXPORT', 'RUN', 'DESCRIPTION', 'SCHEMA', 'RETURNS'] as const) {
      const bundle = fixedInputSchemaBundle(input);
      expect(compileSchemaBundle(bundle).kind).toBe('compiled');
      expect(bundle.root.artifact.role).toBe('canonical-schema');
      expect(bundle.provenance.canonicalSources[0]!.symbol).toContain(`/properties/${input}`);
    }
    expect([...definition().editableArguments].sort()).toEqual(['DESCRIPTION', 'EXPORT', 'NAME', 'RETURNS', 'RUN', 'SCHEMA', 'SCOPE']);
    expect(definition().readOnlyArguments).toEqual([]);
    expect(definition().opcodes).toEqual(options.opcodes);
  });
  it('edits the hat that shows its arguments through what that block stores', () => {
    const [plain, stored] = fixedInputEditorDefinitions.map((item) => createFixedInputEditor(item));
    expect(stored!.opcodes).toEqual(['kubohiroyanamedfunctions_defineFunctionWithArguments']);
    expect(stored!.editableArguments).toEqual(plain!.editableArguments);
    expect(plain!.store).toBeUndefined();
    const {read, write} = stored!.store!;
    const values = {NAME: 'add', SCOPE: 'sprite', DESCRIPTION: 'd', SCHEMA: '{}', RETURNS: 'Point', EXPORT: 'none', RUN: 'frames'};
    const made = write({}, values);
    expect(read(made.blockInfo)).toEqual(values);
    expect(made.shadows).toEqual([{input: 'ARG1', opcode: 'kubohiroyanamedfunctions_namedArgument', blockInfo: {argumentName: 'a'}}]);
    expect(read({})).toBeNull();
    const argumentOpcode = 'kubohiroyanamedfunctions_namedArgument';
    expect(made.follow!(argumentOpcode, {argumentName: 'a', text: 'old'})).toEqual({argumentName: 'a'});
    // An argument that is gone leaves its blocks as they are.
    expect(made.follow!(argumentOpcode, {argumentName: 'gone'})).toBeNull();
    expect(made.follow!('kubohiroyanamedfunctions_callFunctionWithInputs', {argumentName: 'a'})).toBeNull();
  });
  it('gives the blocks in the script the new name of their argument', () => {
    const block = ({schema}: {schema: string}) => ({info: {namedDefinition: {name: 'add', schema}},
      arguments: Object.keys(JSON.parse(schema).properties).map((name, index) => ({input: `ARG${index + 1}`, name, info: {argumentName: name}}))});
    const {write} = createFixedInputEditorDefinitions(() => false, {list: () => [], resolve: () => ({})}, block as never)[1]!.store!;
    const schema = (...names: string[]) => JSON.stringify({type: 'object', properties: Object.fromEntries(names.map((name) => [name, {type: 'number'}]))});
    const names = (before: string[], after: string[], renames?: [string, string][]) => {
      const {follow} = (write as (...args: unknown[]) => ReturnType<typeof write>)({namedDefinition: {name: 'add', schema: schema(...before)}},
        {NAME: 'add', SCOPE: 'global', DESCRIPTION: '', SCHEMA: schema(...after), RETURNS: '', EXPORT: 'none', RUN: 'instant'},
        renames && {SCHEMA: renames});
      return before.map((argumentName) => follow!('kubohiroyanamedfunctions_namedArgument', {argumentName})?.argumentName ?? null);
    };
    // As the table reports it.
    expect(names(['a', 'b'], ['b', 'a'], [['a', 'b'], ['b', 'a']])).toEqual(['b', 'a']);
    expect(names(['a', 'b'], ['x', 'a'], [['a', 'x']])).toEqual(['x', null]);
    expect(names(['a', 'b'], ['a', 'c'], [])).toEqual(['a', null]);
    // Without a report, only what can be told from the places.
    expect(names(['a', 'b'], ['x', 'b'])).toEqual(['x', 'b']);
    expect(names(['a', 'b'], ['b', 'a'])).toEqual(['a', 'b']);
    expect(names(['a', 'b'], ['b', 'c'])).toEqual([null, 'b']);
    expect(names(['a', 'b'], ['x'])).toEqual([null, null]);
  });
  it('remembers renames for the calls, and tells the rest from the places', () => {
    const renames = new ArgumentRenames();
    expect(renames.find('add', ['a', 'b'], ['x', 'b'])).toEqual([['a', 'x']]);
    expect(renames.find('add', ['a', 'b'], ['b', 'a'])).toEqual([]);
    renames.note('add', ['a', 'b'], ['x', 'b', 'c'], [['a', 'x']]);
    expect(renames.find('add', ['b', 'a'], ['b', 'x', 'c'])).toEqual([['a', 'x']]);
    expect(renames.find('other', ['a', 'b'], ['x', 'b', 'c'])).toEqual([]);
    renames.note('add', ['a'], ['b'], []);
    expect(renames.find('add', ['a'], ['b'])).toEqual([]);
  });
  it('saves how the function runs, and nothing else', async () => {
    const f = fixture();
    f.edit('frames', undefined, 'RUN');
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits).toEqual([[{argument: 'RUN', value: 'frames'}]]);
    f.remove();
  });
  it('keeps no-op raw and unrelated arguments without a patch', async () => {
    const f = fixture();
    expect(await f.session.save()).toEqual({status: 'saved', changed: false});
    expect(f.commits).toEqual([]);
    expect(f.snapshot.arguments.UNBOUND).toEqual({kind: 'literal', value: '  untouched source  '});
    for (const [name, value] of Object.entries(retainedArguments)) expect(f.snapshot.arguments[name]).toEqual({kind: 'literal', value});
    f.remove();
  });
  it('commits only the explicitly selected literal through the fixed port', async () => {
    // EXPORT `tool` needs all sprites.
    const f = fixture(opening, false, 'sample', 'global');
    f.edit(replacement);
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits).toEqual([[{argument, value: replacement}]]);
    expect(f.snapshot.arguments.UNBOUND).toEqual({kind: 'literal', value: '  untouched source  '});
    for (const [name, value] of Object.entries(retainedArguments)) expect(f.snapshot.arguments[name]).toEqual({kind: 'literal', value});
    f.remove();
  });
  it('rejects invalid changed values without a patch and retains the dialog draft', async () => {
    const f = fixture();
    f.edit('unknown-value');
    expect((await f.session.save()).status).toBe('invalid');
    expect(f.commits).toEqual([]);
    expect((f.session.getDraft() as FixedInputDraft).inputs[argument]).toMatchObject({changed: true});
    f.remove();
  });
  it('never evaluates or replaces a reporter-backed input', async () => {
    const f = fixture(opening, true);
    expect((f.session.getDraft() as FixedInputDraft).inputs[argument]).toEqual({readOnly: true});
    expect(f.session.getFixedInputView()!.inputs[argument]!.state).toBe('readonly');
    expect(await f.session.save()).toEqual({status: 'saved', changed: false});
    expect(f.commits).toEqual([]);f.remove();
  });
  it('fails closed for a forged reporter edit', async () => {
    const f = fixture(opening, true);f.edit(replacement);
    expect((await f.session.save()).status).toBe('invalid');expect(f.commits).toEqual([]);f.remove();
  });
  it('keeps optional capability absent or version mismatch inactive', () => {
    expect(() => registerFixedInputEditors({}, fixedInputEditorDefinitions)()).not.toThrow();
    const register = vi.fn();
    registerFixedInputEditors({gui: {blockEditors: {apiVersion: 2, registerFixedInputEditor: register}}}, fixedInputEditorDefinitions)();
    expect(register).not.toHaveBeenCalled();
  });
  it('unregisters once on runtime disposal and permits later re-registration', () => {
    const listeners = new Map<string, () => void>();const unregister = vi.fn();
    const scratch = {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: vi.fn(() => unregister)}},
      vm: {runtime: {on: (event: string, fn: () => void) => listeners.set(event, fn),
        off: (event: string) => listeners.delete(event)}}};
    const dispose = registerFixedInputEditors(scratch, fixedInputEditorDefinitions);
    listeners.get('RUNTIME_DISPOSED')!();dispose();expect(unregister).toHaveBeenCalledTimes(fixedInputEditorDefinitions.length);expect(listeners.size).toBe(0);
    registerFixedInputEditors(scratch, fixedInputEditorDefinitions)();expect(unregister).toHaveBeenCalledTimes(2 * fixedInputEditorDefinitions.length);
  });
  it('releases prior registrations if a later registration fails', () => {
    const unregister = vi.fn();let calls = 0;
    expect(() => registerFixedInputEditors({gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: () => {
      if (++calls === 2) throw new Error('registration failed');return unregister;
    }}}}, [options, options])).toThrow('registration failed');
    expect(unregister).toHaveBeenCalledTimes(1);
  });
  it('does not register inactive owner definitions or attach lifecycle listeners', () => {
    const register = vi.fn();const on = vi.fn();
    registerFixedInputEditors({gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: register}}, vm: {runtime: {on}}}, [])();
    expect(register).not.toHaveBeenCalled();expect(on).not.toHaveBeenCalled();
  });
  it('does not execute owner codecs while registering static metadata', () => {
    const binding = options.bindings[0]!;const read = vi.fn(binding.read);const encode = vi.fn(binding.encode);const validate = vi.fn(binding.validateCandidate);
    registerFixedInputEditors({gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: () => () => {}}}},
      [{...options, bindings: [{...binding, read, encode, validateCandidate: validate}]}])();
    expect(read).not.toHaveBeenCalled();expect(encode).not.toHaveBeenCalled();expect(validate).not.toHaveBeenCalled();
  });
});

describe('function name and scope', () => {
  it('saves a new name that no other hat uses in the scope', async () => {
    taken = [{name: 'jump', scope: 'sprite'}];
    const f = fixture();f.edit('spin', undefined, 'NAME');
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits).toEqual([[{argument: 'NAME', value: 'spin'}]]);
    expect(conflicts).toHaveBeenLastCalledWith({targetId: 'sprite', blockId: 'owner-block'}, 'spin', 'sprite');f.remove();
  });
  it('refuses to save a name already used in the same scope', async () => {
    taken = [{name: 'jump', scope: 'sprite'}];
    // The dialog runs owner checks when Save is pressed, not while typing.
    const f = fixture();f.edit('jump', undefined, 'NAME');
    expect((await f.session.save()).status).toBe('invalid');expect(f.commits).toEqual([]);
    expect(conflicts).toHaveBeenLastCalledWith({targetId: 'sprite', blockId: 'owner-block'}, 'jump', 'sprite');f.remove();
  });
  it('checks the name against the scope chosen in the dialog', async () => {
    taken = [{name: 'jump', scope: 'sprite'}];
    const f = fixture();f.edit('global', undefined, 'SCOPE');f.edit('jump', undefined, 'NAME');
    expect((await f.session.save()).status).toBe('invalid');expect(f.commits).toEqual([]);
    expect(conflicts).toHaveBeenLastCalledWith({targetId: 'sprite', blockId: 'owner-block'}, 'jump', 'global');f.remove();
  });
  it('rechecks an unchanged name when only the scope changes', async () => {
    taken = [{name: 'jump', scope: 'sprite'}];
    const f = fixture(opening, false, 'jump', 'sprite');
    conflicts.mockClear();
    f.edit('global', undefined, 'SCOPE');
    expect((await f.session.save()).status).toBe('invalid');expect(f.commits).toEqual([]);
    expect(conflicts).toHaveBeenLastCalledWith({targetId: 'sprite', blockId: 'owner-block'}, 'jump', 'global');f.remove();
  });
  it('refuses a name that is not a valid function name', async () => {
    const f = fixture();f.edit('two words', undefined, 'NAME');
    expect((await f.session.save()).status).toBe('invalid');expect(f.commits).toEqual([]);f.remove();
  });
});

describe('enum compatibility', () => {
  it('keeps unknown raw for repair without selecting the first item', async () => {
    const f = fixture('future-enum');
    expect((f.session.getDraft() as FixedInputDraft).inputs[argument]).toMatchObject({value: 'future-enum', changed: false});
    expect(await f.session.save()).toEqual({status: 'saved', changed: false});expect(f.commits).toEqual([]);f.remove();
  });
  it('repairs unknown raw only by an explicit canonical choice', async () => {
    const f = fixture('future-enum', false, 'sample', 'global');f.edit(replacement);
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});expect(f.commits).toEqual([[{argument, value: replacement}]]);f.remove();
  });
});

describe('real Named Functions HAT metadata and registry parity', () => {
  it('registers the direct HAT dropdown without starting hats or changing metadata', () => {
    const runtime = new FakeRuntime();const start = vi.spyOn(runtime, '_pushThread');const remove = vi.fn();const register = vi.fn(() => remove);
    vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: register}},
      BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'boolean', HAT: 'hat', LOOP: 'loop'},
      ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'boolean'}, translate: (value: string) => value});
    const extension = new NamedFunctionsExtension({runtime});const before = extension.getInfo();expect(extension.getInfo()).toEqual(before);
    expect(register).toHaveBeenCalledTimes(fixedInputEditorDefinitions.length);expect(start).not.toHaveBeenCalled();
    const hat = (before.blocks as {opcode: string; blockType: string; isEdgeActivated?: boolean}[]).find(block => block.opcode === 'defineFunction')!;
    expect(hat.blockType).toBe('hat');expect(hat.isEdgeActivated).toBe(false);
    expect((before.menus as {exportModes: unknown}).exportModes).toEqual({acceptReporters: false, items: ['none', 'tool']});
    extension.dispose();extension.dispose();expect(remove).toHaveBeenCalledTimes(fixedInputEditorDefinitions.length);
  });
  it.each(['none', 'tool', ' TOOL ', 'future'])('preserves unchanged direct field %s while leaving registry runtime unchanged', async raw => {
    const target = targetWithFunctions(DEFINE_FUNCTION_OPCODE, [{name: 'sample'}]);
    const hat = Object.values(target.blocks._blocks).find(block => block.opcode === DEFINE_FUNCTION_OPCODE)!;
    hat.fields!.EXPORT!.value = raw;
    const scan = scanFunctionDefinitions([target], DEFINE_FUNCTION_OPCODE);
    expect(scan.errors).toEqual([]);expect(scan.functions[0]!.exportAs).toBe(raw === 'tool' ? 'tool' : 'none');
    const f = fixture(raw);expect((f.session.getDraft() as FixedInputDraft).inputs[argument]).toMatchObject({value: raw, changed: false});
    expect(await f.session.save()).toEqual({status: 'saved', changed: false});expect(f.commits).toEqual([]);f.remove();
  });
});

it('rejects duplicate registrations without removing the first owner registration', () => {
  const registry = new EditorRegistry();
  const scratch = {gui: {blockEditors: {apiVersion: 1,
    registerFixedInputEditor: (value: typeof options) => registry.registerFixed(createFixedInputEditor(value))}}};
  const dispose = registerFixedInputEditors(scratch, fixedInputEditorDefinitions);
  expect(() => registerFixedInputEditors(scratch, fixedInputEditorDefinitions)).toThrow();
  expect(registry.resolveFixed(options.opcodes[0]!)).toMatchObject({contractId: options.contractId});
  dispose();expect(registry.resolveFixed(options.opcodes[0]!)).toBeUndefined();
});

it('registers the editor again for each project the extension stays loaded for', () => {
  // Every project load disposes the runtime, which releases the registration, but keeps the
  // extension loaded.
  const runtime = new FakeRuntime();const removes: Array<ReturnType<typeof vi.fn>> = [];
  const register = vi.fn(() => {const remove = vi.fn();removes.push(remove);return remove;});
  vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: register}}});
  const extension = new NamedFunctionsExtension({runtime});
  runtime.emit('RUNTIME_DISPOSED');runtime.emit('PROJECT_LOADED');
  expect(register).toHaveBeenCalledTimes(2 * fixedInputEditorDefinitions.length);
  expect(removes.map((remove) => remove.mock.calls.length)).toEqual([1, 1, 0, 0]);
  runtime.emit('PROJECT_LOADED');
  expect(register).toHaveBeenCalledTimes(2 * fixedInputEditorDefinitions.length);
  extension.dispose();runtime.emit('PROJECT_LOADED');
  expect(removes.map((remove) => remove.mock.calls.length)).toEqual([1, 1, 1, 1]);expect(register).toHaveBeenCalledTimes(2 * fixedInputEditorDefinitions.length);
});

it('shows the form in Japanese and changes nothing that is saved', () => {
  const japanese = createFixedInputEditorDefinitions(conflicts, schemaNames, definitionBlock, true);
  japanese.forEach((form, index) => {
    const english = fixedInputEditorDefinitions[index]!;
    expect(form.bindings.map(({control}) => control!.label)).toEqual(
      ['名前', '範囲', '説明', '引数の Schema', '戻り値の Schema', '公開', '実行']);
    const choices = (from: typeof form) => from.bindings.flatMap(({control}) => control!.choices ?? []);
    expect(choices(form).map(({label}) => label)).toEqual(
      ['すべてのスプライト', 'このスプライトのみ', 'なし（none）', 'ツール（tool）', '一気に', '画面を更新しながら']);
    expect(choices(form).map(({value}) => value)).toEqual(choices(english).map(({value}) => value));
    expect(form.bindings.map(({argument}) => argument)).toEqual(english.bindings.map(({argument}) => argument));
    // Choosing a scope swaps in another NAME input, which needs the label too.
    expect(form.branchPolicies!.flatMap(({cases}) => cases.flatMap(({bindings}) => bindings!.map(({control}) => control!.label))))
      .toEqual(['名前', '名前']);
    expect(() => createFixedInputEditor(form)).not.toThrow();
  });
});

it('names the form of define function after the function', () => {
  const title = (japanese: boolean, name: object) => {
    const [form, withArguments] = createFixedInputEditorDefinitions(conflicts, schemaNames, definitionBlock, japanese);
    // That hat already shows its name and arguments in its labels.
    expect(withArguments!.blockName).toBeUndefined();
    return form!.blockName!({arguments: {NAME: name}} as never);
  };
  const subtract = {kind: 'literal', value: 'subtract'};
  expect(title(true, subtract)).toBe('関数 subtract');
  expect(title(false, subtract)).toBe('function subtract');
  for (const unnamed of [{kind: 'literal', value: ' '}, {kind: 'reporter'}]) {
    expect(title(true, unnamed)).toBe('関数の定義');
    expect(title(false, unnamed)).toBe('function definition');
  }
});

it('registers the forms again when the editor changes its language', () => {
  const runtime = new FakeRuntime();const live = new Set<typeof options>();
  const register = vi.fn((form: typeof options) => {live.add(form);return () => {live.delete(form);};});
  const translate = Object.assign((text: string) => text, {language: 'en'});
  vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: register}}, translate,
    BlockType: {}, ArgumentType: {}});
  const labels = () => [...live].map((form) => form.bindings[0]!.control!.label);
  const extension = new NamedFunctionsExtension({runtime});
  extension.getInfo();expect(labels()).toEqual(['NAME', 'NAME']);expect(register).toHaveBeenCalledTimes(2);
  translate.language = 'ja';extension.getInfo();extension.getInfo();
  expect(labels()).toEqual(['名前', '名前']);expect(register).toHaveBeenCalledTimes(4);
  // A disposed runtime has already dropped the forms; the next project brings them back in the new language.
  runtime.emit('RUNTIME_DISPOSED');translate.language = 'en';extension.getInfo();expect(register).toHaveBeenCalledTimes(4);
  runtime.emit('PROJECT_LOADED');expect(labels()).toEqual(['NAME', 'NAME']);
  extension.dispose();translate.language = 'ja';extension.getInfo();expect(labels()).toEqual([]);
});

it('does not construct function execution state if fixed registration fails', () => {
  const runtime = new FakeRuntime();const on = vi.spyOn(runtime, 'on');
  vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor() {throw new Error('fixed registration failure');}}}});
  expect(() => new NamedFunctionsExtension({runtime})).toThrow('fixed registration failure');expect(on).not.toHaveBeenCalled();
});
it('rolls back fixed registration if the existing function composition constructor fails', () => {
  const runtime = new FakeRuntime();const remove = vi.fn();const original = runtime.on.bind(runtime);
  vi.spyOn(runtime, 'on').mockImplementation((event, listener) => {
    if (event === 'PROJECT_STOP_ALL') throw new Error('composition constructor failure');original(event, listener);
  });
  vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: () => remove}}});
  expect(() => new NamedFunctionsExtension({runtime})).toThrow('composition constructor failure');
  expect(remove).toHaveBeenCalledTimes(fixedInputEditorDefinitions.length);runtime.emit('RUNTIME_DISPOSED');expect(remove).toHaveBeenCalledTimes(fixedInputEditorDefinitions.length);
});

it('keeps the docsURI landing-page block anchor linked to generated fixed-form help and the canonical Schema copy', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  expect(html).toContain('href="#block-defineFunction"');
  const article = html.match(/<article id="block-defineFunction"[^>]*>[\s\S]*?<\/article>/)![0];
  expect(article).toContain('id="fixed-input-defineFunction"');expect(article).toContain('FixedInputs');
  for (const input of ['NAME', 'SCOPE', 'EXPORT', 'RUN']) expect(article).toContain(input);
  expect(readFileSync(new URL('../site/schemas/block-editor-fixed-inputs.schema.json', import.meta.url), 'utf8'))
    .toBe(readFileSync(new URL('../schemas/block-editor-fixed-inputs.schema.json', import.meta.url), 'utf8'));
});

describe('description, schema, and returns', () => {
  const draftValue = (f: ReturnType<typeof fixture>, input: string) =>
    ((f.session.getDraft().inputs as JsonObject)[input] as {value: JsonValue}).value;

  it('reads SCHEMA as a name or a parsed schema, and saves a schema as JSON text', async () => {
    const f = fixture();
    expect(draftValue(f, 'SCHEMA')).toBe('Point');
    f.edit({type: 'object', properties: {a: {type: 'number'}}}, undefined, 'SCHEMA');
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits).toEqual([[{argument: 'SCHEMA', value: '{"type":"object","properties":{"a":{"type":"number"}}}'}]]);
    f.remove();
  });
  it('refuses an unknown schema name and an args schema that is not an object type', async () => {
    const f = fixture();
    f.edit('Missing', undefined, 'SCHEMA');
    expect((await f.session.save()).status).toBe('invalid');
    f.edit({type: 'string'}, undefined, 'SCHEMA');
    expect((await f.session.save()).status).toBe('invalid');
    expect(f.commits).toEqual([]);f.remove();
  });
  it('lets RETURNS stay empty or name a schema', async () => {
    const f = fixture();
    expect(draftValue(f, 'RETURNS')).toBe('');
    f.edit('Point', undefined, 'RETURNS');
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits).toEqual([[{argument: 'RETURNS', value: 'Point'}]]);f.remove();
  });
  it('refuses to export as a tool without a description, in the same save', async () => {
    const f = fixture(opening, false, 'sample', 'global');
    f.edit('  ', undefined, 'DESCRIPTION');f.edit(replacement);
    expect((await f.session.save()).status).toBe('invalid');
    f.edit('Adds two numbers', undefined, 'DESCRIPTION');
    expect(await f.session.save()).toEqual({status: 'saved', changed: true});
    expect(f.commits[0]).toEqual(expect.arrayContaining([{argument, value: replacement}, {argument: 'DESCRIPTION', value: 'Adds two numbers'}]));
    f.remove();
  });
});
it('does not fail the project load when the editors cannot be registered again', () => {
  const runtime = new FakeRuntime();let refuse = false;
  const register = vi.fn(() => {if (refuse) throw new Error('refused');return () => {};});
  vi.stubGlobal('Scratch', {gui: {blockEditors: {apiVersion: 1, registerFixedInputEditor: register}}});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const extension = new NamedFunctionsExtension({runtime});const count = register.mock.calls.length;
    runtime.emit('RUNTIME_DISPOSED');refuse = true;
    expect(() => runtime.emit('PROJECT_LOADED')).not.toThrow();expect(error).toHaveBeenCalledTimes(1);
    refuse = false;register.mockClear();runtime.emit('RUNTIME_DISPOSED');runtime.emit('PROJECT_LOADED');
    expect(register).toHaveBeenCalledTimes(count);
    extension.dispose();
  } finally {error.mockRestore();}
});
