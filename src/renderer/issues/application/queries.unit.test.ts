import { QueryClient, skipToken } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import type { InvokeApi, IssuePreview } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import {
  type IssueData,
  assignedIssuesQuery,
  branchSuggestionsQuery,
  readAssignedIssues,
  readBranchSuggestions,
  readIssuePreview,
  readTitlePreview,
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

  it('suggests no branch before the user picks an issue', () => {
    const { queryFn } = branchSuggestionsQuery(createFakeDevaim(), null, 'repository-1');

    expect(queryFn).toBe(skipToken);
  });
});

describe('the issue that the user names', () => {
  it.each([
    {
      read: 'readIssuePreview',
      method: 'fetchIssuePreview',
      run: (data: IssueData) => readIssuePreview(data, 'acme/demo#7', 'repository-1'),
      args: ['acme/demo#7', 'repository-1'],
      matchedRepositoryId: 'repository-2',
      suggestedFor: 'repository-2',
    },
    {
      read: 'readIssuePreview, which finds no repository for it',
      method: 'fetchIssuePreview',
      run: (data: IssueData) => readIssuePreview(data, 'acme/demo#7', 'repository-1'),
      args: ['acme/demo#7', 'repository-1'],
      matchedRepositoryId: null,
      suggestedFor: 'repository-1',
    },
    {
      read: 'readTitlePreview',
      method: 'buildTitlePreview',
      run: (data: IssueData) => readTitlePreview(data, 'Fix the login', 'repository-1'),
      args: ['Fix the login', 'repository-1'],
      matchedRepositoryId: null,
      suggestedFor: 'repository-1',
    },
  ] as const)('$read brings the branches of its repository with it', async ({ method, run, args, matchedRepositoryId, suggestedFor }) => {
    const preview = { ...generatePreview('acme/demo#7'), matchedRepositoryId };
    const devaim = createFakeDevaim({ [method]: () => Promise.resolve(preview) });
    const queryClient = new QueryClient();

    const read = await run({ queryClient, issues: devaim });

    expect(read).toBe(preview);
    expect(devaim[method].mock.calls).toEqual([args]);
    expect(queryClient.getQueryData(branchSuggestionsQuery(devaim, preview.issue, suggestedFor).queryKey)).toBe(preview.branchSuggestions);
  });
});

describe('the reads of the old window', () => {
  it.each([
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
