// Functions with an id in the real VM and Scratch Blocks, with the built extension.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const EditorRuntime: any;

const ID = 'kubohiroyanamedfunctions';
const HAT = `${ID}_defineFunctionWithArguments`;
const CALL = `${ID}_callFunctionWithInputs`;
const START = `${ID}_startFunctionWithInputs`;
const ARGUMENT = `${ID}_namedArgument`;
const costume = {name: 'blank', assetId: '00000000000000000000000000000000', md5ext: '00000000000000000000000000000000.svg',
  dataFormat: 'svg', rotationCenterX: 0, rotationCenterY: 0};
const base = {variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, sounds: [], currentCostume: 0, volume: 100, costumes: [costume]};
const sprite = (name: string, layerOrder: number) => ({
  ...base, isStage: false, name, layerOrder, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around'
});
const project = {
  targets: [
    {...base, name: 'Stage', isStage: true, variables: {log: ['log', '']}, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off'},
    sprite('One', 1), sprite('Two', 2)
  ],
  monitors: [], extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'test'}
};
// Following waits until an edit is complete.
const wait = (ms = 260) => new Promise((resolve) => setTimeout(resolve, ms));

/** Dynamic blocks as scratch-gui defines them (src/lib/define-dynamic-block.js). The test runtime leaves them out. */
const defineDynamicBlock = (blockly: any, type: string) => ({
  init(this: any) {
    this.jsonInit({type, inputsInline: true, colour: '#0fbd8c', colourSecondary: '#0da57a', colourTertiary: '#0b8e69'});
    this.blockInfoText = '{}';
    this.needsBlockInfoUpdate = true;
  },
  mutationToDom(this: any) {
    const container = document.createElement('mutation');
    container.setAttribute('blockInfo', this.blockInfoText);
    return container;
  },
  domToMutation(this: any, xml: Element) {
    const text = xml.getAttribute('blockInfo');
    if (!text) return;
    if (!this.needsBlockInfoUpdate) throw new Error('Attempted to update block info twice');
    delete this.needsBlockInfoUpdate;
    this.blockInfoText = text;
    const {blockType, text: label, arguments: given} = JSON.parse(text);
    if (blockType === 'hat') this.setNextStatement(true);
    else this.setOutput(true);
    this.setOutputShape(blockType === 'hat' ? blockly.OUTPUT_SHAPE_SQUARE : blockType === 'Boolean' ? blockly.OUTPUT_SHAPE_HEXAGONAL : blockly.OUTPUT_SHAPE_ROUND);
    const args: unknown[] = [];
    this.interpolate_(label.replace(/\[(.+?)]/g, (_match: string, name: string) => {
      const {type: kind, dataURI} = given[name];
      args.push(kind === 'image' ? {type: 'field_image', src: dataURI, width: 24, height: 24} :
        {type: 'input_value', name, ...(kind === 'Boolean' ? {check: 'Boolean'} : {})});
      return `%${args.length}`;
    }), args);
  }
});

