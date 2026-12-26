import { describe, expect, it } from 'vitest';
import type { IssueSummary } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { describeIssueReference } from './issue-reference.ts';

describe('describeIssueReference', () => {
  it.each<{ issue: Partial<IssueSummary>; expected: ReturnType<typeof describeIssueReference> }>([
    { issue: { source: 'github', number: 101 }, expected: rawText('#101') },
    { issue: { source: 'trello', number: null }, expected: text('shared.format.trelloCard') },
    { issue: { source: 'none', number: null }, expected: text('shared.format.noIssue') },
  ])('describes the issue of a project by its source, $issue.source', ({ issue, expected }) => {
    const reference = describeIssueReference(generateIssue(issue));

    expect(reference).toEqual(expected);
  });
});
