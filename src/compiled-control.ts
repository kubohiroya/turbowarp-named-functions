/**
 * `break`, `continue` and `try` in compiled scripts, as the statements of JavaScript that they are named after.
 *
 * It extends the VM's compiler as `compiled-calls.ts` does, and only there. Without the parts of the compiler, and for
 * what has no such statement, such as a `break` outside a loop, the script is left to the interpreter, where the blocks
 * themselves do the work (`loop-control.ts`, `try-catch.ts`) and say what is wrong.
 *
 * The VM guesses the type of variables from the blocks before. A jump or an error skips blocks, so nothing may be
 * guessed from the end of a body it can leave: `FORGET` stands there, which has no code of its own.
 */
import type {CompilerParts, GeneratorOf, JSGenerator, StackNode, ScriptGenerator} from './compiled-calls.js';
import type {RuntimeLike, RuntimeThread} from './runtime-types.js';

export interface ControlOptions {
  opcodes: {breakLoop: string; continueLoop: string; tryCatch: string; caughtError: string};
  /** The loops of this extension, which also keep the item. */
  itemLoops(): ReadonlySet<string>;
  /** Ends the loops for items in which these blocks were. */
  endItemLoops(thread: RuntimeThread, states: readonly Record<string, unknown>[]): void;
  /** For the code of `try`: before its first blocks, for an error in them, and after them. */
  enter(thread: RuntimeThread): unknown;
  caught(entered: unknown, reason: unknown): object;
  leave(entered: unknown): void;
  partOf(caught: object, part: string): string | number | boolean;
}

/** A loop in the tree, and how it is left. */
interface Loop {
  kind: 'loop';
  items?: ControlOptions;
  breaks: boolean;
  continues: boolean;
  /** In the code. */
  name?: string;
  frame?: string;
}
/** `scope` of Named Values, a loop that ends its scope when it runs again. */
interface Scope {
  kind: 'scope';
  id: string;
  opcode: string;
  frame?: string;
}
/** A loop of another extension finishes its work when its block runs again, which leaving it would skip. */
interface Closed {
  kind: 'closed';
}
export type ControlNode =
  | {kind: 'jump'; how: 'break' | 'continue'; loop: Loop}
  | {kind: 'try'; control: ControlOptions}
  | {kind: 'caught'; control: ControlOptions; part: string}
  | {kind: 'forget'};

/** The loops of Control. */
export const LOOPS: ReadonlySet<string> = new Set([
  'control_repeat', 'control_repeat_until', 'control_while', 'control_for_each', 'control_forever'
]);
const SCOPE = 'kubohiroyanamedvalues_scope';

interface Tools {
  override: GeneratorOf['override'];
  use(self: JSGenerator, value: unknown): string;
  controlsOf(runtime: RuntimeLike): ControlOptions[];
}