(globalThis as any).setup = async (language: string) => {
  const mount = document.getElementById('workspace')!;
  mount.style.cssText = 'position:absolute;left:0;top:0;width:1000px;height:700px';
  const host = await EditorRuntime.start(mount, {locale: language});
  const {vm, workspace} = host;
  const registered: any[] = [];
  (globalThis as any).Scratch = {
    ...EditorRuntime.vmModules.ScratchCommon,
    translate: Object.assign((message: string | {default: string}) => typeof message === 'string' ? message : message.default, {language, setup: () => undefined}),
    extensions: {unsandboxed: true, register: (extension: unknown) => registered.push(extension)},
    gui: {getBlockly: () => host.getBlockly()},
    vm
  };
  // @ts-expect-error The bundle is a classic script with no types; importing it runs it.
  await import('../../dist/turbowarp-named-functions.js');
  const dynamic = [HAT, CALL, START, ARGUMENT];
  const define = () => {
    const {Blocks} = (globalThis as any).Blockly;
    for (const type of dynamic) Blocks[type] = defineDynamicBlock((globalThis as any).Blockly, type);
  };
  define();
  host.registerExtension(registered[0]);
  await host.loadProject(project);
  await wait();
  const blockly = (globalThis as any).Blockly;
  const targetOf = (name: string) => vm.runtime.targets.find((target: any) => target.getName() === name);
  const info = (block: any) => JSON.parse(block.blockInfoText);
  const definition = (block: any) => info(block).namedDefinition;
  const all = (type: string) => workspace.getAllBlocks().filter((block: any) => block.type === type);
  const hat = (name: string) => all(HAT).find((block: any) => definition(block).name === name);
  const escape = (value: unknown) => JSON.stringify(value).replace(/[<>&'"]/g, (found) => `&#${found.charCodeAt(0)};`);
  const make = (xml: string) => blockly.Xml.domToBlock(blockly.Xml.textToDom(`<xml>${xml}</xml>`).firstChild, workspace);
  const point = (element: Element) => {
    const {x, y, width, height} = element.getBoundingClientRect();
    return {x: x + width / 2, y: y + height / 2};
  };
  const valueOf = (child: any) => child?.getFieldValue('NUM') ?? child?.getFieldValue('TEXT') ?? null;
  (globalThis as any).functions = {
    open: () => registered[0].makeFunction(),
    edit: async (name: string) => {
      const options: any[] = [];
      hat(name).customContextMenu(options);
      options[0].callback();
      return options.map(({text}) => text);
    },
    hats: () => all(HAT).map((block: any) => {
      const {name, scope} = definition(block);
      return [name, scope, ...block.inputList.filter(({connection}: any) => connection)
        .map(({connection}: any) => info(connection.targetBlock()).argumentName)].join(' ');
    }),
    id: (name: string) => definition(hat(name)).id,
    /** What the call blocks show, and what the VM saves for them. */
    calls: (type = CALL) => all(type).map((block: any) => {
      const {mutation} = vm.editingTarget.blocks._blocks[block.id];
      return [block.getField('FUNCTION').getText(), mutation.blockInfo.namedFunction.name,
        ...block.inputList.filter(({connection}: any) => connection).map((input: any) => `${input.fieldRow[0].getText()}=${valueOf(input.connection.targetBlock())}`)].join(' ');
    }),
    /** The calls of a sprite that is not shown. */
    hiddenCalls: (sprite: string, type = CALL) => {
      const blocks = targetOf(sprite).blocks._blocks as Record<string, any>;
      return Object.values(blocks).filter(({opcode}) => opcode === type).map((block) => {
        const {name, parameters} = block.mutation.blockInfo.namedFunction;
        return [name, ...parameters.map(({input, name: argument}: any) => {
          const {fields} = blocks[block.inputs[input].block]!;
          return `${argument}=${(fields.NUM ?? fields.TEXT).value}`;
        }), Object.keys(block.inputs).length === parameters.length ? '' : 'left over'].join(' ').trim();
      });
    },
    count: (sprite: string) => Object.keys(targetOf(sprite).blocks._blocks).length,
    /** Puts `return first (operator) second` under a hat, with its own arguments. */
    body: async (name: string, operator: string, [first, second]: [string, string]) => {
      const top = hat(name);
      const own = (argument: string) => {
        const {connection} = top.inputList.find((input: any) => input.connection && info(input.connection.targetBlock()).argumentName === argument);
        return `<block type="${ARGUMENT}"><mutation blockInfo="${escape(info(connection.targetBlock()))}"/></block>`;
      };
      const [left, right] = operator === 'operator_join' ? ['STRING1', 'STRING2'] : ['NUM1', 'NUM2'];
      top.nextConnection.connect(make(`<block type="${ID}_returnValue"><value name="VALUE"><block type="${operator}">` +
        `<value name="${left}">${own(first)}</value><value name="${right}">${own(second)}</value></block></value></block>`).previousConnection);
      await wait();
    },
    bodyArguments: (name: string) => hat(name).getDescendants(false).filter((block: any) => block.type === ARGUMENT && !block.isShadow())
      .map((block: any) => [info(block).argumentName, block.inputList[0].fieldRow[0].getText()].join('/')),
    /** The green flag sets the log to what the function gives. The block is the one of the palette. */
    call: async (owner: string, name: string, values: number[]) => {
      const {id} = Object.values<any>(targetOf(owner).blocks._blocks).filter(({opcode}) => opcode === HAT)
        .map(({mutation}) => mutation.blockInfo.namedDefinition).find((saved) => saved.name === name);
      const found = registered[0].getInfo().blocks.find((block: any) => block.namedFunction?.id === id);
      const inputs = values.map((value, index) => `<value name="ARG${index + 1}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`);
      make('<block type="event_whenflagclicked"><next><block type="data_setvariableto"><field name="VARIABLE" id="log">log</field><value name="VALUE">' +
        `<block type="${CALL}"><mutation blockInfo="${escape(found)}"/>${inputs.join('')}</block></value></block></next></block>`).moveBy(40, 400);
      await wait();
    },
    /** The green flag sets the log to what the function gives, or to why it failed, once it is over. */
    start: async (name: string, values: number[]) => {
      const found = registered[0].getInfo().blocks.find((block: any) => block.opcode === 'startFunctionWithInputs' && block.namedFunction?.name === name);
      const inputs = values.map((value, index) => `<value name="ARG${index + 1}"><shadow type="math_number"><field name="NUM">${value}</field></shadow></value>`);
      const set = (opcode: string) => `<block type="data_setvariableto"><field name="VARIABLE" id="log">log</field><value name="VALUE"><block type="${ID}_${opcode}"/></value></block>`;
      make(`<block type="event_whenflagclicked"><next><block type="${ID}_awaitBranches"><value name="PROMISE">` +
        `<block type="${START}"><mutation blockInfo="${escape(found)}"/>${inputs.join('')}</block></value>` +
        `<statement name="SUBSTACK">${set('awaitedResult')}</statement><statement name="SUBSTACK2">${set('awaitedError')}</statement></block></next></block>`).moveBy(40, 400);
      await wait();
    },
    runLater: async (sprite: string, compiled: boolean) => {
      vm.setCompilerOptions({enabled: compiled});
      const target = targetOf(sprite);
      const {log} = vm.runtime.getTargetForStage().variables;
      log.value = '-';
      vm.runtime._pushThread(Object.values<any>(target.blocks._blocks).find(({opcode}) => opcode === 'event_whenflagclicked').id, target);
      for (let step = 0; step < 20; step++) {
        vm.runtime._step();
        await wait(0);
      }
      return log.value;
    },
    menu: () => point(all(CALL)[0].getField('FUNCTION').fieldGroup_),
    argument: (name: string, index: number) => point(hat(name).getInput(`ARG${index}`).connection.targetBlock().getSvgRoot()),
    loose: () => workspace.getTopBlocks().filter(({type}: any) => type === ARGUMENT).map((block: any) => info(block).argumentName),
    /** As duplicating a script in its menu, or pasting it. */
    copyHat: async (name: string) => {
      const dom = blockly.Xml.blockToDom(hat(name));
      for (const element of [dom, ...dom.querySelectorAll('[id]')]) element.removeAttribute('id');
      blockly.Events.setGroup(true);
      blockly.Xml.domToBlock(dom, workspace).moveBy(500, 60);
      blockly.Events.setGroup(false);
      await wait();
    },
    remove: async (name: string) => {
      blockly.Events.setGroup(true);
      hat(name).dispose();
      blockly.Events.setGroup(false);
      await wait();
    },
    copySprite: async () => {
      await vm.duplicateSprite(vm.editingTarget.id);
      await wait();
    },
    show: async (name: string) => {
      vm.setEditingTarget(targetOf(name).id);
      await wait();
    },
    undo: async (redo: boolean) => {
      workspace.undo(redo);
      await wait();
    },
    run: (sprite: string, compiled: boolean) => {
      vm.setCompilerOptions({enabled: compiled});
      const target = targetOf(sprite);
      const {log} = vm.runtime.getTargetForStage().variables;
      log.value = '-';
      const flag = Object.values<any>(target.blocks._blocks).find(({opcode}) => opcode === 'event_whenflagclicked');
      vm.runtime._pushThread(flag.id, target);
      for (let step = 0; step < 10; step++) vm.runtime._step();
      return [log.value, registered[0].lastError()].join('|');
    },
    settle: () => wait(),
    reload: async () => {
      await host.loadProject(vm.toJSON());
      await wait();
    }
  };
};

export {};
