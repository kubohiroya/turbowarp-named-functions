/**
 * Functions with an id in the editor: the dialog puts a hat into the code, the call blocks choose a function from a
 * menu by owner, and everything that names a function follows a change of it. The block definitions of the editor are
 * extended here, so neither TurboWarp nor TurboWarp Plus Editor has to know about them.
 */
import {installCascadingMenus, type MenuGroup} from './cascading-menu.js';
import {label, readCallShape, callShapeOf, type CallParameter, type CallShape} from './call-inputs.js';
import {definitionBlockXml, readDefinitionValues, type DefinitionValues} from './definition-block.js';
import type {DefinitionBlock} from './definition-block-port.js';
import {openFunctionDialog, type EnteredFunction, type FunctionTexts} from './function-dialog.js';
import {functionKey, newFunctionId, readFunctionKey} from './function-id.js';
import {sameSprite, type FunctionDefinition} from './function-registry.js';
import type {RuntimeTarget, SerializedBlock, SerializedInput} from './runtime-types.js';

type Info = Record<string, unknown>;
type Renames = readonly (readonly [string, string])[];

/** The part of ScratchBlocks this uses. The names are those that ScratchBlocks itself uses. */
interface Field {
  name?: string;
  SERIALIZABLE: boolean;
  menuGenerator_?: unknown;
  getValue(): string;
  setValue(value: string): void;
  setText(text: string): void;
  showEditor_(...args: unknown[]): void;
}
interface Connection {
  targetBlock(): BlockSvg | null;
  setShadowDom(shadow: Element | null): void;
  respawnShadow_(): void;
}
interface Input {
  name: string;
  connection: Connection | null;
  fieldRow: Field[];
  appendField(field: Field | string, name?: string): Input;
  setCheck(check: string | null): Input;
}
interface BlockSvg {
  id: string;
  type: string;
  isInFlyout: boolean;
  rendered: boolean;
  inputList: Input[];
  blockInfoText: string;
  /** Laid out here, and not by the editor. */
  functionShown?: string[];
  getDescendants(ordered: boolean): BlockSvg[];
  getField(name: string): Field | null;
  getFieldValue(name: string): string | null;
  setFieldValue(value: string, name: string): void;
  getInput(name: string): Input | null;
  appendValueInput(name: string): Input;
  appendDummyInput(name: string): Input;
  moveInputBefore(name: string, before: string | null): void;
  removeInput(name: string): void;
  isInsertionMarker(): boolean;
  isShadow(): boolean;
  setTooltip(text: string): void;
  initSvg(): void;
  render(): void;
  dispose(): void;
  unplug(): void;
  moveBy(x: number, y: number): void;
  select?(): void;
  bumpNeighbours_?(): void;
  mutationToDom(): Element;
}
interface BlockEvent {
  type: string;
  group?: string;
  ids?: string[];
  /** What a creation made. */
  xml?: Element;
  /** False for what undo does. */
  recordUndo?: boolean;
}
interface Workspace {
  RTL?: boolean;
  scale: number;
  getMetrics(): {viewLeft: number; viewTop: number; viewWidth: number; viewHeight: number};
  getAllBlocks(): BlockSvg[];
  getBlockById(id: string): BlockSvg | null;
  isDragging?(): boolean;
  addChangeListener(listener: (event: BlockEvent) => void): unknown;
  removeChangeListener(listener: (event: BlockEvent) => void): void;
}
type Definition = Record<string, unknown> & {init(this: BlockSvg): void; domToMutation(this: BlockSvg, mutation: Element): void};
interface BlocklyLike {
  Blocks: Record<string, Definition | undefined>;
  FieldDropdown: new (menu: () => string[][], validator?: (value: string) => string | null) => Field;
  FieldImage: new (source: string, width: number, height: number, alt: string) => Field;
  Events: {
    BlockChange: new (block: BlockSvg, element: string, name: null, before: string, after: string) => unknown;
    fire(event: unknown): void;
    fireNow_(): void;
    isEnabled(): boolean;
    enable(): void;
    disable(): void;
    getGroup(): string;
    setGroup(group: string | boolean): void;
  };
  Xml: {domToText(dom: Element): string; textToDom(text: string): Element; domToBlock(dom: Element, workspace: Workspace): BlockSvg; blockToDomWithXY(block: BlockSvg): Element};
  getMainWorkspace(): Workspace;
}

