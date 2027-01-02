import {readFile, writeFile} from 'node:fs/promises';
import process from 'node:process';

interface BlockArgument {
  type: string;
  defaultValue?: boolean | number | string;
  menu?: string;
}

interface BlockDefinition {
  opcode: string;
  blockType: string;
  /** A line above each script, for a block that holds several. */
  text: string | string[];
  description: string;
  descriptionJa: string;
  arguments: Record<string, BlockArgument>;
}

interface MenuDefinition {
  acceptReporters: boolean;
  /** Fixed choices, or the name of the extension method that lists them when the menu opens. */
  items: Array<string | {text: string; value: string}> | string;
}

interface BlockDefinitions {
  extensionName: string;
  blocks: BlockDefinition[];
  menus?: Record<string, MenuDefinition>;
}

interface Locale {
  file: string;
  description: (block: BlockDefinition) => string;
  property: string;
  value: string;
  type: string;
  opcode: string;
  blockTypes: Record<string, string>;
  argumentTypes: Record<string, string>;
  defaultLabel: string;
  firstChoice: string;
  choicesLabel: string;
  /** What a menu lists, by the method that fills it. */
  dynamicChoices: Record<string, string>;
}

const START = '<!-- BEGIN GENERATED BLOCKS -->';
const END = '<!-- END GENERATED BLOCKS -->';
const checkOnly = process.argv.includes('--check');

const LOCALES: Locale[] = [
  {
    file: 'README.md',
    description: (block) => block.description,
    property: 'Property',
    value: 'Value',
    type: 'Type',
    opcode: 'Opcode',
    blockTypes: {COMMAND: 'Command', REPORTER: 'Reporter', BOOLEAN: 'Boolean', HAT: 'Hat', LOOP: 'Loop', CONDITIONAL: 'Conditional'},
    argumentTypes: {STRING: 'String', NUMBER: 'Number', BOOLEAN: 'Boolean'},
    defaultLabel: 'default',
    firstChoice: 'the first choice',
    choicesLabel: 'choices',
    dynamicChoices: {functionMenu: 'the functions this sprite can call', listMenu: 'the lists this sprite can use'}
  },
  {
    file: 'README.ja.md',
    description: (block) => block.descriptionJa,
    property: '項目',
    value: '値',
    type: '種類',
    opcode: 'Opcode',
    blockTypes: {COMMAND: 'コマンド', REPORTER: '値ブロック', BOOLEAN: '真偽値ブロック', HAT: 'ハット', LOOP: '繰り返しブロック', CONDITIONAL: '条件ブロック'},
    argumentTypes: {STRING: '文字列', NUMBER: '数値', BOOLEAN: '真偽値'},
    defaultLabel: '既定値',
    firstChoice: '最初の選択肢',
    choicesLabel: '選択肢',
    dynamicChoices: {functionMenu: 'このスプライトが呼べる関数', listMenu: 'このスプライトが使えるリスト'}
  }
];

const definitions = JSON.parse(
  await readFile(new URL('../src/block-definitions.json', import.meta.url), 'utf8')
) as BlockDefinitions;

const errors: string[] = [];
for (const block of definitions.blocks) {
  if (typeof block.descriptionJa !== 'string' || block.descriptionJa.trim().length === 0) {
    errors.push(`Block ${block.opcode} must have descriptionJa.`);
  }
}

for (const locale of LOCALES) {
  const readmeUrl = new URL(`../${locale.file}`, import.meta.url);
  const readme = await readFile(readmeUrl, 'utf8');
  if (!readme.includes(START) || !readme.includes(END)) {
    throw new Error(`${locale.file} does not contain the generated block markers.`);
  }
  const generated = definitions.blocks.map((block) => renderBlock(block, locale)).join('\n\n');
  const next = readme.replace(
    new RegExp(`${escapeRegExp(START)}[\\s\\S]*?${escapeRegExp(END)}`),
    `${START}\n\n${generated}\n\n${END}`
  );
  if (checkOnly) {
    if (next !== readme) errors.push(`${locale.file} generated block reference is not up to date.`);
  } else {
    await writeFile(readmeUrl, next);
  }
}

await updateSiteReference();

if (errors.length > 0) {
  throw new Error(errors.join('\n'));
}

function formatChoices(menu: MenuDefinition, locale: Locale): string {
  if (typeof menu.items === 'string') return locale.dynamicChoices[menu.items]!;
  return menu.items
    .map((item) => (typeof item === 'string' ? `\`${item}\`` : `\`${item.value}\` (${item.text})`))
    .join(', ');
}

function labelOf({text}: BlockDefinition): string {
  return [text].flat().join(' / ');
}

