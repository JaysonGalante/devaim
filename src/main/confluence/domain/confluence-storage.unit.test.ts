import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildConfluenceMarkdownConverter } from './confluence-markdown.ts';
import { buildMirrorPage, convertMarkdownToStorage, countLostElements, listImageSources, parseMirrorPage } from './confluence-storage.ts';
import { buildPageImageLink } from './page-image.ts';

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
        expected: '<ac:image ac:alt="chart"><ri:url ri:value="https://x.test/a.png" /></ac:image>',
      },
      {
        label: 'a local mirrored Confluence attachment back into an attachment image',
        markdown: '![Flow](../media/100/flow%20diagram.png)',
        expected: '<ac:image ac:alt="Flow"><ri:attachment ri:filename="flow diagram.png" /></ac:image>',
      },
      {
        label: 'an image written in HTML, in any way',
        markdown: `<img alt="2 > 1" src="../media/100/a.png">\n\n<img src='../media/100/b.png'>\n\n<IMG SRC=../media/100/c.png>`,
        expected: [
          '<ac:image ac:alt="2 &gt; 1"><ri:attachment ri:filename="a.png" /></ac:image>',
          '<ac:image><ri:attachment ri:filename="b.png" /></ac:image>',
          '<ac:image><ri:attachment ri:filename="c.png" /></ac:image>',
        ].join(''),
      },
      {
        label: 'an image whose text holds the names of attributes',
        markdown: `![Set title=Home src=b.png](../media/100/a.png)\n\n<img alt="src=b.png title=Home" src = "../media/100/a.png">`,
        expected: [
          '<ac:image ac:alt="Set title=Home src=b.png"><ri:attachment ri:filename="a.png" /></ac:image>',
          '<ac:image ac:alt="src=b.png title=Home"><ri:attachment ri:filename="a.png" /></ac:image>',
        ].join('\n'),
      },
      {
        label: 'an image in a text, where it stays',
        markdown: 'See ![](../media/100/a.png) here',
        expected: '<p>See <ac:image><ri:attachment ri:filename="a.png" /></ac:image> here</p>',
      },
      {
        label: 'the caption of an image',
        markdown: '![1.00](../media/100/a.png "Before & <after>")',
        expected: '<ac:image><ri:attachment ri:filename="a.png" /><ac:caption>Before &amp; &lt;after&gt;</ac:caption></ac:image>',
      },
      {
        label: 'the text of an image without the size that the editor adds',
        markdown: '![The "flow"|0.50](../media/100/a%26b.png)',
        expected: '<ac:image ac:alt="The &quot;flow&quot;"><ri:attachment ri:filename="a&amp;b.png" /></ac:image>',
      },
      {
        label: 'the markup of an image in a code block as it is',
        markdown: '```html\n<img src="a.png"><br>\n```',
        expected:
          '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">html</ac:parameter><ac:plain-text-body><![CDATA[<img src="a.png"><br>]]></ac:plain-text-body></ac:structured-macro>',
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

describe('convertMarkdownToStorage, for an image that the page has on Confluence', () => {
  const FLOW =
    '<ac:image ac:align="center" ac:width="300" ac:alt="The flow"><ri:attachment ri:filename="flow.png" ri:version-at-save="2"><ri:page ri:content-title="Spec" /></ri:attachment><ac:adf-mark key="border" /><ac:caption><p>How <em>it</em> goes</p></ac:caption></ac:image>';
  const KEPT_FLOW = FLOW.replace(' ri:version-at-save="2"', '');
  const LINK = '../media/100/flow.png';
  const COPIED = { 'flow.png': 'hash', 'a-b.png': 'hash' };

  itParam(
    'keeps ${value.label}',
    [
      { label: 'all of it', markdown: `![The flow](${LINK} "How it goes")`, remote: FLOW, expected: KEPT_FLOW },
      {
        label: 'all of it but the size of the editor',
        markdown: `![The flow|0.40](${LINK} "How it goes")`,
        remote: FLOW,
        expected: KEPT_FLOW,
      },
      {
        label: 'the markup of a caption and a text whose characters Confluence names',
        markdown: `![L’été](${LINK} "D’abord")`,
        remote:
          '<ac:image ac:alt="L&rsquo;&eacute;t&eacute;"><ri:attachment ri:filename="flow.png" /><ac:caption><b>D&rsquo;abord</b></ac:caption></ac:image>',
        expected:
          '<ac:image ac:alt="L’été"><ri:attachment ri:filename="flow.png" /><ac:caption><b>D&rsquo;abord</b></ac:caption></ac:image>',
      },
      {
        label: 'the rest when its caption changes',
        markdown: `![The flow](${LINK} "In two steps")`,
        remote: FLOW,
        expected: KEPT_FLOW.replace('<p>How <em>it</em> goes</p>', 'In two steps'),
      },
      {
        label: 'the rest when its caption goes',
        markdown: `![The flow](${LINK})`,
        remote: FLOW,
        expected: KEPT_FLOW.replace(/<ac:caption>.*<\/ac:caption>/, ''),
      },
      {
        label: 'the rest when its text changes',
        markdown: `![Two steps](${LINK} "How it goes")`,
        remote: FLOW,
        expected: KEPT_FLOW.replace('"The flow"', '"Two steps"'),
      },
      {
        label: 'no text for one that has none, and shows its name in the copy',
        markdown: `![flow.png](${LINK})`,
        remote: '<ac:image ac:width="20"><ri:attachment ri:filename="flow.png" /></ac:image>',
        expected: '<ac:image ac:width="20"><ri:attachment ri:filename="flow.png" /></ac:image>',
      },
      {
        label: 'the name of its attachment, whatever that of its copy',
        markdown: '![](../media/100/flow.png)\n\n![](../media/100/a-b.png)',
        remote: '<ac:image><ri:attachment ri:filename="FLOW.png" /></ac:image><ac:image><ri:attachment ri:filename="a/b.png" /></ac:image>',
        expected:
          '<ac:image><ri:attachment ri:filename="FLOW.png" /></ac:image>\n<ac:image><ri:attachment ri:filename="a/b.png" /></ac:image>',
      },
      {
        label: 'the size of an image of the web whose address Markdown encodes',
        markdown: '![](<https://x.test/été 1.png>)',
        remote: '<ac:image ac:width="20"><ri:url ri:value="https://x.test/été 1.png" /></ac:image>',
        expected: '<ac:image ac:width="20"><ri:url ri:value="https://x.test/été 1.png" /></ac:image>',
      },
      {
        label: 'a description that holds the end of a tag',
        markdown: `![1 > 0](${LINK})`,
        remote: '<ac:image ac:alt="1 > 0" ac:width="20"><ri:attachment ri:filename="flow.png" /></ac:image>',
        expected: '<ac:image ac:width="20" ac:alt="1 &gt; 0"><ri:attachment ri:filename="flow.png" /></ac:image>',
      },
      {
        label: 'one description when it changes from one with an apostrophe',
        markdown: `![Two steps](${LINK})`,
        remote: `<ac:image ac:alt="The user's flow" ac:width="20"><ri:attachment ri:filename="flow.png" /></ac:image>`,
        expected: '<ac:image ac:width="20" ac:alt="Two steps"><ri:attachment ri:filename="flow.png" /></ac:image>',
      },
      {
        label: 'the size of an image of the web',
        markdown: '![](https://x.test/a.png?b=1&c=2)',
        remote: '<ac:image ac:width="20"><ri:url ri:value="https://x.test/a.png?b=1&amp;c=2" /></ac:image>',
        expected: '<ac:image ac:width="20"><ri:url ri:value="https://x.test/a.png?b=1&amp;c=2" /></ac:image>',
      },
    ],
    ({ markdown, remote, expected }) => {
      const storage = convertMarkdownToStorage(markdown, { remoteBody: `<p>Before</p>${remote}`, imageHashes: COPIED });

      assert.equal(storage, expected);
    },
  );

  it('keeps the caption that a copy made before devaim kept the hashes does not say', () => {
    const storage = convertMarkdownToStorage(`![The flow](${LINK})`, { remoteBody: FLOW });

    assert.equal(storage, KEPT_FLOW);
  });

  itParam(
    'writes the page as it was after a sync, with ${value}',
    [
      '<p>Text</p><ac:image ac:alt="The user\'s &quot;flow&quot; &gt; 2"><ri:attachment ri:filename="user\'s flow.png" /><ac:caption>It\'s in C:\\temp\\</ac:caption></ac:image>',
      '<ac:image><ri:attachment ri:filename="flow (1) &amp; [2].png" /><ac:caption>Say \\"hi\\" &lt;b&gt; *twice*</ac:caption></ac:image>',
      "<ac:image ac:width='20'><ri:attachment ri:filename='flow.png' /></ac:image><ac:image><ri:attachment ri:filename=\"100%.png\" /></ac:image>",
      '<p>See <ac:image><ri:attachment ri:filename="icon.png" /></ac:image> here</p>',
      `<ac:image ac:width="20"><ri:url ri:value="https://x.test/user's%20flow.png" /></ac:image>`,
    ],
    (remoteBody) => {
      const toMarkdown = buildConfluenceMarkdownConverter();

      const markdown = toMarkdown(remoteBody, { resolveAttachment: (fileName) => buildPageImageLink({ pageId: '100', fileName }) });
      const storage = convertMarkdownToStorage(markdown, { remoteBody, imageHashes: {} });

      assert.equal(storage.replaceAll('\n', ''), remoteBody);
    },
  );

  it('gives each size of an image shown twice to one of them, and none to a third', () => {
    const image = (width: number) => `<ac:image ac:width="${width}"><ri:attachment ri:filename="flow.png" /></ac:image>`;

    const storage = convertMarkdownToStorage(`![](${LINK})\n\n![](${LINK})\n\n![](${LINK})`, {
      remoteBody: image(10) + image(20),
      imageHashes: COPIED,
    });

    assert.equal(storage, [image(10), image(20), '<ac:image><ri:attachment ri:filename="flow.png" /></ac:image>'].join('\n'));
  });

  it('tells apart two names that differ by their case', () => {
    const image = (name: string, width: number) => `<ac:image ac:width="${width}"><ri:attachment ri:filename="${name}" /></ac:image>`;
    const both = '![](../media/100/flow.png)\n\n![](../media/100/Flow.png)';

    const storages = [
      convertMarkdownToStorage(both, { remoteBody: image('Flow.png', 10) + image('flow.png', 20), imageHashes: COPIED }),
      convertMarkdownToStorage('![](../media/100/flow.png)', { remoteBody: image('Flow.png', 10), imageHashes: { 'Flow.png': 'hash' } }),
    ];

    assert.deepEqual(storages, [
      [image('flow.png', 20), image('Flow.png', 10)].join('\n'),
      '<ac:image><ri:attachment ri:filename="flow.png" /></ac:image>',
    ]);
  });
});

describe('countLostElements', () => {
  it('counts what the copy lacks: macros, links and the images that were not copied', () => {
    const storage =
      '<ac:structured-macro ac:name="toc" /><ac:structured-macro ac:name="code"></ac:structured-macro><ac:link></ac:link>' +
      '<ac:image><ri:attachment ri:filename="copied.png" /></ac:image><ac:image><ri:attachment ri:filename="gone.png" /></ac:image>' +
      '<ac:image><ri:url ri:value="https://x.test/a.png" /></ac:image><ac:image></ac:image>' +
      '<![CDATA[<ac:image><ri:attachment ri:filename="code.png" /></ac:image>]]>';

    const count = countLostElements(storage, (attachmentName) => attachmentName === 'copied.png');

    assert.equal(count, 4);
  });
});

describe('listImageSources', () => {
  it('lists each image once, whatever way it is written, and none of the code', () => {
    const markdown = [
      '![a](../media/100/a%20b.png) and ![again](../media/100/a%20b.png)',
      '![by reference][flow]',
      '<img width="10" src="https://x.test/a.png?b=1&amp;c=2">',
      '`![code](code.png)`',
      '```\n![block](block.png)\n<img src="block.png">\n```',
      '[flow]: flow.png',
    ].join('\n\n');

    const sources = listImageSources(markdown);

    assert.deepEqual(sources, ['../media/100/a%20b.png', 'flow.png', 'https://x.test/a.png?b=1&c=2']);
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
