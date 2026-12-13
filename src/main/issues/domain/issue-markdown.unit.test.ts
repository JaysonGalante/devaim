import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateIssue } from '#test-support/generators/issue.ts';
import { buildIssueMarkdown } from './issue-markdown.ts';

describe('buildIssueMarkdown', () => {
  it('writes the issue with its comments in Markdown', () => {
    const issue = generateIssue({
      title: 'CSV invite ignores the new users limit',
      comments: [{ author: 'alex', createdAt: '2026-12-10', body: 'Seen twice.' }],
    });

    const markdown = buildIssueMarkdown(issue);

    assert.match(markdown, /^# CSV invite ignores the new users limit/);
    assert.match(markdown, /## Comments\n\n\*\*alex\*\*, 2026-12-10:\n\nSeen twice\./);
  });
});