function renderBlock(block: BlockDefinition, locale: Locale): string {
  const rows = [
    [locale.type, locale.blockTypes[block.blockType] ?? block.blockType],
    [locale.opcode, `\`${block.opcode}\``]
  ];
  for (const [name, argument] of Object.entries(block.arguments ?? {})) {
    const parts = [
      locale.argumentTypes[argument.type] ?? argument.type,
      `${locale.defaultLabel}: ${argument.defaultValue === undefined ? locale.firstChoice : `\`${formatDefault(argument.defaultValue)}\``}`
    ];
    const menu = argument.menu ? definitions.menus?.[argument.menu] : undefined;
    if (menu) parts.push(`${locale.choicesLabel}: ${formatChoices(menu, locale)}`);
    rows.push([`\`${name}\``, parts.join(', ')]);
  }
  return [
    `### \`${labelOf(block)}\``,
    '',
    locale.description(block),
    '',
    `| ${locale.property} | ${locale.value} |`,
    '|---|---|',
    ...rows.map(([name, value]) => `| ${name} | ${value} |`)
  ].join('\n');
}

function formatDefault(value: BlockArgument['defaultValue']): string {
  return String(value).replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('`', '\\`');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The complete block reference of the English guide. `generate-fixed-input-docs.mjs` adds its help to it. */
async function updateSiteReference(): Promise<void> {
  const url = new URL('../site/index.html', import.meta.url);
  const page = await readFile(url, 'utf8');
  const count = `${definitions.blocks.length} blocks`;
  const list = definitions.blocks
    .map((block) => `<li><a href="#block-${block.opcode}"><code>${escapeHtml(labelOf(block))}</code></a></li>`)
    .join('\n');
  const entries = definitions.blocks.map((block) => renderSiteBlock(block, fixedInputHelp(page, block.opcode))).join('\n');
  const next = page
    .replace(/(>Complete block reference \()\d+ blocks(?=\)<)/, (_all, before: string) => before + count)
    .replace(/(<p>All )\d+ blocks(?= are documented below)/, (_all, before: string) => before + count)
    .replace(
      /(<nav aria-label="Block reference"><ul>)[\s\S]*?(<\/ul><\/nav>\n)[\s\S]*<\/article>(?=\n<p><a href="[^"]*">Repository guide and examples)/,
      (_all, start: string, end: string) => `${start}${list}\n${end}${entries}`
    );
  if (!next.includes(`${list}\n</ul></nav>\n${entries}`)) throw new Error('site/index.html has no complete block reference to update.');
  if (checkOnly) {
    if (next !== page) errors.push('site/index.html complete block reference is not up to date.');
  } else {
    await writeFile(url, next);
  }
}

function fixedInputHelp(page: string, opcode: string): string {
  const article = page.match(new RegExp(`<article id="block-${opcode}"[^>]*>[\\s\\S]*?</article>`))?.[0] ?? '';
  return article.match(/<!-- BEGIN FIXED INPUT HELP -->[\s\S]*?<!-- END FIXED INPUT HELP -->/)?.[0] ?? '';
}

function renderSiteBlock(block: BlockDefinition, help: string): string {
  const rows = Object.entries(block.arguments ?? {}).map(([name, argument]) => {
    const items = argument.menu ? definitions.menus?.[argument.menu]?.items : undefined;
    const choices = items === undefined
      ? ''
      : typeof items === 'string'
        ? LOCALES[0]!.dynamicChoices[items]!
        : `<ul>${items.map((item) => `<li><code>${escapeHtml(typeof item === 'string' ? item : item.value)}</code></li>`).join('')}</ul>`;
    return `<tr><th scope="row"><code>${escapeHtml(name)}</code></th><td>${argument.type}</td>` +
      `<td>${argument.defaultValue === undefined ? LOCALES[0]!.firstChoice : `<code>${escapeHtml(String(argument.defaultValue))}</code>`}</td><td>${choices}</td></tr>`;
  });
  const table = rows.length === 0
    ? '<p>This block has no arguments.</p>'
    : '<div class="block-reference-table"><table><thead><tr><th>Argument</th><th>Type</th><th>Default value</th>' +
      `<th>Menu choices</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const description = escapeHtml(block.description).replace(/`([^`]+)`/g, '<code>$1</code>');
  return `<article id="block-${block.opcode}" class="block-reference-entry"><h3><code>${escapeHtml(labelOf(block))}</code></h3>` +
    `<p>${description}</p><p>Block type: ${block.blockType}. Opcode: <code>${block.opcode}</code>. ` +
    `<a href="#block-${block.opcode}">Permanent link</a></p>${table}${help}</article>`;
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
