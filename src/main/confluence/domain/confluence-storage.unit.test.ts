import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildMirrorPage, convertMarkdownToStorage, parseMirrorPage } from './confluence-storage.ts';

describe('convertMarkdownToStorage', () => {
  itParam(
    'converts ${value.label}',
    [
      {
        label: 'a code block into a code macro',
        markdown: '```js\nif (a < b) run();\n```',
        expected:
          '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">js</ac:parameter><ac:plain-text-body><![CDATA[if (a < b) run();]]></ac:plain-text-body></ac:structured-macro>',
      },
      {
        label: 'line breaks and rules into closed void tags',
        markdown: 'line  \nbreak\n\n---',
        expected: '<p>line<br />break</p>\n<hr />',
      },
      {
        label: 'an image into a Confluence image',
        markdown: '![chart](https://x.test/a.png)',
        expected: '<p><ac:image><ri:url ri:value="https://x.test/a.png" /></ac:image></p>',
      },
      {
        label: 'a local mirrored Confluence attachment back into an attachment image',
        markdown: '![Flow](../media/100/flow%20diagram.png)',
        expected: '<p><ac:image><ri:attachment ri:filename="flow diagram.png" /></ac:image></p>',
      },
    ],
    ({ markdown, expected }) => {
      const storage = convertMarkdownToStorage(markdown);

      assert.equal(storage, expected);
    },
  );

  it('turns task lists into check marks', () => {
    const storage = convertMarkdownToStorage('- [x] done\n- [ ] todo');

    assert.match(storage, /☑ done[\s\S]*☐ todo/);
  });
});

describe('parseMirrorPage', () => {
  it('reads back the header written by buildMirrorPage', () => {
    const page = buildMirrorPage({ title: 'Rights', url: 'https://acme/wiki/x', markdown: 'Team leads only.' });

    const parsedPage = parseMirrorPage(page);

    assert.deepEqual(parsedPage, { title: 'Rights', markdown: 'Team leads only.\n' });
  });

  it('reads a page without header as a body', () => {
    const parsedPage = parseMirrorPage('Just a body.');

    assert.deepEqual(parsedPage, { title: null, markdown: 'Just a body.' });
  });
});
