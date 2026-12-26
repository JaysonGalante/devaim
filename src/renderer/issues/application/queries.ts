import { type QueryClient, queryOptions, skipToken } from '@tanstack/vue-query';
import type { AssignedIssues, Issue, IssuePreview, ProjectType } from '#shared/contract';
import type { IssueGateway } from './ports.ts';

export interface IssueData {
  queryClient: QueryClient;
  issues: IssueGateway;
}

// Each is read again each time it is asked for: the issues change on GitHub and Trello.

// The names that devaim suggests for the branch of a project. Nothing is read while the issue is null, as before the user
// picks one.
export function branchSuggestionsQuery(issues: IssueGateway, issue: Issue | null, repositoryId?: string) {
  return queryOptions({
    queryKey: ['issues', 'branch-suggestions', issue, repositoryId ?? null] as const,
    queryFn: issue ? () => issues.suggestBranches(issue, repositoryId) : skipToken,
  });
}

export function assignedIssuesQuery(issues: IssueGateway) {
  return queryOptions({ queryKey: ['issues', 'assigned'] as const, queryFn: () => issues.fetchAssignedIssues() });
}

// The issue that a reference names, or an issue made of a title alone. Each call reaches the main process. The branches
// that come with the issue are written as those of its repository, so that the next screen shows them at once.

export async function readIssuePreview(data: IssueData, reference: string, repositoryId?: string): Promise<IssuePreview> {
  return keepBranchSuggestions(data, await data.issues.fetchIssuePreview(reference, repositoryId), repositoryId);
}

export async function readTitlePreview(data: IssueData, title: string, repositoryId?: string): Promise<IssuePreview> {
  return keepBranchSuggestions(data, await data.issues.buildTitlePreview(title, repositoryId), repositoryId);
}

function keepBranchSuggestions({ queryClient, issues }: IssueData, preview: IssuePreview, repositoryId?: string): IssuePreview {
  const { queryKey } = branchSuggestionsQuery(issues, preview.issue, preview.matchedRepositoryId ?? repositoryId);
  queryClient.setQueryData(queryKey, preview.branchSuggestions);
  return preview;
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readBranchSuggestions(
  { queryClient, issues }: IssueData,
  issue: Issue,
  repositoryId?: string,
): Promise<Record<ProjectType, string>> {
  const suggestions = await issues.suggestBranches(issue, repositoryId);
  queryClient.setQueryData(branchSuggestionsQuery(issues, issue, repositoryId).queryKey, suggestions);
  return suggestions;
}

export async function readAssignedIssues({ queryClient, issues }: IssueData): Promise<AssignedIssues> {
  const assigned = await issues.fetchAssignedIssues();
  queryClient.setQueryData(assignedIssuesQuery(issues).queryKey, assigned);
  return assigned;
}
