import { describe, expect, it } from 'vitest';
import { listNamedMedia } from './markdown-media.ts';

describe('listNamedMedia', () => {
  it.each([
    { title: 'an image', markdown: 'See ![the page](shots/home.png).', files: ['shots/home.png'] },
    { title: 'a link', markdown: 'See [the video](demo.mp4).', files: ['demo.mp4'] },
    { title: 'a word in the font of code', markdown: 'I made `shots/home.png` and `beep.wav`.', files: ['shots/home.png', 'beep.wav'] },
    { title: 'a name with a space or a sign', markdown: '![a](my%20page.png) ![b](a%23b.png)', files: ['my page.png', 'a#b.png'] },
    {
      title: 'a whole path and an address of a file',
      markdown: '`/worktree/a.png` ![b](file:///worktree/b.png)',
      files: ['/worktree/a.png', 'file:///worktree/b.png'],
    },
    { title: 'a table and a list', markdown: '| a |\n| - |\n| `a.png` |\n\n- ![b](b.png)', files: ['a.png', 'b.png'] },
    { title: 'the same file twice', markdown: '![a](a.png) then `a.png`', files: ['a.png'] },
  ])('finds the files of $title', ({ markdown, files }) => {
    expect(listNamedMedia(markdown)).toEqual({ files, webAddresses: [] });
  });

  it.each([
    'See shots/home.png.',
    '```\nshots/home.png\n```',
    '`count.ts` [the code](src/count.ts)',
    '![a](data:image/png;base64,AAAA) ![b](javascript:a.png) `mailto:a.png`',
    '![a](http://example.com/a.png)',
  ])('finds nothing in %s', (markdown) => {
    expect(listNamedMedia(markdown)).toEqual({ files: [], webAddresses: [] });
  });

  it('gives an address once, as the browser writes it, and none that the browser cannot read', () => {
    const markdown = '![a](https://Example.com/café.png) ![b](https://example.com/caf%C3%A9.png) ![c](https://[bad/a.png)';

    expect(listNamedMedia(markdown).webAddresses).toEqual(['https://example.com/caf%C3%A9.png']);
  });

  it('finds the addresses of the web: each image, and the links to a video or a sound', () => {
    const markdown =
      '![badge](https://ci.example.com/badge?branch=main) [demo](https://example.com/demo.mp4?t=3) [docs](https://example.com/docs)';

    expect(listNamedMedia(markdown).webAddresses).toEqual(['https://ci.example.com/badge?branch=main', 'https://example.com/demo.mp4?t=3']);
  });
});
