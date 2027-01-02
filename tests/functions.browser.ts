import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium, type Browser, type Locator, type Page} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

type Call = <T = unknown>(name: string, ...args: unknown[]) => Promise<T>;
let server: Awaited<ReturnType<typeof serveEditorRuntime>>;
let browser: Browser;
before(async () => {
  server = await serveEditorRuntime({script: fileURLToPath(new URL('./browser/functions.page.ts', import.meta.url))});
  browser = await chromium.launch({headless: true});
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function editor(run: (page: Page, act: Call) => Promise<void>) {
  const page = await browser.newPage({viewport: {width: 1000, height: 700}, hasTouch: true});
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(server.url);
    await page.evaluate(() => (globalThis as unknown as {setup(language: string): Promise<void>}).setup('ja'));
    await run(page, (name, ...args) => page.evaluate(
      ([key, rest]) => (globalThis as unknown as {functions: Record<string, (...values: unknown[]) => never>}).functions[key]!(...rest),
      [name, args] as const
    ));
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

const dialogOf = (page: Page) => page.locator('dialog.kubohiroya-function');
const nameOf = (dialog: Locator) => dialog.getByLabel('関数の名前');
const names = (dialog: Locator) => dialog.locator('.row input').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
async function submit(page: Page, act: Call) {
  await dialogOf(page).getByRole('button', {name: 'OK'}).click();
  await dialogOf(page).waitFor({state: 'detached'});
  await act('settle');
}
async function make(page: Page, act: Call, name: string, parameters: string[], own = false) {
  await act('open');
  const dialog = dialogOf(page);
  await nameOf(dialog).fill(name);
  for (const [index, parameter] of parameters.entries()) {
    await dialog.getByRole('button', {name: '引数を追加'}).click();
    await dialog.getByLabel(`引数${index + 1}の名前`).fill(parameter);
  }
  if (own) await dialog.getByLabel('このスプライトのみ').check();
  await submit(page, act);
}
const runs = async (act: Call, sprite: string, expected: string | RegExp) => {
  for (const compiled of [true, false]) {
    const answer = String(await act('run', sprite, compiled));
    if (typeof expected === 'string') assert.equal(answer, expected, `compiled: ${compiled}`);
    else assert.match(answer, expected, `compiled: ${compiled}`);
  }
};

test('a function is made in the dialog, and its arguments are put in order by dragging', () => editor(async (page, act) => {
  await act('open');
  const dialog = dialogOf(page);
  const problem = dialog.getByRole('alert');
  const ok = dialog.getByRole('button', {name: 'OK'});
  await ok.click();
  assert.equal(await problem.innerText(), '名前を入れてください。');
  await nameOf(dialog).fill('引く');
  for (let count = 0; count < 3; count++) await dialog.getByRole('button', {name: '引数を追加'}).click();
  assert.deepEqual(await names(dialog), ['a', 'b', 'c']);
  await dialog.getByLabel('引数2の名前').fill('a');
  await ok.click();
  assert.equal(await problem.innerText(), '引数「a」が2つあります。');
  await dialog.getByLabel('引数2の名前').fill('2');
  await ok.click();
  assert.match(await problem.innerText(), /数字だけ/);
  await dialog.getByLabel('引数2の名前').fill('b');

  const centre = async (index: number) => {
    const {x, y, width, height} = (await dialog.locator('.handle').nth(index).boundingBox())!;
    return {x: x + width / 2, y: y + height / 2};
  };
  const drag = async (from: number, to: number, past: number) => {
    const [start, end] = [await centre(from), await centre(to)];
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y + past, {steps: 6});
    await page.mouse.up();
  };
  await drag(2, 0, -4);
  assert.deepEqual(await names(dialog), ['c', 'a', 'b']);
  await drag(0, 1, 4);
  assert.deepEqual(await names(dialog), ['a', 'c', 'b']);
  // The moved one keeps the focus.
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await names(dialog), ['a', 'b', 'c']);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await names(dialog), ['a', 'b', 'c']);
  const session = await page.context().newCDPSession(page);
  const [start, end] = [await centre(1), await centre(0)];
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    session.send('Input.dispatchTouchEvent', {type, touchPoints: y === undefined ? [] : [{x: start.x, y}]});
  await touch('touchStart', start.y);
  for (let step = 1; step <= 6; step++) await touch('touchMove', start.y + (end.y - 4 - start.y) * step / 6);
  await touch('touchEnd');
  assert.deepEqual(await names(dialog), ['b', 'a', 'c']);
  await dialog.getByRole('button', {name: '引数「c」を削除する'}).click();
  await submit(page, act);
  assert.deepEqual(await act('hats'), ['引く global b a']);

  await act('body', '引く', 'operator_subtract', ['b', 'a']);
  await act('call', 'One', '引く', [10, 3]);
  assert.deepEqual(await act('calls'), ['引く 引く b=10 a=3']);
  await runs(act, 'One', '7|');
  // The name is taken in this sprite only.
  await act('open');
  await nameOf(dialog).fill('引く');
  await ok.click();
  assert.equal(await problem.innerText(), '「引く」は、ここにもう定義されています。');
  await dialog.getByRole('button', {name: 'キャンセル'}).click();
  await act('undo', false);
}));

