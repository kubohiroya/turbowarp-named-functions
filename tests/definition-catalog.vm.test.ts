// Edits a project on a real headless VM, and checks that the very next use of a function follows each edit.
// See vm-integration.test.ts for SCRATCH_VM_PATH. Runs on the VM of TurboWarp and of TurboWarp Plus.
import {createRequire} from 'node:module';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compilerOf} from './helpers/compiled-calls.js';
import {NamedFunctionsExtension} from '../src/extension.js';
import type {RuntimeLike, RuntimeTarget, SerializedBlock} from '../src/runtime-types.js';

const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';

interface VMTarget extends RuntimeTarget {
  id: string;
  makeClone(): VMTarget | null;
  blocks: RuntimeTarget['blocks'] & {
    createBlock(block: unknown): void;
    changeBlock(change: {id: string; element: string; name?: string; value: unknown}): void;
    moveBlock(move: Record<string, unknown>): void;
    deleteBlock(id: string): void;
  };
}
interface VM {
  runtime: Omit<RuntimeLike, 'targets'> & {
    targets: VMTarget[];
    addTarget(target: VMTarget): void;
    getSpriteTargetByName(name: string): VMTarget;
  };
  extensionManager: {_registerInternalExtension(extension: unknown): string; _loadedExtensions: Map<string, string>};
  loadProject(project: unknown): Promise<void>;
  duplicateSprite(id: string): Promise<void>;
  deleteSprite(id: string): () => Promise<void>;
  renameSprite(id: string, name: string): void;
  reorderTarget(from: number, to: number): boolean;
  quit(): void;
}

const costumes = [{name: 'c', assetId: 'cd21514d0531fdffb22204e0ec5ed84a', md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}];
const text = (value: string) => [1, [10, value]];
const block = (opcode: string, rest: Record<string, unknown>) =>
  ({opcode: `${ID}_${opcode}`, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0, ...rest});

