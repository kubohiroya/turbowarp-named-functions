/** The dialog that makes or changes a function: its name, its arguments, and who can call it. */
import type {FunctionScope} from './function-registry.js';
import type {CallParameterType} from './call-inputs.js';
import {drawIcon, type IconName} from '@kubohiroya/turbowarp-runtime-adapter/block-editor';

export interface EnteredArgument {
  /** The name before this dialog; undefined for a new argument. */
  was?: string;
  name: string;
  type: CallParameterType;
}
export interface EnteredFunction {
  name: string;
  scope: FunctionScope;
  parameters: EnteredArgument[];
}

export const functionTexts = (japanese: boolean) => japanese ? {
  make: '関数を作る', makeTitle: (where: string) => `新しい関数（${where}）`, change: '関数を変える…', changeTitle: (name: string) => `関数「${name}」を変える`,
  name: '関数の名前', parameters: '引数', parameter: (at: number) => `引数${at}の名前`, type: (at: number) => `引数${at}の種類`, noParameters: '引数はありません。',
  add: '引数を追加', remove: (name: string) => `引数「${name}」を削除する`, removeShort: '削除', move: (name: string) => `引数「${name}」を並べ替える（ドラッグ、または上下の矢印キー）`,
  onlyDigits: '数字だけの引数の名前は使えません。並び順を保てないためです。',
  types: {number: '数値', integer: '整数', string: 'テキスト', boolean: '真偽', function: '関数'} as Record<CallParameterType, string>,
  scope: '範囲', global: 'すべて', sprite: 'このスプライトのみ', stageScope: 'ステージの関数の範囲は、いつも「すべて」です。',
  ok: 'OK', cancel: 'キャンセル', empty: '名前を入れてください。', taken: (name: string) => `「${name}」は、ここにもう定義されています。`,
  emptyParameter: '引数の名前を入れてください。', takenParameter: (name: string) => `引数「${name}」が2つあります。`,
  call: ['関数', 'を呼び出す'] as const, define: ['関数', '引数'] as const, stage: 'ステージ',
  within: (owner: string, name: string) => `${owner}：${name}`, missing: (name: string) => `⚠ ${name}（定義なし）`, missingGroup: '定義なし', argument: '引数'
} : {
  make: 'Make a function', makeTitle: (where: string) => `New function in ${where}`, change: 'Change function…', changeTitle: (name: string) => `Change function "${name}"`,
  name: 'Name of the function', parameters: 'Arguments', parameter: (at: number) => `Name of argument ${at}`, type: (at: number) => `Type of argument ${at}`, noParameters: 'No arguments.',
  add: 'Add an argument', remove: (name: string) => `Delete the argument "${name}"`, removeShort: 'Delete', move: (name: string) => `Move the argument "${name}" (drag, or the up and down keys)`,
  onlyDigits: 'The name of an argument cannot be only digits, as its place would not be kept.',
  types: {number: 'number', integer: 'integer', string: 'text', boolean: 'true or false', function: 'function'} as Record<CallParameterType, string>,
  scope: 'Scope', global: 'For all sprites', sprite: 'For this sprite only', stageScope: 'A function of the stage is for all sprites.',
  ok: 'OK', cancel: 'Cancel', empty: 'Enter a name.', taken: (name: string) => `"${name}" is already defined here.`,
  emptyParameter: 'Enter a name for the argument.', takenParameter: (name: string) => `There are two arguments "${name}".`,
  call: ['call', ''] as const, define: ['function', 'arguments'] as const, stage: 'Stage',
  within: (owner: string, name: string) => `${owner}: ${name}`, missing: (name: string) => `⚠ ${name} (not defined)`, missingGroup: 'Not defined', argument: 'argument '
};
export type FunctionTexts = ReturnType<typeof functionTexts>;

