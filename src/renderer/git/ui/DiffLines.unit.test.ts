import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { DEVAIM_DARK } from '#shared/code-viewer-themes/devaim-themes.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import DiffLines from './DiffLines.vue';

const DIFF = '@@ -8,3 +8,3 @@\n kept();\n-old();\n+new();\n@@ -40,1 +40,1 @@\n end();\n';

const buildLongDiff = (count: number) =>
  ['@@ -0,0 +1 @@', ...Array.from({ length: count }, (_, index) => `+line ${String(index + 1)}`)].join('\n');

function drawDiff(diff: string) {
  return renderComponent(DiffLines, { props: { path: 'src/one.ts', diff, codeTheme: DEVAIM_DARK } });
}

// Each line as what its cells hold.
const readRows = () =>
  screen.getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => textContent.replace('\n', '')).join('|'));

describe('DiffLines', () => {
  it('shows each line with its number and its sign, and where another part of the file starts', () => {
    drawDiff(DIFF);

    expect({
      rows: readRows(),
      name: screen.getByRole('table').getAttribute('aria-label'),
      signs: ['Added line', 'Removed line'].map((label) => screen.getAllByRole('cell', { name: label }).length),
      button: screen.queryByRole('button'),
    }).toEqual({
      rows: ['8||kept();', '9|−|old();', '9|+|new();', '||@@ -40,1 +40,1 @@', '40||end();'],
      name: 'Diff of src/one.ts',
      signs: [1, 1],
      button: null,
    });
  });

  it('shows the first lines of a long one, then all of them, then the first ones again', async () => {
    drawDiff(buildLongDiff(19));
    const button = screen.getByRole('button', { name: 'Show 3 more lines' });
    const counts = [readRows().length];

    await userEvent.click(button);
    counts.push(readRows().length);
    const whenOpen = { label: button.textContent, isExpanded: button.getAttribute('aria-expanded') };
    await userEvent.click(button);
    counts.push(readRows().length);

    expect({ counts, whenOpen, isExpanded: button.getAttribute('aria-expanded') }).toEqual({
      counts: [16, 19, 16],
      whenOpen: { label: 'Show fewer lines', isExpanded: 'true' },
      isExpanded: 'false',
    });
  });

  it('keeps its button in view once the lines above it go', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
    drawDiff(buildLongDiff(40));
    const button = screen.getByRole('button');

    await userEvent.click(button);
    const onOpen = scrollIntoView.mock.contexts.length;
    await userEvent.click(button);

    expect({ onOpen, onFold: scrollIntoView.mock.contexts }).toEqual({ onOpen: 0, onFold: [button] });
  });

  it('says how many lines it never draws, once the user asks for all of them', async () => {
    drawDiff(buildLongDiff(4001));
    const isSaidAtFirst = screen.queryByText('… 2 more lines') !== null;

    await userEvent.click(screen.getByRole('button'));

    expect({ isSaidAtFirst, isSaid: screen.queryByText('… 2 more lines') !== null }).toEqual({ isSaidAtFirst: false, isSaid: true });
  });

  it('has no accessibility violations', async () => {
    const { container } = drawDiff(buildLongDiff(20));

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