export interface FunctionEditorHost {
  opcodes: {hat: string; call: string; argument: string};
  /** The menus that hold a function: the block and its field. */
  menus: readonly {opcode: string; field: string}[];
  icon: string;
  texts(): FunctionTexts;
  targets(): readonly RuntimeTarget[];
  editedTarget(): RuntimeTarget | undefined;
  /** Every function of the project, and those that `target` can call. */
  functions(target?: RuntimeTarget): readonly FunctionDefinition[];
  callInfo(shape: CallShape): Info;
  definitionBlock(values: DefinitionValues): DefinitionBlock;
}
export interface FunctionEditor {
  make(): void;
  /** Gives a copy an id of its own as soon as it is made. What undo brings back is left to `follow`, as it can come in parts. */
  separateCopies(): void;
  /** Once an edit is complete, makes every call follow its function. False when it has to be tried again, during a drag. */
  follow(): boolean;
  dispose(): void;
}

const HEAD = 'HEAD';
const FIELD = 'FUNCTION';
const GIVEN = Symbol.for('@kubohiroya/turbowarp-named-functions/given-definition');
const LINE = 16;

/** What a menu offers in a sprite, by owner. Every function that is not only for this sprite is under the one that defines it. */
export function functionGroups(host: FunctionEditorHost, target: RuntimeTarget): MenuGroup[] {
  const texts = host.texts();
  const groups = new Map<string, MenuGroup>();
  const visible = [...host.functions(target)].sort((left, right) => Number(right.scope === 'sprite') - Number(left.scope === 'sprite'));
  for (const definition of visible) {
    const own = definition.scope === 'sprite';
    const owner = own ? '' : definition.target.id ?? definition.targetName;
    const group: MenuGroup = groups.get(owner) ?? (own ? {text: texts.sprite, icon: 'sprite', items: []} :
      definition.target.isStage ? {text: texts.stage, icon: 'stage', items: []} : {text: definition.targetName, icon: 'all', items: []});
    groups.set(owner, group);
    group.items.push({text: definition.name, value: functionKey(definition)});
  }
  return [...groups.values()];
}

/** What a block shows for the function it names. */
export function functionLabel(host: FunctionEditorHost, key: string, target: RuntimeTarget | undefined): string {
  const texts = host.texts();
  const saved = readFunctionKey(key);
  const found = saved && host.functions(target).find(({id}) => id === saved.id);
  if (!found) return saved ? texts.missing(saved.name) : key;
  if (target && sameSprite(found.target, target)) return found.name;
  return texts.within(found.target.isStage ? texts.stage : found.targetName, found.name);
}

