import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildConfluenceMarkdownConverter, listConfluenceImageAttachmentNames } from './confluence-markdown.ts';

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

    assert.deepEqual(listConfluenceImageAttachmentNames(storage), ['flow diagram.png']);

    const markdown = convertToMarkdown(storage, {
      resolveAttachment: (fileName) => (fileName === 'flow diagram.png' ? '../media/100/flow%20diagram.png' : null),
    });

    assert.match(markdown, /!\[Flow chart\]\(\.\.\/media\/100\/flow%20diagram\.png\)/);
    assert.match(markdown, /!\[Banner\]\(https:\/\/cdn\.example\.com\/banner\.png\)/);
  });

  it('lists only attachments inside ac:image tags without crossing closing tags or breaking on &apos;', () => {
    const storage =
      '<p><ac:image><ri:url ri:value="https://cdn.example.com/a.png" /></ac:image></p>' +
      '<p><ac:link><ri:attachment ri:filename="spec.pdf" /></ac:link></p>' +
      '<p><ac:image><ri:attachment ri:filename="user&apos;s diagram.png" /></ac:image></p>';

    assert.deepEqual(listConfluenceImageAttachmentNames(storage), ["user's diagram.png"]);
  });
});