export function extendControl(parts: CompilerParts, {override, use, controlsOf}: Tools): void {
  const {ScriptTreeGenerator, JSGenerator, IntermediateInput, IntermediateStackBlock, InputOpcode, StackOpcode, InputType} = parts;
  const made = new WeakMap<object, Loop | Scope>();
  const forget = () => new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, {named: {kind: 'forget'}, arguments: []}) as StackNode;

  // ---- blocks → tree
  const around = new WeakMap<ScriptGenerator, Array<Loop | Scope | Closed>>();
  const inside = <T>(self: ScriptGenerator, place: Loop | Scope | Closed, action: () => T): T => {
    const places = around.get(self) ?? [];
    around.set(self, places);
    places.push(place);
    try {
      return action();
    } finally {
      places.pop();
    }
  };
  /** The loop that a block leaves. An error makes the VM run the script without the compiler. */
  const loopAround = (self: ScriptGenerator): Loop => {
    const found = around.get(self)?.filter(({kind}) => kind !== 'scope').at(-1);
    if (found?.kind !== 'loop') throw new Error('This block has no loop to leave, which the interpreter reports.');
    return found;
  };

  override(ScriptTreeGenerator, {
    descendInput(self, original, block, preserveStrings) {
      const control = controlsOf(self.runtime).find(({opcodes}) => opcodes.caughtError === block.opcode);
      if (!control) return original(block, preserveStrings);
      // Left to the block itself when it is not in the lower part of `try`, where the code finds no error.
      return new IntermediateInput(InputOpcode.PROCEDURE_CALL, InputType.ANY, {
        named: {kind: 'caught', control, part: String(block.fields?.PART?.value ?? '')},
        arguments: [original(block, preserveStrings)]
      }, true);
    },
    descendStackedBlock(self, original, block) {
      const controls = controlsOf(self.runtime);
      for (const control of controls) {
        const {opcodes} = control;
        if (block.opcode === opcodes.breakLoop || block.opcode === opcodes.continueLoop) {
          const loop = loopAround(self);
          const how = block.opcode === opcodes.breakLoop ? 'break' : 'continue';
          loop[`${how}s`] = true;
          return new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, {named: {kind: 'jump', how, loop}, arguments: []});
        }
        if (block.opcode === opcodes.tryCatch) {
          const substacks: Record<number, unknown> = {};
          for (const [at, name] of [[1, 'SUBSTACK'], [2, 'SUBSTACK2']] as const) {
            if (!block.inputs?.[name]?.block) continue;
            const stack = self.descendSubstack(block, name);
            stack.blocks.push(forget());
            substacks[at] = stack;
          }
          // Of the same kind as other blocks with blocks inside, so the optimizer looks into them.
          return new IntermediateStackBlock(StackOpcode.COMPATIBILITY_LAYER,
            {named: {kind: 'try', control}, blockType: 'conditional', inputs: {}, fields: {}, substacks}, true);
        }
      }
      const items = controls.find((control) => control.itemLoops().has(block.opcode));
      if (items || LOOPS.has(block.opcode)) {
        const loop: Loop = {kind: 'loop', breaks: false, continues: false, ...(items ? {items} : {})};
        const node = inside(self, loop, () => original(block)) as StackNode;
        const body = node.inputs.do ?? node.inputs.substacks?.[1];
        if (body && (loop.breaks || loop.continues)) {
          body.blocks.push(forget());
          made.set(node, loop);
        }
        return node;
      }
      if (block.opcode.endsWith(SCOPE)) {
        const scope: Scope = {kind: 'scope', id: block.id, opcode: block.opcode};
        const node = inside(self, scope, () => original(block)) as StackNode;
        made.set(node, scope);
        return node;
      }
      return self.getBlockInfo(block.opcode)?.info.blockType === 'loop'
        ? inside(self, {kind: 'closed'}, () => original(block))
        : original(block);
    }
  });

  // ---- tree → JavaScript
  interface State {
    names: number;
    /** What to put around the code of a stack. */
    bodies: Map<unknown, Loop | Scope>;
    /** The variables with the errors, in the lower parts of `try` around the code. */
    errors: string[];
    /** The loops and scopes whose code is being made. */
    open: Array<Loop | Scope>;
  }
  const states = new WeakMap<JSGenerator, State>();
  const stateOf = (self: JSGenerator): State => {
    let state = states.get(self);
    if (!state) states.set(self, (state = {names: 0, bodies: new Map(), errors: [], open: []}));
    return state;
  };
  const isForget = ({inputs}: StackNode): boolean => inputs.named?.kind === 'forget';

  const attempt = (self: JSGenerator, {control}: ControlNode & {kind: 'try'}, substacks: NonNullable<StackNode['inputs']['substacks']>): void => {
    const state = stateOf(self);
    const number = state.names++;
    const [entered, error] = [`namedTry${number}`, `namedError${number}`];
    const frame = () => new (self.currentFrame!.constructor as new (isLoop: boolean) => NonNullable<JSGenerator['currentFrame']>)(false);
    self.source += `{\nconst ${entered} = ${use(self, control.enter)}(globalState.thread);\nlet ${error} = null;\ntry {\n`;
    if (substacks[1]) self.descendStack(substacks[1], frame());
    self.source += `} catch (reason) {\n${error} = ${use(self, control.caught)}(${entered}, reason);\n` +
      `} finally {\n${use(self, control.leave)}(${entered});\n}\n`;
    if (substacks[2]) {
      self.source += `if (${error}) {\n`;
      state.errors.push(error);
      self.descendStack(substacks[2], frame());
      state.errors.pop();
      self.source += '}\n';
    }
    self.source += '}\n';
  };

  override(JSGenerator, {
    descendInput(self, original, input) {
      const {named} = input.inputs;
      if (named?.kind !== 'caught') return original(input);
      const error = stateOf(self).errors.at(-1);
      return error
        ? `${use(self, named.control.partOf)}(${error}, ${JSON.stringify(named.part)})`
        : self.descendInput(input.inputs.arguments![0]!);
    },
    descendStackedBlock(self, original, block) {
      const {named} = block.inputs;
      if (named?.kind === 'forget') return;
      if (named?.kind === 'try') return attempt(self, named, block.inputs.substacks ?? {});
      if (named?.kind === 'jump') {
        const {how, loop} = named;
        if (how === 'break' && loop.items) self.source += `${use(self, loop.items.endItemLoops)}(globalState.thread, [${loop.frame}.stackFrame]);\n`;
        self.source += `break ${loop.name}_${how};\n`;
        return;
      }
      const place = made.get(block);
      if (!place) return original(block);
      const state = stateOf(self);
      const body = block.inputs.do ?? block.inputs.substacks?.[1];
      if (body) state.bodies.set(body, place);
      state.open.push(place);
      if (place.kind === 'loop') {
        place.name = `named${state.names++}`;
        // Around the loop: leaving this block leaves the loop, whatever statement the VM made of it.
        if (place.breaks) self.source += `${place.name}_break: {\n`;
      }
      original(block);
      if (place.kind === 'loop' && place.breaks) self.source += '}\n';
      state.open.pop();
    },
    generateCompatibilityLayerCall(self, original, node, setFlags, frameName) {
      const place = frameName ? stateOf(self).open.at(-1) : undefined;
      if (place && !place.frame) place.frame = frameName!;
      return original(node, setFlags, frameName);
    },
    descendStack(self, original, stack, frame) {
      const state = stateOf(self);
      const place = state.bodies.get(stack);
      // The VM treats the last block of a loop in its own way, so it has to see which one that is.
      if (stack.blocks.some(isForget)) stack.blocks = stack.blocks.filter((block) => !isForget(block));
      if (place?.kind === 'loop' && place.continues) {
        self.source += `${place.name}_continue: {\n`;
        original(stack, frame);
        self.source += '}\n';
      } else if (place?.kind === 'scope') {
        const ended = `namedEnded${state.names++}`;
        self.source += `let ${ended} = false;\ntry {\n`;
        original(stack, frame);
        self.source += `${ended} = true;\n} finally {\nif (!${ended}) {\n` +
          `globalState.blockUtility.init(globalState.thread, ${JSON.stringify(place.id)}, ${place.frame}.stackFrame);\n` +
          `runtime.getOpcodeFunction(${JSON.stringify(place.opcode)})({}, globalState.blockUtility);\n}\n}\n`;
      } else {
        original(stack, frame);
      }
    }
  });
}
