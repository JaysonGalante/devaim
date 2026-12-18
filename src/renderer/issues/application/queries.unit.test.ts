import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import type { InvokeApi, IssuePreview } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import {
  type IssueData,
  assignedIssuesQuery,
  branchSuggestionsQuery,
  issuePreviewQuery,
  readAssignedIssues,
  readBranchSuggestions,
  readIssuePreview,
  readTitlePreview,
  titlePreviewQuery,
} from './queries.ts';

function generatePreview(reference: string): IssuePreview {
  const issue = generateIssue({ key: reference });
  const branch = `dev-${reference.replace(/\W+/g, '-')}`;
  return {
    issue,
    branchSuggestions: { bug: branch, dri: branch, feature: branch, free: branch },
    matchedRepositoryId: null,
    unmatchedGithubRepo: null,
  };
}

const issue = generateIssue();
const assigned = { github: { items: [], error: null }, trello: { items: [], error: null } };

describe('the queries of the issues', () => {
  it.each([
    {
      query: 'issuePreviewQuery',
      method: 'fetchIssuePreview',
      run: (queryClient: QueryClient, devaim: InvokeApi) => queryClient.query(issuePreviewQuery(devaim, 'acme/demo#7', 'repository-1')),
      args: ['acme/demo#7', 'repository-1'],
    },
    {
      query: 'titlePreviewQuery',
      method: 'buildTitlePreview',
      run: (queryClient: QueryClient, devaim: InvokeApi) => queryClient.query(titlePreviewQuery(devaim, 'Fix the login', undefined)),
      args: ['Fix the login', undefined],
    },
    {
      query: 'branchSuggestionsQuery',
      method: 'suggestBranches',
      run: (queryClient: QueryClient, devaim: InvokeApi) => queryClient.query(branchSuggestionsQuery(devaim, issue, 'repository-2')),
      args: [issue, 'repository-2'],
    },
    {
      query: 'assignedIssuesQuery',
      method: 'fetchAssignedIssues',
      run: (queryClient: QueryClient, devaim: InvokeApi) => queryClient.query(assignedIssuesQuery(devaim)),
      args: [],
    },
  ] as const)('$query reads through $method, with its arguments, each time it is asked for', async ({ method, run, args }) => {
    const devaim = createFakeDevaim({
      fetchIssuePreview: () => Promise.resolve(generatePreview('acme/demo#7')),
      buildTitlePreview: () => Promise.resolve(generatePreview('Fix the login')),
      suggestBranches: () => Promise.resolve(generatePreview('acme/demo#9').branchSuggestions),
      fetchAssignedIssues: () => Promise.resolve(assigned),
    });
    const queryClient = new QueryClient();

    await run(queryClient, devaim);
    await run(queryClient, devaim);

    expect(devaim[method]).toHaveBeenCalledTimes(2);
    expect(devaim[method]).toHaveBeenLastCalledWith(...args);
  });

  it('keeps the preview of each reference and repository apart', async () => {
    const devaim = createFakeDevaim({ fetchIssuePreview: (reference) => Promise.resolve(generatePreview(reference)) });
    const queryClient = new QueryClient();

    await queryClient.query(issuePreviewQuery(devaim, 'acme/demo#7', 'repository-1'));
    await queryClient.query(issuePreviewQuery(devaim, 'acme/demo#8', 'repository-1'));

    expect(queryClient.getQueryData(issuePreviewQuery(devaim, 'acme/demo#7', 'repository-1').queryKey)?.issue.key).toBe('acme/demo#7');
    expect(queryClient.getQueryData(issuePreviewQuery(devaim, 'acme/demo#8', 'repository-1').queryKey)?.issue.key).toBe('acme/demo#8');
    expect(queryClient.getQueryData(issuePreviewQuery(devaim, 'acme/demo#7', 'repository-2').queryKey)).toBeUndefined();
  });
});

describe('the reads of the old window', () => {
  it.each([
    {
      read: 'readIssuePreview',
      method: 'fetchIssuePreview',
      run: (data: IssueData) => readIssuePreview(data, 'acme/demo#7', 'repository-1'),
      key: (devaim: InvokeApi) => issuePreviewQuery(devaim, 'acme/demo#7', 'repository-1').queryKey,
      args: ['acme/demo#7', 'repository-1'],
    },
    {
      read: 'readTitlePreview',
      method: 'buildTitlePreview',
      run: (data: IssueData) => readTitlePreview(data, 'Fix the login'),
      key: (devaim: InvokeApi) => titlePreviewQuery(devaim, 'Fix the login').queryKey,
      args: ['Fix the login', undefined],
    },
    {
      read: 'readBranchSuggestions',
      method: 'suggestBranches',
      run: (data: IssueData) => readBranchSuggestions(data, issue, 'repository-2'),
      key: (devaim: InvokeApi) => branchSuggestionsQuery(devaim, issue, 'repository-2').queryKey,
      args: [issue, 'repository-2'],
    },
    {
      read: 'readAssignedIssues',
      method: 'fetchAssignedIssues',
      run: (data: IssueData) => readAssignedIssues(data),
      key: (devaim: InvokeApi) => assignedIssuesQuery(devaim).queryKey,
      args: [],
    },
  ] as const)(
    '$read reaches $method for each call, even while an earlier one is still running, and writes what it reads',
    async ({ method, run, key, args }) => {
      const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
      const devaim = createFakeDevaim({ [method]: answer });
      const queryClient = new QueryClient();
      const data: IssueData = { queryClient, issues: devaim };

      const read = await Promise.all([run(data), run(data)]);

      expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
      expect(answer).toHaveBeenCalledTimes(2);
      expect(answer).toHaveBeenLastCalledWith(...args);
      expect(queryClient.getQueryData(key(devaim))).toEqual({ answer: 'second' });
    },
  );
});
