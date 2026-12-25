import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildConfluenceMarkdownConverter } from './confluence-markdown.ts';

describe('buildConfluenceMarkdownConverter', () => {
  it('converts headings, tables and code macros to Markdown', () => {
    const storage =
      '<h2>Rules</h2><table><tbody><tr><th>Role</th><th>Can edit</th></tr><tr><td>Admin</td><td>Yes</td></tr></tbody></table>' +
      '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">js</ac:parameter><ac:plain-text-body><![CDATA[if (a < b) run();]]></ac:plain-text-body></ac:structured-macro>';
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage);

    assert.match(markdown, /^## Rules/);
    assert.match(markdown, /\| Role \| Can edit \|/);
    assert.match(markdown, /```js\nif \(a < b\) run\(\);\n```/);
  });

  it('converts Confluence tables that start with colgroup, whitespace and multi-paragraph cells into GFM tables', () => {
    const storage = [
      '<table data-layout="default">',
      '  <colgroup><col style="width: 200.0px;" /><col style="width: 400.0px;" /></colgroup>',
      '  <tbody>',
      '    <tr>',
      '      <th><p><strong>Field</strong></p></th>',
      '      <th><p>Notes</p></th>',
      '    </tr>',
      '    <tr>',
      '      <td><p>Status</p></td>',
      '      <td><p>First line</p><p>Second | line</p><ul><li>Item A</li><li>Item B</li></ul></td>',
      '    </tr>',
      '  </tbody>',
      '</table>',
    ].join('\n');
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage);

    assert.doesNotMatch(markdown, /<table/i);
    assert.equal(
      markdown,
      ['| **Field** | Notes |', '| --- | --- |', '| Status | First line<br>Second \\| line<br>-   Item A<br>-   Item B |'].join('\n'),
    );
  });

  it('converts headerless tables and row-header tables into GFM tables', () => {
    const storage = '<table><tbody><tr><th>Owner</th><td>Team A</td></tr><tr><th>Target</th><td>Q4</td></tr></tbody></table>';
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage);

    assert.equal(markdown, ['|  |  |', '| --- | --- |', '| **Owner** | Team A |', '| **Target** | Q4 |'].join('\n'));
  });

  it('handles thead whitespace and colspan cells without breaking GFM rows', () => {
    const storage = [
      '<table>',
      '  <thead>',
      '    <tr> <th colspan="2">Summary</th> </tr>',
      '  </thead>',
      '  <tbody>',
      '    <tr> <td>A</td> <td>B</td> </tr>',
      '  </tbody>',
      '</table>',
    ].join('\n');
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage);

    assert.equal(markdown, ['| Summary |  |', '| --- | --- |', '| A | B |'].join('\n'));
  });

  it('converts status macros and Confluence task lists', () => {
    const storage =
      '<p>State: <ac:structured-macro ac:name="status"><ac:parameter ac:name="title">Done</ac:parameter></ac:structured-macro></p>' +
      '<ac:task-list><ac:task><ac:task-status>complete</ac:task-status><ac:task-body>Shipped</ac:task-body></ac:task>' +
      '<ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>Follow up</ac:task-body></ac:task></ac:task-list>';
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage);

    assert.match(markdown, /State: `Done`/);
    assert.match(markdown, /- \[x\] Shipped\n- \[ \] Follow up/);
  });

  it('converts Confluence attachment and URL images into Markdown', () => {
    const storage =
      '<p><ac:image ac:alt="Flow chart"><ri:attachment ri:filename="flow diagram.png" /></ac:image></p>' +
      '<p><ac:image><ri:url ri:value="https://cdn.example.com/banner.png" /><ac:caption><p>Banner</p></ac:caption></ac:image></p>';
    const convertToMarkdown = buildConfluenceMarkdownConverter();

    const markdown = convertToMarkdown(storage, {
      resolveAttachment: (fileName) => (fileName === 'flow diagram.png' ? '../media/100/flow%20diagram.png' : null),
    });

    assert.match(markdown, /!\[Flow chart\]\(\.\.\/media\/100\/flow%20diagram\.png\)/);
    assert.match(markdown, /!\[Banner\]\(https:\/\/cdn\.example\.com\/banner\.png "Banner"\)/);
  });

  itParam(
    'keeps an image in its text: ${value.where}',
    [
      {
        where: 'after an emoji',
        before: '<p>Hello <ac:emoticon ac:name="smile" /> click ',
        after: ' now.</p>',
        expected: 'Hello click ![a.png](a.png) now.',
      },
      {
        where: 'after a date',
        before: '<p>On <time datetime="2026-12-25" /> click ',
        after: ' now.</p>',
        expected: 'On click ![a.png](a.png) now.',
      },
      {
        where: 'a commented text',
        before: '<p>One <ac:inline-comment-marker ac:ref="1">two ',
        after: '</ac:inline-comment-marker></p>',
        expected: 'One two ![a.png](a.png)',
      },
      { where: 'a heading', before: '<h2>Title ', after: '</h2>', expected: '## Title ![a.png](a.png)' },
      { where: 'a list', before: '<ul><li>One ', after: ' two</li></ul>', expected: '-   One ![a.png](a.png) two' },
      {
        where: 'a task',
        before: '<ac:task-list><ac:task><ac:task-status>complete</ac:task-status><ac:task-body>One ',
        after: ' two</ac:task-body></ac:task></ac:task-list>',
        expected: '- [x] One ![a.png](a.png) two',
      },
      { where: 'a link', before: '<a href="https://x.test/">', after: '</a>', expected: '[![a.png](a.png)](https://x.test/)' },
      { where: 'a small heading', before: '<h5>Title ', after: '</h5>', expected: '##### Title ![a.png](a.png)' },
      { where: 'another bold text', before: '<b>One ', after: '</b>', expected: '**One ![a.png](a.png)**' },
      { where: 'an italic text', before: '<i>One ', after: '</i>', expected: '_One ![a.png](a.png)_' },
      { where: 'a bold text', before: '<strong>One ', after: '</strong>', expected: '**One ![a.png](a.png)**' },
    ],
    ({ before, after, expected }) => {
      const storage = `${before}<ac:image><ri:attachment ri:filename="a.png" /></ac:image>${after}`;

      const markdown = buildConfluenceMarkdownConverter()(storage, { resolveAttachment: (fileName) => fileName });

      assert.equal(markdown.replace(/ {2,}(?=click)/, ' '), expected);
    },
  );

  it('describes an image by its caption when it has no text, rather than by its name', () => {
    const storage = '<ac:image><ri:attachment ri:filename="a.png" /><ac:caption><p>Two&nbsp;steps</p></ac:caption></ac:image>';

    const markdown = buildConfluenceMarkdownConverter()(storage, { resolveAttachment: (fileName) => fileName });

    assert.equal(markdown, '![Two steps](a.png "Two steps")');
  });

  it('keeps each image that stands on its own in a paragraph of its own, and the others in their text', () => {
    const image = (name: string) => `<ac:image><ri:attachment ri:filename="${name}" /></ac:image>`;
    const storage =
      `<p>Start</p><p />${image('one.png')}${image('two.png')}<p>Text ${image('three.png')}${image('four.png')} inline</p>` +
      `<table><tbody><tr><th>Icon</th></tr><tr><td>${image('five.png')} five</td></tr></tbody></table>`;

    const markdown = buildConfluenceMarkdownConverter()(storage, { resolveAttachment: (fileName) => fileName });

    assert.equal(
      markdown,
      [
        'Start',
        '![one.png](one.png)',
        '![two.png](two.png)',
        'Text ![three.png](three.png)![four.png](four.png) inline',
        '| Icon |\n| --- |\n| ![five.png](five.png) five |',
      ].join('\n\n'),
    );
  });
});