const STYLE = `
.kubohiroya-function{box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:20px;border:0;border-radius:8px;background:#fff;color:#2e3440;color-scheme:light;font:14px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;box-shadow:0 8px 32px rgba(0,0,0,.35)}
.kubohiroya-function::backdrop{background:rgba(0,0,0,.45)}
.kubohiroya-function h2{margin:0 0 12px;font-size:18px}
.kubohiroya-function .note{margin:4px 0;color:#5b6472;font-size:12px}
.kubohiroya-function .problem{min-height:1.5em;margin:4px 0;color:#b3261e}
.kubohiroya-function input[type=text],.kubohiroya-function select{box-sizing:border-box;padding:8px;border:1px solid #8a93a3;border-radius:4px;background:#fff;color:inherit;font:inherit}
.kubohiroya-function label>input[type=text]{display:block;width:100%;margin-top:4px}
.kubohiroya-function fieldset{margin:12px 0;padding:0;border:0}
.kubohiroya-function legend{padding:0;font-weight:bold}
.kubohiroya-function fieldset label{display:inline-flex;align-items:center;gap:6px;margin-inline-end:18px;padding:4px 0}
.kubohiroya-function svg{flex:none}
.kubohiroya-function .row{display:flex;gap:8px;margin:6px 0}
.kubohiroya-function .row input{flex:1;min-width:0}
.kubohiroya-function .row{position:relative;background:#fff}
.kubohiroya-function .row.dragged{z-index:1;border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,.35)}
.kubohiroya-function button.handle{flex:none;padding:0 6px;border-color:transparent;color:#5b6472;cursor:grab;touch-action:none}
.kubohiroya-function .dragged button.handle{cursor:grabbing}
.kubohiroya-function menu{display:flex;justify-content:flex-end;gap:8px;margin:16px 0 0;padding:0}
.kubohiroya-function button{padding:7px 14px;border:1px solid #8a93a3;border-radius:4px;background:#fff;color:inherit;font:inherit;cursor:pointer}
.kubohiroya-function button.main{border-color:#0b7a5a;background:#0b7a5a;color:#fff}`;

export interface FunctionDialogOptions {
  document: Document;
  texts: FunctionTexts;
  title: string;
  initial: EnteredFunction;
  isStage: boolean;
  isTaken(name: string): boolean;
}

