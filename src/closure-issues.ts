/**
 * Two things that look as if an anonymous function could do them, found by reading its blocks.
 *
 * - It cannot read the arguments of a custom block around it: it runs as a script of its own, where Scratch
 *   reports 0 for them. This is always a mistake.
 * - It cannot keep a value of its own that it changes, such as a counter. No block changes an argument, so
 *   what is written instead is a variable named like one. That changes the variable, which every call
 *   shares, and may be meant. A variable with any other name cannot be told from ordinary use.
 */
import {ANONYMOUS_BODY} from './anonymous-functions.js';
import {parametersOf} from './closures.js';
import type {SerializedBlock} from './runtime-types.js';

export interface ClosureIssue {
  kind: 'custom-block-argument' | 'assigned-argument';
  blockId: string;
  /** Of the argument. */
  name: string;
}

/** Names that report something else outside a custom block, by the VM, in lower case. */
const OTHER_REPORTS = new Set(['last key pressed', 'is compiled?', 'is turbowarp?']);

/** `argumentsOf` gives the arguments that a hat defines. */
export function closureIssues(
  blocks: Record<string, SerializedBlock>,
  anonymousFunctionOpcode: string,
  argumentsOf: (hat: SerializedBlock) => readonly string[]
): ClosureIssue[] {
  const issues: ClosureIssue[] = [];
  /** `names` are the arguments of the functions around these blocks; `inside` is whether one has no name. */
  const visit = (id: string | null | undefined, names: ReadonlySet<string>, inside: boolean): void => {
    for (let block = id ? blocks[id] : undefined; block; block = block.next ? blocks[block.next] : undefined) {
      const {opcode} = block;
      if (inside && (opcode === 'argument_reporter_string_number' || opcode === 'argument_reporter_boolean')) {
        const name = fieldOf(block, 'VALUE');
        if (!OTHER_REPORTS.has(name.toLowerCase())) issues.push({kind: 'custom-block-argument', blockId: block.id, name});
      } else if (inside && (opcode === 'data_setvariableto' || opcode === 'data_changevariableby')) {
        const name = fieldOf(block, 'VARIABLE');
        if (names.has(name)) issues.push({kind: 'assigned-argument', blockId: block.id, name});
      }
      const anonymous = opcode === anonymousFunctionOpcode;
      const inner = anonymous ? new Set([...names, ...parametersOf(block, blocks)]) : names;
      for (const [name, input] of Object.entries(block.inputs ?? {})) {
        const body = anonymous && name === ANONYMOUS_BODY;
        visit(input.block, body ? inner : names, inside || body);
      }
    }
  };
  for (const block of Object.values(blocks)) {
    if (block.topLevel) visit(block.id, new Set(argumentsOf(block)), false);
  }
  return issues;
}

const fieldOf = (block: SerializedBlock, name: string): string => String(block.fields?.[name]?.value ?? '');

/** Only one of the two is always a mistake. */
export const isClosureError = ({kind}: ClosureIssue): boolean => kind === 'custom-block-argument';

/** Lines, as the bubble of a block does not wrap its text. */
export function closureIssueMessage({kind, name}: ClosureIssue, japanese: boolean): string {
  if (kind === 'custom-block-argument') {
    return japanese
      ? `無名関数の中では、ブロック定義の引数「${name}」を読めません。\n値は0になります。先に変数へ入れるか、「関数を定義する」の引数を使ってください。`
      : `An anonymous function cannot read "${name}", an argument of a custom block.\nIt is 0 here. Keep it in a variable first, or use an argument of "define function".`;
  }
  return japanese
    ? `変数「${name}」を変えても、引数「${name}」は変わりません。\n変数はすべての呼び出しで共有され、関数ごとの状態にはなりません。`
    : `This changes the variable "${name}", not the argument "${name}".\nEvery call shares the variable; a function has no state of its own.`;
}

/** The message for the bubble, whose icon looks the same for both. */
export function closureIssueText(issue: ClosureIssue, japanese: boolean): string {
  const level = isClosureError(issue) ? (japanese ? 'エラー' : 'Error') : (japanese ? '警告' : 'Warning');
  const message = closureIssueMessage(issue, japanese);
  return `${level}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`;
}