test('an argument is copied by dragging it out of its hat', () => editor(async (page, act) => {
  await make(page, act, '足す', ['a']);
  const {x, y} = await act<{x: number; y: number}>('argument', '足す', 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 160, {steps: 6});
  await page.mouse.up();
  await act('settle');
  assert.deepEqual(await act('loose'), ['a']);
  assert.deepEqual(await act('hats'), ['足す global a']);
}));

test('calls in every sprite follow a changed function, also through undo and redo', () => editor(async (page, act) => {
  await make(page, act, '足す', ['a', 'b', 'c']);
  await act('body', '足す', 'operator_add', ['a', 'b']);
  await act('call', 'One', '足す', [3, 4, 5]);
  await act('show', 'Two');
  await act('call', 'One', '足す', [30, 40, 50]);
  assert.deepEqual(await act('calls'), ['One：足す 足す a=30 b=40 c=50']);
  await act('show', 'One');
  const blocks = await act('count', 'Two');

  assert.deepEqual(await act('edit', '足す'), ['関数を変える…']);
  const dialog = dialogOf(page);
  assert.deepEqual(await names(dialog), ['a', 'b', 'c']);
  await nameOf(dialog).fill('加算');
  await dialog.getByLabel('引数1の名前').fill('左');
  await dialog.getByLabel(/^引数「b」を並べ替える/).press('ArrowUp');
  await dialog.getByRole('button', {name: '引数「c」を削除する'}).click();
  await submit(page, act);
  const before = async () => {
    assert.deepEqual(await act('hats'), ['足す global a b c']);
    assert.deepEqual(await act('bodyArguments', '足す'), ['a/a', 'b/b']);
    assert.deepEqual(await act('calls'), ['足す 足す a=3 b=4 c=5']);
    assert.deepEqual(await act('hiddenCalls', 'Two'), ['足す a=30 b=40 c=50']);
    assert.equal(await act('count', 'Two'), blocks);
  };
  const changed = async () => {
    assert.deepEqual(await act('hats'), ['加算 global b 左']);
    assert.deepEqual(await act('bodyArguments', '加算'), ['左/左', 'b/b']);
    assert.deepEqual(await act('calls'), ['加算 加算 b=4 左=3']);
    assert.deepEqual(await act('hiddenCalls', 'Two'), ['加算 b=40 左=30']);
    await runs(act, 'One', '7|');
    await runs(act, 'Two', '70|');
  };
  await changed();
  await act('undo', false);
  await before();
  await act('undo', true);
  await changed();
  await act('undo', false);
  await before();
  await act('show', 'Two');
  assert.deepEqual(await act('calls'), ['One：足す 足す a=30 b=40 c=50']);
}));

