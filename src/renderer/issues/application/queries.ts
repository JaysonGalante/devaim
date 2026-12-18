import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import type { AssignedIssues, Issue, IssuePreview, ProjectType } from '#shared/contract';
import type { IssueGateway } from './ports.ts';

export interface IssueData {
  queryClient: QueryClient;
  issues: IssueGateway;
}

// Each is read again each time it is asked for: a preview follows what the user types, and the issues change on
// GitHub and Trello.

export function issuePreviewQuery(issues: IssueGateway, reference: string, repositoryId?: string) {
  return queryOptions({
    queryKey: ['issues', 'preview', reference, repositoryId ?? null] as const,
    queryFn: () => issues.fetchIssuePreview(reference, repositoryId),
  });
}

export function titlePreviewQuery(issues: IssueGateway, title: string, repositoryId?: string) {
  return queryOptions({
    queryKey: ['issues', 'title-preview', title, repositoryId ?? null] as const,
    queryFn: () => issues.buildTitlePreview(title, repositoryId),
  });
}

export function branchSuggestionsQuery(issues: IssueGateway, issue: Issue, repositoryId?: string) {
  return queryOptions({
    queryKey: ['issues', 'branch-suggestions', issue, repositoryId ?? null] as const,
    queryFn: () => issues.suggestBranches(issue, repositoryId),
  });
}

export function assignedIssuesQuery(issues: IssueGateway) {
  return queryOptions({ queryKey: ['issues', 'assigned'] as const, queryFn: () => issues.fetchAssignedIssues() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readIssuePreview(
  { queryClient, issues }: IssueData,
  reference: string,
  repositoryId?: string,
): Promise<IssuePreview> {
  const preview = await issues.fetchIssuePreview(reference, repositoryId);
  queryClient.setQueryData(issuePreviewQuery(issues, reference, repositoryId).queryKey, preview);
  return preview;
}

export async function readTitlePreview({ queryClient, issues }: IssueData, title: string, repositoryId?: string): Promise<IssuePreview> {
  const preview = await issues.buildTitlePreview(title, repositoryId);
  queryClient.setQueryData(titlePreviewQuery(issues, title, repositoryId).queryKey, preview);
  return preview;
}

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
