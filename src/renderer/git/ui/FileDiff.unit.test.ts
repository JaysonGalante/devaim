import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVAIM_DARK } from '#shared/code-viewer-themes/devaim-themes.ts';
import type { CodeViewerTheme, DiffOfFile } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { ReadFailure } from '../domain/changes.ts';
import type { FileComment } from '../domain/commented-files.ts';
import FileDiff from './FileDiff.vue';

const HUNKS = 'diff --git a/one.ts b/one.ts\n--- a/one.ts\n+++ b/one.ts\n@@ -8,3 +8,3 @@\n kept\n-old\n+new\n';
const DIFF = generateDiffOfFile(HUNKS);
interface DiffProps {
  path: string | undefined;
  commit: string | undefined;
  diff: DiffOfFile | undefined;
  codeTheme: CodeViewerTheme;
  failure: ReadFailure;
  message: Text | null;
  comments: readonly FileComment[];
  canComment: boolean;
}

const PROPS: DiffProps = {
  path: 'src/one.ts',
  commit: undefined,
  diff: DIFF,
  codeTheme: DEVAIM_DARK,
  failure: { error: null, count: 0 },
  message: null,
  comments: [],
  canComment: true,
};
// A view of 10 whole lines. With their height rounded to 19 px, it would seem to have 11.
const LINE_HEIGHT = 19.2;
const VIEW_HEIGHT = 210;

