import {createRequire} from 'node:module';
import {expect} from 'vitest';
import {NamedFunctionsExtension} from '../../src/extension.js';
import {compilerOf} from './compiled-calls.js';

// See vm-integration.test.ts for SCRATCH_VM_PATH.
export const vmPath = process.env.SCRATCH_VM_PATH;
const ID = 'kubohiroyanamedfunctions';
type Json = Record<string, unknown>;

export type Block = {
  op: string; inputs?: Record<string, string | Block>; fields?: Record<string, [string, string | null]>; body?: Block[]; otherwise?: Block[]; mutation?: Json;
};
export const own = (opcode: string, inputs: Block['inputs'] = {}, fields: Block['fields'] = {}): Block => ({op: `${ID}_${opcode}`, inputs, fields});
export const each = (LIST: string | Block, ...body: Block[]): Block => ({...own('forEachItem', {LIST}), body});
export const item = own('currentItem');
export const number = own('currentItemNumber');
export const log = (ITEM: string | Block): Block => ({op: 'data_addtolist', inputs: {ITEM}, fields: {LIST: ['log', 'l-log']}});
export const wait: Block = {op: 'control_wait', inputs: {DURATION: '0'}};
export const join = (STRING1: string | Block, STRING2: string | Block): Block => ({op: 'operator_join', inputs: {STRING1, STRING2}});

/** Whether the VM offers its compiler, so that `break`, `continue` and `try` are compiled. */
export const compilesJumps = (): boolean => {
  if (!vmPath) return false;
  const vm = new (createRequire(import.meta.url)(vmPath) as new () => {quit(): void})();
  vm.quit();
  return compilerOf(vm).compiler !== undefined;
};

interface Options {
  compiler: boolean;
  /** Without it, the VM has no thread execution port, as stock TurboWarp. */
  port: boolean;
  /** Other scripts, each from its hat. */
  definitions?: Block[][];
  /** Other extensions, by id. */
  extensions?: Record<string, object>;
  /** Called after each step. */
  onStep?: (logged: readonly unknown[]) => void;
  /** Called with the script that logs, once it is over. */
  onEnd?: (thread: {isCompiled?: boolean}) => void;
}

/** Runs the statements and returns what they logged, then the last error. */
export async function runOnVm(
  statements: Block[], {compiler, port, definitions = [], extensions = {}, onStep, onEnd}: Options
): Promise<unknown[]> {
  const blocks: Record<string, Json> = {};
  let count = 0;
  const add = ({op, inputs = {}, fields = {}, body, otherwise, mutation}: Block, parent: string | null): string => {
    const id = `b${count++}`;
    const saved: Json = {};
    blocks[id] = {
      opcode: op, next: null, parent, inputs: saved, fields, shadow: false, topLevel: parent === null, x: 0, y: 0, ...(mutation ? {mutation} : {})
    };
    for (const [name, input] of Object.entries(inputs)) {
      saved[name] = typeof input === 'string' ? [1, [10, input]] : [3, add(input, id), [10, '']];
    }
    if (body) saved.SUBSTACK = [2, stack(body, id)];
    if (otherwise) saved.SUBSTACK2 = [2, stack(otherwise, id)];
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
  for (const definition of definitions) stack(definition, null);
  stack([{op: 'event_whenflagclicked'}, ...statements, log(own('lastError')), log('end')], null);

  const asset = 'cd21514d0531fdffb22204e0ec5ed84a';
  const base = {
    variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100, layerOrder: 0,
    costumes: [{name: 'c', assetId: asset, md5ext: `${asset}.svg`, dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0}]
  };
  const vm = new (createRequire(import.meta.url)(vmPath as string) as new () => any)(); // eslint-disable-line @typescript-eslint/no-explicit-any
  vm.setCompilerOptions({enabled: compiler});
  if (!port) vm.runtime.getThreadExecutionPort = undefined;
  const extension = new NamedFunctionsExtension({runtime: vm.runtime, ...compilerOf(vm)});
  for (const [id, one] of Object.entries({...extensions, [ID]: extension})) {
    vm.extensionManager._loadedExtensions.set(id, vm.extensionManager._registerInternalExtension(one));
  }
  try {
    await vm.loadProject({
      targets: [
        {...base, isStage: true, name: 'Stage', blocks: {}, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null},
        {
          ...base, isStage: false, name: 'S', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
          draggable: false, rotationStyle: 'all around', lists: {'l-log': ['log', []]}
        }
      ],
      monitors: [], extensions: [...Object.keys(extensions), ID], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
    });
    const logged = () => vm.runtime.getSpriteTargetByName('S').lookupVariableByNameAndType('log', 'list').value as unknown[];
    vm.runtime.greenFlag();
    const [thread] = vm.runtime.threads;
    for (let step = 0; step < 300 && logged().at(-1) !== 'end'; step++) {
      vm.runtime._step();
      onStep?.(logged());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(logged().at(-1)).toBe('end');
    onEnd?.(thread);
    return logged().slice(0, -1);
  } finally {
    extension.dispose();
    vm.quit();
  }
}