export function openFunctionDialog(
  {document, texts, title, initial, isStage, isTaken}: FunctionDialogOptions, onEntered: (entered: EnteredFunction) => void
): void {
  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K, set: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    Object.assign(element, set);
    element.append(...children);
    return element;
  };
  const dialog = make('dialog', {className: 'kubohiroya-function'});
  // The keys are for the dialog, not for the project or the block editor.
  for (const event of ['keydown', 'keyup', 'keypress'] as const) dialog.addEventListener(event, (given) => given.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove());

  const name = make('input', {type: 'text', value: initial.name, autocomplete: 'off'});
  const problem = make('p', {className: 'problem'});
  problem.setAttribute('role', 'alert');
  const rows = make('div');
  let parameters = initial.parameters.map((parameter) => ({...parameter}));
  /** The row stays where it is in the page, and the others move around it: a touch ends when its element is moved. */
  const drag = (row: HTMLElement, parameter: EnteredArgument, start: PointerEvent) => {
    const {pointerId} = start;
    const handle = start.currentTarget as HTMLElement;
    const from = row.offsetTop - dialog.scrollTop - start.clientY;
    const middle = (element: HTMLElement) => element.offsetTop + element.offsetHeight / 2;
    row.classList.add('dragged');
    handle.setPointerCapture(pointerId);
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const top = from + event.clientY + dialog.scrollTop;
      const centre = top + row.offsetHeight / 2;
      for (let other = row.previousElementSibling as HTMLElement | null; other && centre < middle(other); other = row.previousElementSibling as HTMLElement | null) row.after(other);
      for (let other = row.nextElementSibling as HTMLElement | null; other && centre > middle(other); other = row.nextElementSibling as HTMLElement | null) row.before(other);
      row.style.top = `0`;
      row.style.top = `${top - row.offsetTop}px`;
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (event.type === 'pointerup') place(parameter, [...rows.children].indexOf(row));
      else showRows();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const place = (parameter: EnteredArgument, index: number) => {
    const others = parameters.filter((other) => other !== parameter);
    others.splice(Math.max(0, Math.min(index, others.length)), 0, parameter);
    parameters = others;
    showRows();
    rows.querySelectorAll<HTMLElement>('.handle')[parameters.indexOf(parameter)]?.focus();
  };
  const showRows = (focus?: number) => {
    const inputs: HTMLInputElement[] = [];
    rows.replaceChildren(...parameters.map((parameter, index) => {
      const input = make('input', {type: 'text', value: parameter.name, autocomplete: 'off', oninput: () => {
        parameter.name = input.value;
        problem.textContent = '';
      }});
      input.setAttribute('aria-label', texts.parameter(index + 1));
      inputs.push(input);
      const type = make('select', {onchange: () => {
        parameter.type = type.value as CallParameterType;
      }}, ...(['number', 'string', 'boolean', 'function', ...(parameter.type === 'integer' ? ['integer'] as const : [])] as const)
        .map((value) => make('option', {value, selected: value === parameter.type}, texts.types[value])));
      type.setAttribute('aria-label', texts.type(index + 1));
      const remove = make('button', {type: 'button', onclick: () => {
        parameters = parameters.filter((other) => other !== parameter);
        showRows();
      }}, texts.removeShort);
      remove.setAttribute('aria-label', texts.remove(parameter.name));
      const handle = make('button', {type: 'button', className: 'handle'}, '⠿');
      handle.setAttribute('aria-label', texts.move(parameter.name));
      const row = make('div', {className: 'row'}, handle, input, type, remove);
      handle.addEventListener('pointerdown', (event) => {
        if (event.button === 0) drag(row, parameter, event);
      });
      handle.addEventListener('keydown', ({key}) => {
        const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
        if (step) place(parameter, parameters.indexOf(parameter) + step);
      });
      return row;
    }), ...(parameters.length ? [] : [make('p', {className: 'note'}, texts.noParameters)]));
    if (focus !== undefined) inputs[focus]?.select();
  };
  showRows();
  const add = make('button', {type: 'button', onclick: () => {
    const taken = new Set(parameters.map((parameter) => parameter.name));
    let free = [...'abcdefgh'].find((letter) => !taken.has(letter));
    for (let at = parameters.length + 1; !free; at += 1) if (!taken.has(`${texts.argument}${at}`)) free = `${texts.argument}${at}`;
    parameters.push({name: free, type: 'number'});
    showRows(parameters.length - 1);
  }}, texts.add);

  const scopes = ([['global', 'all'], ['sprite', 'sprite']] as const).map(([scope, icon]: readonly [FunctionScope, IconName]) => {
    const input = make('input', {type: 'radio', name: 'scope', value: scope, checked: scope === initial.scope});
    return {scope, input, label: make('label', {}, input, drawIcon(document, icon), texts[scope])};
  });
  const form = make('form', {noValidate: true},
    make('h2', {}, title), make('label', {}, texts.name, name), problem,
    make('fieldset', {}, make('legend', {}, texts.parameters), rows, add),
    isStage ? make('p', {className: 'note'}, texts.stageScope) :
      make('fieldset', {}, make('legend', {}, texts.scope), ...scopes.map(({label}) => label)),
    make('menu', {}, make('button', {type: 'button', onclick: () => dialog.close()}, texts.cancel),
      make('button', {type: 'submit', className: 'main'}, texts.ok)));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const entered = parameters.map((parameter) => ({...parameter, name: parameter.name.trim()}));
    const twice = entered.find((parameter, index) => entered.findIndex((other) => other.name === parameter.name) !== index);
    const own = name.value.trim();
    const found = !own ? texts.empty : isTaken(own) ? texts.taken(own) :
      entered.some((parameter) => !parameter.name) ? texts.emptyParameter : entered.some((parameter) => /^\d+$/u.test(parameter.name)) ? texts.onlyDigits : twice ? texts.takenParameter(twice.name) : undefined;
    if (found) {
      problem.textContent = found;
      return;
    }
    dialog.close();
    onEntered({name: own, parameters: entered, scope: isStage ? 'global' : scopes.find(({input}) => input.checked)?.scope ?? 'global'});
  });
  dialog.append(make('style', {textContent: STYLE}), form);
  dialog.setAttribute('aria-label', title);
  document.body.append(dialog);
  dialog.showModal();
  name.select();
}
