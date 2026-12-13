import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
    assert.match(markdown, /```\nif \(a < b\) run\(\);\n```/);
  });
});
