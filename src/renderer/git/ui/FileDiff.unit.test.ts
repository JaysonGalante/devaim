import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiffOfFile } from '#shared/contract';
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
  failure: ReadFailure;
  message: Text | null;
  comments: readonly FileComment[];
  canComment: boolean;
}

const PROPS: DiffProps = {
  path: 'src/one.ts',
  commit: undefined,
  diff: DIFF,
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
    const { container } = drawDiff({ commit: '3f2a1c9' });

    expect(container.querySelector('.diff-file')?.textContent).toBe('src/one.ts · 3f2a1c9');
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

  it('draws again only the lines that a new read changes', async () => {
    const drawn = drawDiff({ diff: generateDiffOfFile('@@ -0,0 +1,3 @@\n+one\n+two\n+three\n') });
    const texts = findRows().map((row) => row.lastElementChild?.firstChild);

    await drawn.rerender({ diff: generateDiffOfFile('@@ -0,0 +1,3 @@\n+one\n+2\n+three\n+four\n') });

    expect({ kept: texts.map((node) => node?.isConnected), rows: findRows().length }).toEqual({
      kept: [true, true, false, true],
      rows: 5,
    });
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