test('a block that starts a function follows it like a call', () => editor(async (page, act) => {
  const type = 'kubohiroyanamedfunctions_startFunctionWithInputs';
  await make(page, act, '足す', ['a', 'b']);
  await act('body', '足す', 'operator_add', ['a', 'b']);
  await act('start', '足す', [3, 4]);
  await act('show', 'Two');
  await act('start', '足す', [30, 40]);
  await act('show', 'One');
  await act('edit', '足す');
  const dialog = dialogOf(page);
  await nameOf(dialog).fill('加算');
  await dialog.getByLabel('引数1の名前').fill('左');
  await submit(page, act);
  const changed = async () => {
    assert.deepEqual(await act('calls', type), ['加算 加算 左=3 b=4']);
    assert.deepEqual(await act('hiddenCalls', 'Two', type), ['加算 左=30 b=40']);
    for (const compiled of [true, false]) {
      assert.equal(String(await act('runLater', 'One', compiled)), '7');
      assert.equal(String(await act('runLater', 'Two', compiled)), '70');
    }
  };
  await changed();
  await act('undo', false);
  assert.deepEqual(await act('calls', type), ['足す 足す a=3 b=4']);
  await act('undo', true);
  await act('reload');
  await act('show', 'One');
  await changed();
  assert.match(await page.locator('.blocklyBlockCanvas').first().textContent() ?? '', /を開始する/);
}));

test('a copy is a function of its own', () => editor(async (page, act) => {
  await make(page, act, '足す', ['a', 'b']);
  await act('body', '足す', 'operator_add', ['a', 'b']);
  await act('call', 'One', '足す', [3, 4]);
  const id = await act('id', '足す');
  await act('copyHat', '足す');
  assert.deepEqual(await act('hats'), ['足す global a b', '足す2 global a b']);
  const copied = await act('id', '足す2');
  assert.notEqual(copied, id);
  for (let round = 0; round < 2; round++) {
    await act('undo', false);
    assert.deepEqual(await act('hats'), ['足す global a b']);
    await act('undo', true);
    assert.equal(await act('id', '足す'), id);
    assert.equal(await act('id', '足す2'), copied);
  }
  await act('undo', false);
  assert.deepEqual(await act('calls'), ['足す 足す a=3 b=4']);

  // In a copied sprite, calls of a function for all sprites stay, and those of its own function go to the copy.
  await act('copySprite');
  assert.deepEqual(await act('hats'), ['足す global a b']);
  assert.notEqual(await act('id', '足す'), id);
  assert.deepEqual(await act('calls'), ['One：足す 足す a=3 b=4']);
  await act('remove', '足す');
  await runs(act, 'One2', '7|');
  await make(page, act, '内緒', ['a', 'b'], true);
  await act('body', '内緒', 'operator_multiply', ['a', 'b']);
  const {x, y} = await act<{x: number; y: number}>('menu');
  await page.mouse.click(x, y);
  const [owners, items] = [page.locator('.kubohiroya-cascade ul').first(), page.locator('.kubohiroya-cascade ul').nth(1)];
  assert.deepEqual(await owners.locator('li').allInnerTexts(), ['このスプライトのみ', 'One']);
  assert.deepEqual(await items.locator('li').allInnerTexts(), ['足す']);
  await owners.getByText('このスプライトのみ').click();
  await items.getByText('内緒').click();
  await act('settle');
  assert.deepEqual(await act('calls'), ['内緒 内緒 a=3 b=4']);
  await runs(act, 'One2', '12|');
  await act('copySprite');
  assert.deepEqual(await act('calls'), ['内緒 内緒 a=3 b=4']);
  await runs(act, 'One3', '12|');

  // Without its function, a call says so, and works again when the function is back.
  await act('remove', '内緒');
  assert.deepEqual(await act('calls'), ['⚠ 内緒（定義なし） 内緒 a=3 b=4']);
  await runs(act, 'One3', /\|Unknown function: 内緒$/);
  await runs(act, 'One2', '12|');
  await act('undo', false);
  assert.deepEqual(await act('calls'), ['内緒 内緒 a=3 b=4']);
  await runs(act, 'One3', '12|');
  await act('reload');
  await runs(act, 'One', '7|');
  await runs(act, 'One2', '12|');
  await runs(act, 'One3', '12|');
}));
