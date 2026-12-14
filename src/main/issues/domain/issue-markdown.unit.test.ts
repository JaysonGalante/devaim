import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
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

  it('writes the source and the labels of a GitHub issue', () => {
    const issue = generateIssue({
      number: 101,
      title: 'CSV invite ignores the new users limit',
      url: 'https://github.com/acme/demo/issues/101',
      labels: ['bug', 's:paths'],
      body: 'Inviting 600 users passes the 500 limit.',
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(
      markdown,
      '# CSV invite ignores the new users limit\n\nSource: https://github.com/acme/demo/issues/101\nLabels: bug, s:paths\n\nInviting 600 users passes the 500 limit.\n',
    );
  });

  it('writes only the title of an issue that has no source', () => {
    const issue = generateTitleOnlyIssue({ title: 'Spike on the cache layer' });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(markdown, '# Spike on the cache layer\n\n_No description._\n');
  });
});
