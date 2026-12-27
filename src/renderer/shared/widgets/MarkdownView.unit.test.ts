import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import MarkdownView from './MarkdownView.vue';

const REPORT = [
  '# Findings',
  '',
  'The import keeps **500** users at most, see `MAX_USERS`.',
  '',
  '## Steps',
  '',
  '1. Upload the CSV',
  '2. Read the error',
  '',
  '> Seen on staging only.',
  '',
  '| Users | Result |',
  '| --- | --- |',
  '| 500 | Imported |',
  '| 501 | Refused |',
  '',
  '### Notes',
].join('\n');

describe('MarkdownView', () => {
  it('shows GitHub-flavoured Markdown as an article, its table in a box that scrolls sideways', () => {
    renderView({ markdown: REPORT });

    const article = screen.getByRole('article');
    const table = within(article).getByRole('table');
    expect({
      headings: within(article)
        .getAllByRole('heading')
        .map((heading) => `${heading.tagName} ${heading.textContent}`),
      steps: within(article)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      code: article.querySelector('code')?.textContent,
      quote: article.querySelector('blockquote')?.textContent.trim(),
      rows: within(table)
        .getAllByRole('row')
        .map((row) => [...(row as HTMLTableRowElement).cells].map((cell) => cell.textContent)),
      tableBox: table.parentElement?.className,
    }).toEqual({
      headings: ['H1 Findings', 'H2 Steps', 'H3 Notes'],
      steps: ['Upload the CSV', 'Read the error'],
      code: 'MAX_USERS',
      quote: 'Seen on staging only.',
      rows: [
        ['Users', 'Result'],
        ['500', 'Imported'],
        ['501', 'Refused'],
      ],
      tableBox: 'markdown-table-scroll',
    });
  });

  it('moves its headings down by the offset, to sit under the heading of the screen, the deepest level staying', () => {
    renderView({ markdown: '# Findings\n\n## Steps\n\n###### Footnote', headingOffset: 1 });

    expect(screen.getAllByRole('heading').map((heading) => heading.tagName)).toEqual(['H2', 'H3', 'H6']);
  });

  // happy-dom ends the walk of DOMPurify at the first node it removes, as its NodeIterator misses a step of the DOM
  // standard: the script comes last here. markdown.e2e.test.ts checks the same in Chromium, in any order.
  it('drops scripts, event handlers and javascript: links', () => {
    renderView({
      markdown: [
        '<img src="x.png" alt="Diagram" onerror="window.hacked = true">',
        '[Run](javascript:window.hacked=true)',
        '<a href="https://example.com" onclick="window.hacked = true">Site</a>',
        '<script>window.hacked = true</script>',
      ].join('\n\n'),
    });

    const article = screen.getByRole('article');
    expect({
      scripts: article.querySelectorAll('script').length,
      handlers: [...article.querySelectorAll('*')].flatMap((element) =>
        element.getAttributeNames().filter((name) => name.startsWith('on')),
      ),
      run: within(article).getByText('Run').getAttribute('href'),
      site: within(article).getByRole('link', { name: 'Site' }).getAttribute('href'),
    }).toEqual({ scripts: 0, handlers: [], run: null, site: 'https://example.com' });
  });

  it('gives a link in place of each image when the screen asks for it, and loads nothing', () => {
    renderView({
      markdown:
        '![Diagram](https://example.com/a.png?q=1) ![](https://example.com/b.png) ![Local](images/c.png) [![Badge](https://example.com/d.svg)](https://example.com/ci)',
      areImagesLinks: true,
    });

    const article = screen.getByRole('article');
    expect({
      images: article.querySelectorAll('img').length,
      links: [...article.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]),
      text: article.textContent.trim(),
    }).toEqual({
      images: 0,
      links: [
        ['Diagram', 'https://example.com/a.png?q=1'],
        ['https://example.com/b.png', 'https://example.com/b.png'],
        ['Badge', 'https://example.com/ci'],
      ],
      text: 'Diagram https://example.com/b.png Local Badge',
    });
  });

  it('keeps the boxes of a list of tasks, which nobody can check, and the language of a block of code', () => {
    renderView({ markdown: '- [x] Read the brief\n- [ ] Fix the count\n\n```ts\nconst count = 1;\n```' });

    expect({
      boxes: screen.getAllByRole<HTMLInputElement>('checkbox').map(({ checked, disabled }) => ({ checked, disabled })),
      language: screen.getByText('const count = 1;').className,
    }).toEqual({
      boxes: [
        { checked: true, disabled: true },
        { checked: false, disabled: true },
      ],
      language: 'language-ts',
    });
  });

  it('loads each image from the address that resolveImageUrl gives, a local file included, and drops the source it refuses', () => {
    const resolveImageUrl = (source: string) => (source.startsWith('images/') ? `file:///work/.devaim/${source}` : null);

    renderView({ markdown: '![Error](images/error.png)\n\n![Elsewhere](../secret.png)', resolveImageUrl });

    expect({
      error: screen.getByRole('img', { name: 'Error' }).getAttribute('src'),
      elsewhere: screen.getByRole('img', { name: 'Elsewhere' }).getAttribute('src'),
    }).toEqual({ error: 'file:///work/.devaim/images/error.png', elsewhere: null });
  });

  it('shows the new Markdown when it changes', async () => {
    const view = renderView({ markdown: '# Draft' });

    await view.rerender({ markdown: '# Final' });

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Final']);
  });

  it('draws again for a new Markdown, not for a new image function, as an inline one is at each render of the screen', async () => {
    const view = renderView({ markdown: '# Draft\n\n![Error](images/error.png)', resolveImageUrl: (source) => `file:///a/${source}` });
    const heading = screen.getByRole('heading');

    await view.rerender({ markdown: '# Draft\n\n![Error](images/error.png)', resolveImageUrl: (source: string) => `file:///b/${source}` });
    const kept = { heading: screen.getByRole('heading') === heading, image: screen.getByRole('img').getAttribute('src') };
    await view.rerender({ markdown: '# Final\n\n![Error](images/error.png)', resolveImageUrl: (source: string) => `file:///b/${source}` });

    expect({ kept, image: screen.getByRole('img').getAttribute('src') }).toEqual({
      kept: { heading: true, image: 'file:///a/images/error.png' },
      image: 'file:///b/images/error.png',
    });
  });

  it('keeps the blocks that stay the same, with their focus, and draws the others anew', async () => {
    const [before, after] = [
      '# Notes\n\n[First](https://example.com)\n\nOld.\n\n[Last](https://example.com)',
      '# Notes\n\n[First](https://example.com)\n\nNew.\n\nMore.\n\n[Last](https://example.com)',
    ];
    const view = renderView({ markdown: before });
    const kept = [screen.getByRole('heading'), screen.getByRole('link', { name: 'First' }), screen.getByRole('link', { name: 'Last' })];
    screen.getByRole('link', { name: 'Last' }).focus();

    await view.rerender({ markdown: after });

    expect({
      isKept: kept.map((element) => element.isConnected),
      focused: document.activeElement?.textContent,
      text: screen.getByRole('article').textContent.trim().split(/\n+/),
    }).toEqual({ isKept: [true, true, true], focused: 'Last', text: ['Notes', 'First', 'New.', 'More.', 'Last'] });
  });

  it.each([
    { change: 'a block is added at the end', before: 'A\n\nB', after: 'A\n\nB\n\nC' },
    { change: 'a block is added at the start', before: 'A\n\nB', after: 'C\n\nA\n\nB' },
    { change: 'a block is said twice', before: 'A', after: 'A\n\nA' },
    { change: 'a repeated block goes', before: 'A\n\nA\n\nB', after: 'A\n\nB' },
    { change: 'every block goes', before: 'A\n\nB', after: '' },
    { change: 'every block is new', before: '', after: 'A\n\nB' },
  ])('shows the new Markdown as if drawn at once when $change', async ({ before, after }) => {
    const view = renderView({ markdown: before });

    await view.rerender({ markdown: after });

    const drawn = screen.getByRole('article').innerHTML;
    view.unmount();
    renderView({ markdown: after });
    expect(drawn).toBe(screen.getByRole('article').innerHTML);
  });

  it('loads the local images again for a new version, in place, and leaves those of the web', async () => {
    const markdown = '![Local](images/a.png)\n\n![Web](https://example.com/b.png)';
    const resolveImageUrl = (source: string) => (source.startsWith('images/') ? `file:///work/${source}` : source);
    const view = renderView({ markdown, resolveImageUrl, imageVersion: 1 });
    const images = screen.getAllByRole('img');
    const listAddresses = () => images.map((image) => image.getAttribute('src'));
    const before = listAddresses();

    await view.rerender({ markdown, resolveImageUrl, imageVersion: 2 });

    expect({
      before,
      after: listAddresses(),
      isInPlace: images.every((image) => image.isConnected),
      images: screen.getAllByRole('img').length,
    }).toEqual({
      before: ['file:///work/images/a.png?version=1', 'https://example.com/b.png'],
      after: ['file:///work/images/a.png?version=2', 'https://example.com/b.png'],
      isInPlace: true,
      images: 2,
    });
  });

  it('never follows a link: it reports a web link for the browser to open, and ignores the others', () => {
    const { onOpenLink } = renderView({ markdown: '[Issue](https://github.com/acme/app/issues/1) and [notes](notes.md)' });

    const clicks = ['Issue', 'notes'].map((name) => {
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      screen.getByRole('link', { name }).dispatchEvent(click);
      return { name, followed: !click.defaultPrevented };
    });

    expect({ clicks, opened: onOpenLink.mock.calls }).toEqual({
      clicks: [
        { name: 'Issue', followed: false },
        { name: 'notes', followed: false },
      ],
      opened: [['https://github.com/acme/app/issues/1']],
    });
  });

  it('has no accessibility violation', async () => {
    renderView({ markdown: `${REPORT}\n\n[Issue](https://github.com/acme/app/issues/1)\n\n![Error](https://example.com/error.png)` });

    expect(await listAxeViolations(document.body)).toEqual([]);
  });
});

function renderView(props: {
  markdown: string;
  headingOffset?: number;
  resolveImageUrl?: (source: string) => string | null;
  imageVersion?: number;
  areImagesLinks?: boolean;
}) {
  const onOpenLink = vi.fn();
  const Harness = defineComponent({
    props: ['markdown', 'headingOffset', 'resolveImageUrl', 'imageVersion', 'areImagesLinks'],
    setup: (harnessProps) => () =>
      h('main', [
        h(MarkdownView, {
          markdown: harnessProps.markdown as string,
          headingOffset: harnessProps.headingOffset as number | undefined,
          resolveImageUrl: harnessProps.resolveImageUrl as ((source: string) => string | null) | undefined,
          imageVersion: harnessProps.imageVersion as number | undefined,
          areImagesLinks: harnessProps.areImagesLinks as boolean | undefined,
          onOpenLink,
        }),
      ]),
  });
  return { ...renderComponent(Harness, { props }), onOpenLink };
}