export function installFunctionEditor(blockly: unknown, host: FunctionEditorHost, document: Document): FunctionEditor {
  const editor = blockly as BlocklyLike;
  const {Blocks, Events, Xml, FieldDropdown, FieldImage} = editor;
  const {opcodes} = host;
  /** The sprite whose blocks the workspace has. */
  const shownTarget = () => host.editedTarget();
  let lastGroup = '';
  /** What made the blocks that came last, so that the new id of a copy is one step of undo with the copy. */
  let created: BlockEvent | undefined;
  const withItsCreation = (block: BlockSvg, run: () => void) => {
    Events.fireNow_();
    const own = created?.ids?.includes(block.id) ? created : undefined;
    if (own) own.group ||= newFunctionId();
    const outer = Events.getGroup();
    Events.setGroup(own?.group ?? true);
    try {
      run();
      Events.fireNow_();
      // ScratchBlocks does a change again before the creation in the same step, so that has to have the id already.
      if (own?.xml && own.ids?.[0] === block.id) own.xml = Xml.blockToDomWithXY(block);
    } finally {
      created = undefined;
      Events.setGroup(outer || false);
    }
  };

  const quietly = (run: () => void) => {
    Events.disable();
    try {
      run();
    } finally {
      Events.enable();
    }
  };
  /** One step for undo. */
  const together = (run: () => void, group: string | boolean = true) => {
    const outer = Events.getGroup();
    if (!outer) Events.setGroup(group);
    try {
      run();
    } finally {
      if (!outer) Events.setGroup(false);
    }
  };
  const infoOf = (block: BlockSvg): Info => JSON.parse(block.blockInfoText || '{}') as Info;
  const shapeOf = (block: BlockSvg) => readCallShape({mutation: {blockInfo: infoOf(block)}}, undefined);
  const valuesOf = (block: BlockSvg) => readDefinitionValues({blockInfo: infoOf(block)});
  const dom = (xml: string) => Xml.textToDom(`<xml>${xml}</xml>`).firstElementChild;
  const mutationXml = (info: Info) => {
    const mutation = document.createElement('mutation');
    mutation.setAttribute('blockInfo', JSON.stringify(info));
    return mutation;
  };
  /** Undo has it from text made of an element of the page, so in small letters. */
  const savedText = (mutation: Element) => mutation.getAttribute('blockInfo') ?? mutation.getAttribute('blockinfo') ?? '{}';
  const shadowOf = ({type}: CallParameter): Element | null => type === 'boolean' ? null :
    dom(type === 'string' || type === 'function' ? '<shadow type="text"><field name="TEXT"></field></shadow>' :
      '<shadow type="math_number"><field name="NUM">0</field></shadow>');
  const argumentShadow = (info: Info) => {
    // Not from elements of the page: those have the names of their attributes in small letters.
    const text = JSON.stringify(info).replace(/[<>&'"]/gu, (character) => `&#${character.charCodeAt(0)};`);
    return dom(`<shadow type="${opcodes.argument}"><mutation blockInfo="${text}"></mutation></shadow>`);
  };

  // ---- how the blocks look ---------------------------------------------------------------------------

  const redraw = (block: BlockSvg, run: () => void) => {
    const {rendered} = block;
    block.rendered = false;
    run();
    block.rendered = rendered;
    if (rendered && !block.isInsertionMarker()) {
      block.initSvg();
      block.render();
    }
  };
  /** Makes the inputs these, in this order. What is in one that stays is kept. */
  const showInputs = (block: BlockSvg, inputs: readonly {input: string; text?: string; boolean: boolean}[]) => {
    const wanted = inputs.map(({input}) => input);
    for (const input of block.functionShown!) if (!wanted.includes(input)) block.removeInput(input);
    for (const {input, text, boolean} of inputs) {
      let made = block.getInput(input);
      if (!made) {
        made = block.appendValueInput(input);
        if (text !== undefined) made.appendField(label(text));
      } else if (text !== undefined) made.fieldRow.at(-1)!.setText(label(text));
      made.setCheck(boolean ? 'Boolean' : null);
      block.moveInputBefore(input, null);
    }
    block.functionShown = wanted;
  };
  const showLabel = (block: BlockSvg) => {
    const shape = shapeOf(block);
    const field = block.getField(FIELD);
    if (!shape || !field) return;
    const text = functionLabel(host, functionKey(shape), shownTarget());
    quietly(() => field.setText(text));
    const missing = !host.functions(shownTarget()).some(({id}) => id === shape.id);
    block.setTooltip(missing ? text : '');
  };
  const showCall = (block: BlockSvg) => redraw(block, () => {
    const {parameters} = shapeOf(block)!;
    showInputs(block, parameters.map(({input, name, type}) => ({input, text: name, boolean: type === 'boolean'})));
    showLabel(block);
  });
  const showHat = (block: BlockSvg) => redraw(block, () => {
    const values = valuesOf(block)!;
    const {arguments: parameters} = host.definitionBlock(values);
    const {define: [before, after]} = host.texts();
    block.getInput(HEAD)!.fieldRow.at(-1)!.setText(`${before} ${label(values.name)}${parameters.length ? ` ${after}` : ''}`);
    showInputs(block, parameters.map(({input, info}) => ({input, boolean: info.blockType === 'Boolean'})));
  });

  /** Without the text, the editor sets only the form of the block. */
  const layOut = (given: Definition, block: BlockSvg, mutation: Element, build: () => void, show: (block: BlockSvg) => void) => {
    const text = savedText(mutation);
    if (!block.functionShown) {
      given.domToMutation.call(block, mutationXml({...JSON.parse(text) as Info, text: '', arguments: {}}));
      block.functionShown = [];
      build();
    }
    block.blockInfoText = text;
    show(block);
  };

  const chooser = (block: BlockSvg): Field => {
    // The function is saved in the mutation, so the field itself reports no change.
    let opening = false;
    const field = new FieldDropdown(() => {
      const shape = block.blockInfoText ? shapeOf(block) : null;
      const current = shape ? functionKey(shape) : '';
      const target = shownTarget();
      if (!opening || !target) return [[current, current]];
      const items = functionGroups(host, target).flatMap(({items: found}) => found);
      return items.length ? items.map(({value}) => [functionLabel(host, value, target), value]) : [[current, current]];
    }, (value) => {
      choose(block, value);
      return null;
    });
    field.SERIALIZABLE = false;
    const {showEditor_, getValue} = field;
    field.getValue = () => {
      const shape = block.blockInfoText ? shapeOf(block) : null;
      return shape ? functionKey(shape) : getValue.call(field);
    };
    field.showEditor_ = function (...args) {
      if (block.isInFlyout) return;
      opening = true;
      try {
        showEditor_.apply(this, args);
      } finally {
        opening = false;
      }
    };
    return field;
  };

  // ---- changes ---------------------------------------------------------------------------------------

  /** Changes what a block saves, and tells the VM and undo. */
  const change = (block: BlockSvg, info: Info, show?: (block: BlockSvg) => void) => {
    const before = Xml.domToText(block.mutationToDom());
    block.blockInfoText = JSON.stringify(info);
    show?.(block);
    const after = Xml.domToText(block.mutationToDom());
    if (before !== after && Events.isEnabled()) Events.fire(new Events.BlockChange(block, 'mutation', null, before, after));
  };
  /** Takes what is in inputs out of them. What someone put there stays beside the block. */
  const empty = (block: BlockSvg, inputs: readonly string[]) => {
    for (const input of inputs) {
      const connection = block.getInput(input)?.connection;
      const child = connection?.targetBlock();
      connection?.setShadowDom(null);
      if (child?.isShadow()) child.dispose();
      else if (child) {
        child.unplug();
        child.bumpNeighbours_?.();
      }
    }
    // Undo goes backwards. The inputs must come back before what was in them, so that has to be reported first.
    Events.fireNow_();
  };
  const fill = (block: BlockSvg, input: string, shadow: Element | null) => {
    const connection = block.getInput(input)?.connection;
    if (!connection || !shadow) return;
    connection.setShadowDom(shadow);
    connection.respawnShadow_();
  };

  const applyShape = (block: BlockSvg, wanted: CallShape, renames: Renames = []) => {
    const old = shapeOf(block);
    if (!old) return;
    const shape = keepInputs(old, wanted, renames);
    if (JSON.stringify(shape) === JSON.stringify(old)) return showLabel(block);
    const kept = new Set(shape.parameters.map(({input}) => input));
    empty(block, old.parameters.flatMap(({input}) => kept.has(input) ? [] : [input]));
    change(block, host.callInfo(shape), showCall);
    for (const parameter of shape.parameters) {
      if (!old.parameters.some(({input}) => input === parameter.input)) fill(block, parameter.input, shadowOf(parameter));
    }
  };
  const choose = (block: BlockSvg, value: string) => {
    const target = shownTarget();
    const found = host.functions(target).find((definition) => functionKey(definition) === value);
    const shape = found && callShapeOf(found);
    if (shape) together(() => applyShape(block, shape));
  };

  const applyValues = (hat: BlockSvg, values: DefinitionValues, renames: Renames) => {
    const old = host.definitionBlock(valuesOf(hat)!);
    const next = host.definitionBlock(values);
    const changed = (left: DefinitionBlock, right: DefinitionBlock) => left.arguments.filter(({input, info}) =>
      JSON.stringify(info) !== JSON.stringify(right.arguments.find((other) => other.input === input)?.info));
    empty(hat, changed(old, next).map(({input}) => input));
    change(hat, next.info, showHat);
    for (const {input, info} of changed(next, old)) fill(hat, input, argumentShadow(info));
    // The arguments in the script take their new names.
    const named = new Map(renames);
    for (const block of hat.getDescendants(false)) {
      if (block.type !== opcodes.argument || block.isShadow()) continue;
      const name = named.get(String(infoOf(block).argumentName));
      const info = name === undefined ? undefined : next.arguments.find((argument) => argument.name === name)?.info;
      if (info) {
        change(block, info, () => redraw(block, () => block.inputList.at(-1)!.fieldRow.at(-1)!.setText(label(name!))));
      }
    }
  };

  // ---- the dialog ------------------------------------------------------------------------------------

  const isTaken = (target: RuntimeTarget, name: string, exceptId?: string) =>
    host.functions().some((definition) => definition.target === target && definition.name === name && definition.id !== exceptId);
  const schemaOf = (parameters: EnteredFunction['parameters'], old?: Info) => {
    const properties = (old?.properties ?? {}) as Record<string, Info>;
    return JSON.stringify({
      ...old, type: 'object',
      properties: Object.fromEntries(parameters.map(({was, name, type}) => {
        const rule = was === undefined ? undefined : properties[was];
        // What else the form said about an argument stays, unless its type is another.
        return [name, rule && (type === 'function' ? rule['x-function'] !== undefined : rule.type === type) ? rule :
          type === 'function' ? {'x-function': {}} : {type}];
      })),
      required: parameters.map(({name}) => name), additionalProperties: false
    });
  };

  const make = () => {
    const target = shownTarget();
    if (!target) return;
    const texts = host.texts();
    openFunctionDialog({
      document, texts, title: texts.makeTitle(target.isStage ? texts.stage : target.getName?.() ?? ''),
      initial: {name: '', scope: 'global', parameters: []}, isStage: target.isStage === true, isTaken: (name) => isTaken(target, name)
    }, ({name, scope, parameters}) => {
      const {info, arguments: shown} = host.definitionBlock({
        id: newFunctionId(), name, scope, description: '', schema: schemaOf(parameters), returns: '', exportAs: 'none', runMode: 'instant'
      });
      const workspace = editor.getMainWorkspace();
      const {viewLeft, viewTop} = workspace.getMetrics();
      const xml = definitionBlockXml({type: opcodes.hat, info}, shown.map((argument) => ({...argument, type: opcodes.argument})));
      together(() => {
        const block = Xml.domToBlock(dom(xml)!, workspace);
        block.moveBy(viewLeft / workspace.scale + 48, viewTop / workspace.scale + 48 + LINE);
        block.select?.();
      });
    });
  };
  /** The arguments may have been given a schema that this dialog has no place for, such as an optional one. */
  const editable = (hat: BlockSvg) => {
    const id = valuesOf(hat)?.id;
    const definition = host.functions().find((other) => other.id === id);
    return definition !== undefined && callShapeOf(definition) !== null;
  };
  const edit = (hat: BlockSvg) => {
    const target = shownTarget();
    const values = valuesOf(hat);
    const definition = values && host.functions().find(({id}) => id === values.id);
    const shape = definition && callShapeOf(definition);
    if (!target || !values || !shape) return;
    const texts = host.texts();
    openFunctionDialog({
      document, texts, title: texts.changeTitle(values.name),
      initial: {name: values.name, scope: values.scope, parameters: shape.parameters.map(({name, type}) => ({was: name, name, type}))},
      isStage: target.isStage === true, isTaken: (name) => isTaken(target, name, values.id)
    }, ({name, scope, parameters}) => {
      const renames = parameters.flatMap(({was, name: now}): [string, string][] => was === undefined || was === now ? [] : [[was, now]]);
      together(() => {
        applyValues(hat, {...values, name, scope, schema: schemaOf(parameters, definition.parameters)}, renames);
        Events.fireNow_();
        follow(renames, values.id);
      });
    });
  };

  // ---- following -------------------------------------------------------------------------------------

  const known: {id: string; from: string; to: string}[] = [];
  /** Makes every block that names a function show and save what its definition says now. */
  const follow = (renames: Renames = [], renamedId?: string) => {
    if (renamedId !== undefined) for (const [from, to] of renames) known.push({id: renamedId, from, to});
    const all = host.functions();
    const byId = new Map(all.flatMap((definition) => definition.id === undefined ? [] : [[definition.id, definition] as const]));
    /** Undo and redo change the names again, and tell nothing about them. */
    const renamesOf = (old: CallShape, wanted: CallShape): Renames => {
      if (wanted.id === renamedId) return renames;
      const has = ({parameters}: CallShape, name: string) => parameters.some((parameter) => parameter.name === name);
      return known.flatMap(({id, from, to}) => id !== wanted.id ? [] : [[from, to], [to, from]] as const)
        .filter(([before, after]) => has(old, before) && !has(wanted, before) && has(wanted, after) && !has(old, after));
    };
    const nameOf = (value: unknown): string | undefined => {
      const key = readFunctionKey(String(value ?? ''));
      const found = key && byId.get(key.id);
      return found && found.name !== key.name ? functionKey(found) : undefined;
    };
    const target = shownTarget();
    const workspace = editor.getMainWorkspace();
    for (const block of workspace.getAllBlocks()) {
      if (block.type === opcodes.call && block.functionShown) {
        const old = shapeOf(block);
        const definition = byId.get(old?.id ?? '');
        const shape = definition && callShapeOf(definition);
        if (old && shape) applyShape(block, shape, renamesOf(old, shape));
        else showLabel(block);
      }
      for (const {opcode, field} of host.menus) {
        const name = block.type === opcode ? nameOf(block.getFieldValue(field)) : undefined;
        if (name) block.setFieldValue(name, field);
      }
    }
    for (const other of host.targets()) {
      if (other === target || other.isOriginal === false) continue;
      let changed = false;
      const blocks = other.blocks._blocks;
      for (const block of Object.values(blocks)) {
        if (block.opcode === opcodes.call) {
          const old = readCallShape({mutation: block.mutation}, undefined);
          const definition = byId.get(old?.id ?? '');
          const wanted = definition && callShapeOf(definition);
          if (old && wanted) changed = alignHidden(blocks, block, old, keepInputs(old, wanted, renamesOf(old, wanted)), host, removed) || changed;
        }
        for (const {opcode, field} of host.menus) {
          const saved = block.opcode === opcode ? block.fields?.[field] : undefined;
          const name = nameOf(saved?.value);
          if (saved && name) {
            saved.value = name;
            changed = true;
          }
        }
      }
      if (changed) (other.blocks as {resetCache?(): void}).resetCache?.();
    }
  };

  /** What was in the calls of the other sprites for arguments that are gone, for when undo brings these back. */
  const removed: RemovedValues = new Map();

  /** Where each function was last, so that a copy can be told from it. */
  const places = new Map<string, {target: RuntimeTarget; blockId: string}>();
  const separateCopies = (complete: boolean) => {
    const found = new Map<string, {target: RuntimeTarget; block: SerializedBlock}[]>();
    for (const target of host.targets()) {
      if (target.isOriginal === false) continue;
      for (const block of Object.values(target.blocks._blocks)) {
        const id = block.opcode === opcodes.hat ? readDefinitionValues(block.mutation)?.id : undefined;
        if (id !== undefined) found.set(id, [...found.get(id) ?? [], {target, block}]);
      }
    }
    for (const [id, hats] of found) {
      const place = places.get(id);
      const first = hats.find(({target, block}) => target === place?.target && block.id === place.blockId) ?? hats[0]!;
      places.set(id, {target: first.target, blockId: first.block.id});
      for (const hat of hats) if (hat !== first) separate(id, hat, first.target, complete);
    }
  };
  const separate = (id: string, {target, block}: {target: RuntimeTarget; block: SerializedBlock}, from: RuntimeTarget, complete: boolean) => {
    const shown = target === shownTarget() ? editor.getMainWorkspace().getBlockById(block.id) : null;
    if (shown && !complete && !created?.ids?.includes(block.id)) return;
    const values = readDefinitionValues(block.mutation)!;
    const blocks = target.blocks._blocks;
    const taken = new Set(Object.values(blocks).flatMap((other) =>
      other.id !== block.id && other.opcode === opcodes.hat ? [readDefinitionValues(other.mutation)?.name] : []));
    let {name} = values;
    const base = name.replace(/\d+$/u, '');
    for (let number = 2; taken.has(name); number += 1) name = `${base}${number}`;
    const copy: DefinitionValues = {...values, id: newFunctionId(), name};
    places.set(copy.id!, {target, blockId: block.id});
    // In a copied sprite, everything that called its own function calls the copy.
    const everywhere = target !== from && values.scope === 'sprite';
    const rename = (value: unknown) => readFunctionKey(String(value ?? ''))?.id === id ? functionKey(copy) : undefined;
    if (shown?.functionShown && valuesOf(shown)?.id === id) {
      withItsCreation(shown, () => {
        change(shown, host.definitionBlock(copy).info, showHat);
        for (const inside of shown.getDescendants(false)) {
          const shape = inside.type === opcodes.call ? shapeOf(inside) : null;
          if (shape?.id === id) change(inside, host.callInfo({...shape, id: copy.id!, name}), showLabel);
          for (const {opcode, field} of host.menus) {
            const value = inside.type === opcode ? rename(inside.getFieldValue(field)) : undefined;
            if (value) inside.setFieldValue(value, field);
          }
        }
      });
      return;
    }
    block.mutation = {...block.mutation as Info, blockInfo: host.definitionBlock(copy).info};
    for (const inside of everywhere ? Object.values(blocks) : descendantsOf(blocks, block)) {
      const shape = inside.opcode === opcodes.call ? readCallShape({mutation: inside.mutation}, undefined) : null;
      if (shape?.id === id) inside.mutation = {...inside.mutation as Info, blockInfo: host.callInfo({...shape, id: copy.id!, name})};
      for (const {opcode, field} of host.menus) {
        const saved = inside.opcode === opcode ? inside.fields?.[field] : undefined;
        const value = rename(saved?.value);
        if (saved && value) saved.value = value;
      }
    }
    (target.blocks as {resetCache?(): void}).resetCache?.();
  };

  // ---- the blocks of the editor ----------------------------------------------------------------------

  const hasId = (mutation: Element, key: 'namedFunction' | 'namedDefinition') => {
    const info = JSON.parse(savedText(mutation)) as Info;
    return (info[key] as {id?: unknown} | undefined)?.id !== undefined;
  };
  const extend = (type: string, wrap: (given: Definition) => Partial<Definition>) => {
    // The editor defines its blocks again after a change of language or colours, so every definition is extended.
    const extended = (definition: Definition | undefined) => {
      if (!definition) return undefined;
      const given = (definition as {[GIVEN]?: Definition})[GIVEN] ?? definition;
      return Object.assign({...given, ...wrap(given)}, {[GIVEN]: given}) as Definition;
    };
    let current = extended(Blocks[type]);
    Object.defineProperty(Blocks, type, {
      configurable: true, enumerable: true,
      get: () => current,
      set: (definition: Definition | undefined) => {
        current = extended(definition);
      }
    });
  };
  extend(opcodes.call, (given) => ({
    domToMutation(this: BlockSvg, mutation: Element) {
      if (!this.functionShown && !hasId(mutation, 'namedFunction')) return given.domToMutation.call(this, mutation);
      layOut(given, this, mutation, () => {
        const {call: [before, after]} = host.texts();
        const head = this.appendDummyInput(HEAD);
        if (before) head.appendField(before);
        head.appendField(chooser(this), FIELD);
        if (after) head.appendField(after);
      }, showCall);
    }
  }));
  extend(opcodes.hat, (given) => ({
    domToMutation(this: BlockSvg, mutation: Element) {
      if (!this.functionShown && !hasId(mutation, 'namedDefinition')) return given.domToMutation.call(this, mutation);
      layOut(given, this, mutation, () => {
        this.appendDummyInput(HEAD).appendField(new FieldImage(host.icon, 24, 24, '')).appendField('-');
      }, showHat);
    },
    customContextMenu(this: BlockSvg, options: {text: string; enabled: boolean; callback(): void}[]) {
      if (!this.isInFlyout && this.functionShown) options.push({text: host.texts().change, enabled: editable(this), callback: () => edit(this)});
    }
  }));
  extend(opcodes.argument, (given) => ({
    domToMutation(this: BlockSvg, mutation: Element) {
      if (!this.blockInfoText || this.blockInfoText === '{}') return given.domToMutation.call(this, mutation);
      // Undo of a new name.
      this.blockInfoText = savedText(mutation);
      redraw(this, () => this.inputList.at(-1)!.fieldRow.at(-1)!.setText(label(String(infoOf(this).argumentName))));
    }
  }));
  const removeMenus = installCascadingMenus(blockly, (opcode, field) => {
    const target = shownTarget();
    const isOwn = (opcode === opcodes.call && field === FIELD) || host.menus.some((menu) => menu.opcode === opcode && menu.field === field);
    return isOwn && target ? functionGroups(host, target) : undefined;
  });
  const removeCopying = letArgumentsBeCopied(blockly, opcodes);
  const note = (event: BlockEvent) => {
    if (event.type === 'create' && event.recordUndo !== false) created = event;
    if (event.type !== 'ui' && event.group) lastGroup = event.group;
  };
  /** An editor may open another workspace. */
  let listening: Workspace | null = null;
  const listen = (to: Workspace | null) => {
    if (to === listening) return;
    listening?.removeChangeListener(note);
    to?.addChangeListener(note);
    listening = to;
  };
  listen(editor.getMainWorkspace());

  return {
    make,
    separateCopies() {
      listen(editor.getMainWorkspace());
      separateCopies(false);
    },
    follow() {
      const workspace = editor.getMainWorkspace();
      listen(workspace);
      if (!workspace) return true;
      if (workspace.isDragging?.()) return false;
      separateCopies(true);
      together(() => follow(), lastGroup || true);
      return true;
    },
    dispose() {
      listen(null);
      removeMenus?.();
      removeCopying?.();
    }
  };
}

/** The wanted shape, with the inputs of the old one for the arguments that it already had. */
export function keepInputs(old: CallShape, wanted: CallShape, renames: Renames = []): CallShape {
  const was = new Map(renames.map(([from, to]) => [to, from]));
  const reused = wanted.parameters.map(({name, type}) => old.parameters.find((parameter) =>
    parameter.name === (was.get(name) ?? name) && (parameter.type === 'boolean') === (type === 'boolean'))?.input);
  const taken = new Set([...reused, ...old.parameters.map(({input}) => input)]);
  let number = 0;
  const free = () => {
    do number += 1; while (taken.has(`ARG${number}`));
    return `ARG${number}`;
  };
  return {...wanted, parameters: wanted.parameters.map((parameter, index) => ({...parameter, input: reused[index] ?? free()}))};
}

function descendantsOf(blocks: Record<string, SerializedBlock>, top: SerializedBlock): SerializedBlock[] {
  const found: SerializedBlock[] = [];
  const visit = (id: string | null | undefined) => {
    const block = id ? blocks[id] : undefined;
    if (!block) return;
    found.push(block);
    for (const input of Object.values(block.inputs ?? {})) visit(input.block);
    visit(block.next);
  };
  visit(top.id);
  return found;
}

/** By the call, its function, and the argument with its type. */
type RemovedValues = Map<string, {input: SerializedInput; blocks: SerializedBlock[]}>;

/** Changes a call in a sprite that is not shown. A value for an argument that is gone goes with it, and comes back with it. */
function alignHidden(
  blocks: Record<string, SerializedBlock>, block: SerializedBlock, old: CallShape, shape: CallShape, host: FunctionEditorHost, removed: RemovedValues
): boolean {
  if (JSON.stringify(old) === JSON.stringify(shape)) return false;
  block.mutation = {...block.mutation as Info, blockInfo: host.callInfo(shape)};
  const place = ({name, type}: CallParameter, {id}: CallShape) => JSON.stringify([block.id, id, name, type]);
  const contents = (input: SerializedInput) => [...new Set([input.block, input.shadow])].flatMap((id) => {
    const top = id ? blocks[id] : undefined;
    return top ? descendantsOf(blocks, top) : [];
  });
  const inputs: Record<string, SerializedInput> = {};
  for (const parameter of old.parameters) {
    const input = block.inputs?.[parameter.input];
    if (!input || shape.parameters.some((other) => other.input === parameter.input)) continue;
    const inside = contents(input);
    removed.set(place(parameter, old), {input, blocks: inside});
    for (const {id} of inside) delete blocks[id];
  }
  for (const parameter of shape.parameters) {
    const {input: name, type} = parameter;
    const kept = old.parameters.some(({input}) => input === name) ? block.inputs?.[name] : undefined;
    const back = kept ? undefined : removed.get(place(parameter, shape));
    if (kept) inputs[name] = kept;
    else if (back && back.blocks.every(({id}) => !blocks[id])) {
      for (const inside of back.blocks) blocks[inside.id] = inside;
      inputs[name] = {...back.input, name} as SerializedInput;
    } else if (type !== 'boolean') {
      const id = newFunctionId().slice(0, 20);
      const [opcode, field, value] = type === 'string' || type === 'function' ? ['text', 'TEXT', ''] as const : ['math_number', 'NUM', '0'] as const;
      blocks[id] = {id, opcode, fields: {[field]: {name: field, value}}, inputs: {}, next: null, parent: block.id, shadow: true, topLevel: false} as SerializedBlock;
      inputs[name] = {name, block: id, shadow: id} as SerializedInput;
    }
  }
  block.inputs = inputs;
  return true;
}

/** A drag of an argument out of its hat takes a copy, as in a custom block. TurboWarp Plus Editor does the same itself. */
function letArgumentsBeCopied(blockly: unknown, {argument, hat}: FunctionEditorHost['opcodes']): (() => void) | undefined {
  interface Side {type: number; getSourceBlock(): BlockSvg}
  const {scratchBlocksUtils: utils, RenderedConnection: connections, INPUT_VALUE} = blockly as {
    scratchBlocksUtils?: {isShadowArgumentReporter(block: BlockSvg): boolean};
    RenderedConnection?: {prototype: {isConnectionAllowed(candidate: Side, ...rest: unknown[]): boolean}};
    INPUT_VALUE?: number;
  };
  if (!utils?.isShadowArgumentReporter || !connections) return undefined;
  const {isShadowArgumentReporter} = utils;
  const isReporter = (block: BlockSvg) => isShadowArgumentReporter(block) || (block.isShadow() && block.type === argument);
  utils.isShadowArgumentReporter = isReporter;
  const {prototype} = connections;
  const {isConnectionAllowed} = prototype;
  const allowed: typeof isConnectionAllowed = function (this: unknown, candidate, ...rest) {
    return !(candidate.type === INPUT_VALUE && candidate.getSourceBlock().type === hat) && isConnectionAllowed.call(this, candidate, ...rest);
  };
  prototype.isConnectionAllowed = allowed;
  return () => {
    if (utils.isShadowArgumentReporter === isReporter) utils.isShadowArgumentReporter = isShadowArgumentReporter;
    if (prototype.isConnectionAllowed === allowed) prototype.isConnectionAllowed = isConnectionAllowed;
  };
}