let scrollIntoView = vi.fn();
beforeEach(() => {
  scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

function drawDiff(props: Partial<DiffProps> = {}, language: Language = 'en') {
  return renderComponent(FileDiff, { props: { ...PROPS, ...props } }, { language });
}

const findRows = () => screen.getAllByRole('row');
const buildAddedLines = (count: number) => generateDiffOfFile(`@@ -0,0 +1,${String(count)} @@\n${'+a line\n'.repeat(count)}`);

// The words in color of each line, as "kind:words".
const readColors = () =>
  findRows().map((row) =>
    [...row.querySelectorAll('[class^="code-"]')].map((word) => `${word.className.replace('code-', '')}:${word.textContent}`),
  );

async function waitForColors(): Promise<void> {
  await vi.waitFor(() => {
    expect(readColors().flat()).not.toEqual([]);
  });
}

// The line with the focus, by its place in the diff.
const findFocused = () => findRows().findIndex((row) => row === document.activeElement);

describe('FileDiff', () => {
  it('draws each line with its numbers, its sign and what the sign means, under the path of the file', () => {
    drawDiff();

    const describeRow = (row: HTMLElement) => {
      const cells = within(row).getAllByRole('gridcell');
      return `${cells.map((cell) => cell.textContent.replace(/\n$/, '')).join('|')} (${cells[2]?.getAttribute('aria-label') ?? ''})`;
    };
    expect({
      name: screen.getByRole('grid').getAttribute('aria-label'),
      path: screen.getByTitle('src/one.ts').textContent,
      rows: findRows().map(describeRow),
    }).toEqual({
      name: 'Diff of src/one.ts',
      path: 'src/one.ts',
      rows: ['|||@@ -8,3 +8,3 @@ ()', '8|8||kept ()', '9||−|old (Removed line)', '|9|+|new (Added line)'],
    });
  });

  it('says which commit it is the change of, above the lines', () => {
    const { container } = drawDiff({ commit: '3f2a1c9', path: 'LICENSE' });

    expect(container.querySelector('.diff-file')?.textContent).toBe('LICENSE · 3f2a1c9');
  });

  it.each([
    { path: 'src/one.ts', language: 'TypeScript', marks: 1 },
    { path: 'main.tf', language: 'Terraform', marks: 1 },
    { path: 'main.zig', language: undefined, marks: 0 },
    { path: 'main.lua', language: 'Lua', marks: 1 },
  ])('names the language of $path beside its path, with its dot', ({ path, language, marks }) => {
    const { container } = drawDiff({ path });

    const pill = container.querySelector('.diff-file .pill');
    expect({ language: pill?.textContent, marks: pill?.querySelectorAll('.language-dot').length ?? 0 }).toEqual({ language, marks });
  });

  it('gives the numbers no more room than they need', () => {
    const { container } = drawDiff({ diff: generateDiffOfFile('@@ -98,2 +100,3 @@\n kept\n-old\n+new\n') });

    expect(container.querySelector<HTMLElement>('.diff-lines')?.style.getPropertyValue('--diff-number-width')).toBe('5ch');
  });

  it('has no accessibility issue, with a line of each kind and an error', async () => {
    const { container } = drawDiff({
      diff: generateDiffOfFile(`${HUNKS}\\ No newline at end of file\n`),
      failure: { error: new Error('EACCES'), count: 1 },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });

  it.each([
    { language: 'en', what: 'a diff without a line', props: { diff: generateDiffOfFile('') }, expected: 'No line to show.' },
    { language: 'fr', what: 'a diff without a line', props: { diff: generateDiffOfFile('') }, expected: 'Aucune ligne à afficher.' },
    { language: 'en', what: 'a file whose diff is being read', props: { diff: undefined }, expected: '' },
    { language: 'en', what: 'no file chosen', props: { path: undefined, diff: undefined }, expected: '' },
    {
      language: 'fr',
      what: 'no file chosen, for the reason of its screen',
      props: { path: undefined, diff: undefined, message: text('projects.changes.clean') },
      expected: 'Le répertoire de travail est propre.',
    },
  ] as const)('says what it can of $what, in $language', ({ language, props, expected }) => {
    const { container } = drawDiff(props, language);

    const message = container.querySelector('.diff-message')?.textContent ?? '';
    expect({ message, hasGrid: screen.queryByRole('grid') !== null }).toEqual({ message: expected, hasGrid: false });
  });

  it('ends a long diff with the count of the lines left', () => {
    drawDiff({ diff: buildAddedLines(4500) });

    expect({ rows: findRows().length, last: findRows().at(-1)?.textContent.trim() }).toEqual({ rows: 4001, last: '… 501 more lines' });
  });

  it.each([
    { what: 'plain', path: 'notes', buildWhole: () => null },
    { what: 'in color', path: 'one.ts', buildWhole: (hunks: string) => hunks },
  ])('writes again only the lines that a new read changes, $what', async ({ path, buildWhole }) => {
    const build = (hunks: string) => generateDiffOfFile(hunks, { wholeFile: buildWhole(hunks) });
    const drawn = drawDiff({ path, diff: build('@@ -0,0 +1,3 @@\n+const one = 1;\n+const two = 2;\n+const three = 3;\n') });
    if (path === 'one.ts') await waitForColors();
    const rows = findRows();
    const targets: Node[] = [];
    const changes = new MutationObserver((records) => targets.push(...records.map(({ target }) => target)));
    changes.observe(drawn.container, { subtree: true, childList: true, characterData: true });

    await drawn.rerender({ diff: build('@@ -0,0 +1,3 @@\n+const one = 1;\n+const 2 = 2;\n+const three = 3;\n+four\n') });

    await vi.waitFor(() => {
      expect(targets).not.toEqual([]);
    });

    const changed = targets.map((target) => rows.findIndex((row) => row.contains(target)));
    expect({ rows: [...new Set(changed)].sort(), count: findRows().length }).toEqual({ rows: [-1, 2], count: 5 });
  });
});

describe('the colors of a diff', () => {
  it('come from the whole file: a hunk does not tell that a line is in a comment', async () => {
    const wholeFile = '@@ -1,7 +1,5 @@\n-/*\n a\n b\n c\n kept();\n-return 1;\n-*/\n+return 2;\n';
    const hunks = '@@ -5,3 +4,2 @@\n kept();\n-return 1;\n-*/\n+return 2;\n';
    drawDiff({ path: 'one.ts', diff: generateDiffOfFile(hunks, { wholeFile }) });

    await waitForColors();

    expect(readColors()).toEqual([
      [],
      ['function:kept', 'punctuation:();'],
      ['comment:return 1;'],
      ['comment:*/'],
      ['keyword:return', 'number:2', 'punctuation:;'],
    ]);
  });

  it('are none until the language is loaded, and for a file too long or in a language that devaim does not know', async () => {
    const wholeFile = '@@ -1,2 +1,2 @@\n kept();\n-return 1;\n+return 2;\n';
    const hunks = wholeFile;
    const drawn = drawDiff({ path: 'one.ts', diff: generateDiffOfFile(hunks, { wholeFile: null }) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const tooLong = readColors().flat();

    await drawn.rerender({ diff: generateDiffOfFile(hunks, { wholeFile }) });
    const inTypescript = readColors().flat().length;
    await drawn.rerender({ path: 'LICENSE' });

    expect({
      tooLong,
      isColored: inTypescript > 0,
      unknown: readColors().flat(),
      text: findRows()[2]?.lastElementChild?.textContent,
    }).toEqual({
      tooLong: [],
      isColored: true,
      unknown: [],
      text: 'return 1;\n',
    });
  });

  it('keep the text of each line as it is, for the copy and the screen readers', async () => {
    const code = '\tconst a = `b ${c}`; // é';
    drawDiff({
      path: 'one.ts',
      diff: generateDiffOfFile(`@@ -0,0 +1,2 @@\n+${code}\n+\n`, { wholeFile: `@@ -0,0 +1,2 @@\n+${code}\n+\n` }),
    });

    await waitForColors();

    expect(findRows().map((row) => row.lastElementChild?.textContent)).toEqual(['@@ -0,0 +1,2 @@\n', `${code}\n`, '\n']);
  });

  it('are on the diff itself, with those of its lines', () => {
    drawDiff();

    const { style } = screen.getByRole('grid');
    expect(['--code-background', '--code-added', '--code-keyword'].map((name) => style.getPropertyValue(name) !== '')).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('have no accessibility issue', async () => {
    const { container } = drawDiff({
      path: 'one.ts',
      diff: generateDiffOfFile(HUNKS, { wholeFile: '@@ -8,3 +8,3 @@\n kept\n-old\n+new\n' }),
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

describe('the keyboard in a diff', () => {
  it('is one stop of the Tab key, on the first line, then on the last one with the focus', async () => {
    drawDiff();

    await userEvent.tab();
    const first = findFocused();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await userEvent.tab();
    const isOut = findFocused() === -1;
    await userEvent.tab({ shift: true });

    expect({ first, isOut, onceBack: findFocused(), stops: findRows().filter((row) => row.tabIndex === 0).length }).toEqual({
      first: 0,
      isOut: true,
      onceBack: 2,
      stops: 1,
    });
  });

  it.each([
    { keys: '{ArrowDown}', from: 0, expected: 1 },
    { keys: '{ArrowUp}', from: 5, expected: 4 },
    { keys: '{ArrowUp}', from: 0, expected: 0 },
    { keys: '{ArrowDown}', from: 60, expected: 60 },
    { keys: '{PageDown}', from: 3, expected: 12 },
    { keys: '{PageUp}', from: 30, expected: 21 },
    { keys: '{PageUp}', from: 4, expected: 0 },
    { keys: '{End}', from: 4, expected: 60 },
    { keys: '{Home}', from: 40, expected: 0 },
    { keys: '{Shift>}{ArrowDown}{/Shift}', from: 4, expected: 4 },
    { keys: '{Control>}{End}{/Control}', from: 4, expected: 4 },
    { keys: 'a', from: 4, expected: 4 },
  ])('goes from line $from to line $expected with $keys', async ({ keys, from, expected }) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, LINE_HEIGHT));
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
    drawDiff({ diff: buildAddedLines(60) });
    findRows()[from]?.focus();

    await userEvent.keyboard(keys);

    expect(findFocused()).toBe(expected);
  });

  it('moves by a page even when the height of the lines is not known', async () => {
    drawDiff({ diff: buildAddedLines(60) });
    findRows()[0]?.focus();

    await userEvent.keyboard('{PageDown}');

    expect(findFocused()).toBe(20);
  });

  it('brings the line into view without putting it in the middle', async () => {
    drawDiff();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    findRows()[1]?.focus();

    await userEvent.keyboard('{ArrowDown}');

    expect({ focus: focus.mock.lastCall, scroll: scrollIntoView.mock.lastCall, line: scrollIntoView.mock.contexts.at(-1) }).toEqual({
      focus: [{ preventScroll: true }],
      scroll: [{ block: 'nearest', inline: 'nearest' }],
      line: findRows()[2],
    });
  });

  it('goes on from the last line when a new read takes away the one with the focus, then from the diff once it is empty', async () => {
    const drawn = drawDiff({ diff: buildAddedLines(10) });
    findRows()[8]?.focus();

    await drawn.rerender({ diff: buildAddedLines(3) });
    const onceShorter = findFocused();
    await drawn.rerender({ diff: generateDiffOfFile('') });

    expect({ onceShorter, onceEmpty: document.activeElement === drawn.container.querySelector('.file-diff') }).toEqual({
      onceShorter: 3,
      onceEmpty: true,
    });
  });

  it('is not taken from elsewhere when a new read changes the lines', async () => {
    const drawn = drawDiff({ diff: buildAddedLines(10) });

    await drawn.rerender({ diff: buildAddedLines(3) });

    expect(document.activeElement).toBe(document.body);
  });
});
