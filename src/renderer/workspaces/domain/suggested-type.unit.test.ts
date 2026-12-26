import { describe, expect, it } from 'vitest';
import type { ProjectType } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { suggestType, suggestTypeFromLabels } from './suggested-type.ts';

const fromType = (type: string) => text('projects.newProject.suggestedFromType', { type });
const fromLabel = (label: string) => text('projects.newProject.suggestedFromLabel', { label });

describe('suggestType', () => {
  it.each<{ reason: string; issueType?: string; labels: string[]; expected: { type: ProjectType; reason: Text } | null }>([
    { reason: 'the issue type Bug', issueType: 'Bug', labels: [], expected: { type: 'bug', reason: fromType('Bug') } },
    { reason: 'the issue type Feature', issueType: 'Feature', labels: [], expected: { type: 'feature', reason: fromType('Feature') } },
    {
      reason: 'the issue type over the labels',
      issueType: 'Feature',
      labels: ['bug'],
      expected: { type: 'feature', reason: fromType('Feature') },
    },
    {
      reason: 'the labels when the issue type points to nothing',
      issueType: 'Task',
      labels: ['bug'],
      expected: { type: 'bug', reason: fromLabel('bug') },
    },
    { reason: 'the labels without an issue type', labels: ['s:import', 'Bug'], expected: { type: 'bug', reason: fromLabel('Bug') } },
    { reason: 'nothing without either', labels: ['s:import'], expected: null },
  ])('goes by $reason', ({ issueType, labels, expected }) => {
    const suggestion = suggestType(generateIssue({ labels, facts: issueType === undefined ? {} : { type: issueType } }));

    expect(suggestion).toEqual(expected);
  });

  it('suggests a free project for a title alone, the only type it allows', () => {
    expect(suggestType(generateTitleOnlyIssue())).toEqual({ type: 'free', reason: null });
  });
});

describe('suggestTypeFromLabels', () => {
  it.each<{ labels: string[]; expected: ProjectType | undefined }>([
    { labels: ['bug'], expected: 'bug' },
    { labels: ['BUG'], expected: 'bug' },
    { labels: ['enhancement'], expected: 'feature' },
    { labels: ['Feature'], expected: 'feature' },
    { labels: ['feature', 'enhancement'], expected: 'feature' },
    { labels: ['bug', 'enhancement'], expected: undefined },
    { labels: ['DRI'], expected: undefined },
    { labels: ['debug', 'bugfix'], expected: undefined },
    { labels: [], expected: undefined },
  ])('gives $expected for $labels', ({ labels, expected }) => {
    expect(suggestTypeFromLabels(labels)?.type).toBe(expected);
  });
});