/** `greet` takes `Args`, and is saved without SCOPE and RUN, as old projects are; `own` belongs to its sprite. */
function buildProject(name = 'greet') {
  const base = {variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, costumes, sounds: [], volume: 100, layerOrder: 0};
  const define = (functionName: string, schema: string, fields = {}) => block('defineFunction', {
    inputs: {NAME: text(functionName), DESCRIPTION: text(''), SCHEMA: text(schema)}, fields: {EXPORT: ['none', null], ...fields}
  });
  return {
    targets: [
      {
        ...base, isStage: true, name: 'Stage', tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null,
        blocks: {
          schema: block('defineSchema', {next: 'property', inputs: {NAME: text('Args'), VERSION: text('1.0.0')}}),
          property: block('schemaProperty', {
            topLevel: false, parent: 'schema', inputs: {NAME: text('n')}, fields: {TYPE: ['number', null], PRESENCE: ['required', null]}
          })
        }
      },
      {
        ...base, isStage: false, name: 'S', layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false,
        rotationStyle: 'all around',
        blocks: {
          greet: define(name, 'Args'),
          own: define('own', '{"type":"object"}', {SCOPE: ['sprite', null], RUN: ['instant', null]})
        }
      }
    ],
    monitors: [], extensions: [ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
  };
}

describe.skipIf(!vmPath)('definitions after an edit on a real VM', () => {
  let vm: VM;
  let extension: NamedFunctionsExtension;
  /** What a listener that was there before the extension sees at each report of a change. */
  let seenByEditor: boolean[];

  beforeEach(async () => {
    vi.stubGlobal('Scratch', {
      BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat', LOOP: 'loop', CONDITIONAL: 'conditional'},
      ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
      Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
      translate: (message: string | {default: string}) => (typeof message === 'string' ? message : message.default)
    });
    vm = new (createRequire(import.meta.url)(vmPath as string) as new () => VM)();
    seenByEditor = [];
    vm.runtime.on('PROJECT_CHANGED', () => extension && seenByEditor.push(isDefined('greet')));
    extension = new NamedFunctionsExtension({runtime: vm.runtime as RuntimeLike, ...compilerOf(vm)});
    vm.extensionManager._loadedExtensions.set(ID, vm.extensionManager._registerInternalExtension(extension));
    // Read while there is no project, so that an empty result would be kept if it could be.
    expect(isDefined('greet')).toBe(false);
    await vm.loadProject(buildProject());
    expect(isDefined('greet')).toBe(true);
  });

  afterEach(() => {
    extension.dispose();
    vm.quit();
    vi.unstubAllGlobals();
  });

  const sprite = () => vm.runtime.getSpriteTargetByName('S');
  const isDefined = (name: string, target?: VMTarget) =>
    extension.isDefined({NAME: name}, target ? {thread: {target}} : undefined);
  const reference = (target: VMTarget) => extension.functionReference({FUNCTION: 'own'}, {thread: {target}});
  const inputOf = (target: VMTarget, id: string, name: string) => target.blocks._blocks[id]!.inputs![name]!.block!;
  /** Counts how often every block of a sprite is read. */
  const countReads = (target: VMTarget) => {
    let reads = 0;
    target.blocks._blocks = new Proxy(target.blocks._blocks, {
      ownKeys: (blocks) => {
        reads += 1;
        return Reflect.ownKeys(blocks);
      }
    });
    return () => reads;
  };

  it('does not read the blocks again without an edit, also after cloning', () => {
    const reads = countReads(sprite());
    isDefined('greet');
    const before = reads();
    expect(before).toBeGreaterThan(0);
    const clone = sprite().makeClone()!;
    vm.runtime.addTarget(clone);
    for (let count = 0; count < 20; count += 1) {
      expect(isDefined('own', clone)).toBe(true);
      extension.callFunction({NAME: 'greet', ARGS: '{}'}, {thread: {target: sprite()}});
      expect(extension.lastError()).toContain('Invalid arguments for greet');
    }
    expect(reads()).toBe(before);
  });

  it('follows a changed name at once, and also for a listener that came first', () => {
    seenByEditor = [];
    sprite().blocks.changeBlock({id: inputOf(sprite(), 'greet', 'NAME'), element: 'field', name: 'TEXT', value: 'hello'});
    expect(seenByEditor).toEqual([false]);
    expect([isDefined('greet'), isDefined('hello')]).toEqual([false, true]);
  });

  it('follows a deleted definition, and one put back by undo', () => {
    const {blocks} = sprite();
    const removed = Object.values(blocks._blocks)
      .filter(({id, ...rest}) => id === 'greet' || (rest as {parent?: string}).parent === 'greet')
      .map((entry): SerializedBlock => structuredClone(entry));
    expect(removed).toHaveLength(4);
    blocks.deleteBlock('greet');
    expect(isDefined('greet')).toBe(false);
    for (const entry of removed) blocks.createBlock(entry);
    expect(isDefined('greet')).toBe(true);
  });

  it('follows a schema: a changed field, and a property taken out of the stack', () => {
    const call = () => {
      extension.callFunction({NAME: 'greet', ARGS: '{}'}, {thread: {target: sprite()}});
      return extension.lastError();
    };
    const stage = vm.runtime.targets.find(({isStage}) => isStage)!;
    expect(call()).toContain('$.n is required');
    stage.blocks.changeBlock({id: inputOf(stage, 'property', 'NAME'), element: 'field', name: 'TEXT', value: 'm'});
    expect(call()).toContain('$.m is required');
    stage.blocks.moveBlock({id: 'property', oldParent: 'schema', newCoordinate: {x: 9, y: 9}});
    expect(JSON.parse(extension.schemaJson({NAME: 'Args'}))).not.toHaveProperty('properties.m');
    stage.blocks.deleteBlock('schema');
    expect(isDefined('greet')).toBe(false);
  });

  it('follows a duplicated, renamed, reordered, deleted, and restored sprite', async () => {
    // Without storage there are no costumes to copy.
    const drawn = sprite().sprite as {costumes: unknown[]};
    const shown = drawn.costumes;
    drawn.costumes = [];
    await vm.duplicateSprite(sprite().id);
    drawn.costumes = shown;
    const copy = vm.runtime.targets.find((target) => target.getName!() === 'S2')!;
    expect(JSON.parse(reference(copy))).toEqual({$function: 'own', sprite: 'S2'});
    vm.renameSprite(copy.id, 'T');
    expect(JSON.parse(reference(copy))).toEqual({$function: 'own', sprite: 'T'});

    vm.reorderTarget(vm.runtime.targets.indexOf(copy), 1);
    expect(isDefined('greet')).toBe(true);
    vm.deleteSprite(copy.id);
    expect(isDefined('greet')).toBe(true);
    const restore = vm.deleteSprite(sprite().id);
    expect(isDefined('greet')).toBe(false);
    await restore();
    expect(isDefined('greet')).toBe(true);
    expect(JSON.parse(reference(sprite()))).toEqual({$function: 'own', sprite: 'S'});
  });

  it('follows another project, and a block table replaced from outside', async () => {
    await vm.loadProject(buildProject('second'));
    expect([isDefined('greet'), isDefined('second')]).toEqual([false, true]);
    const blocks = structuredClone(sprite().blocks._blocks);
    blocks[inputOf(sprite(), 'greet', 'NAME')]!.fields!.TEXT!.value = 'third';
    sprite().blocks._blocks = blocks;
    expect([isDefined('second'), isDefined('third')]).toEqual([false, true]);
  });

  it('follows a scope changed on a definition from before scopes', () => {
    expect(sprite().blocks._blocks.greet!.fields).toMatchObject({SCOPE: {value: 'global'}, RUN: {value: 'instant'}});
    expect(isDefined('greet')).toBe(true);
    sprite().blocks.changeBlock({id: 'greet', element: 'field', name: 'SCOPE', value: 'sprite'});
    expect([isDefined('greet'), isDefined('greet', sprite())]).toEqual([false, true]);
  });
});
