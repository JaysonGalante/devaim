import type { AssignedItem, Issue } from '../../../shared/contract/issues.ts';

export interface GithubIssueGateway {
  fetchRepoName(repoPath: string): Promise<string | null>;
  fetchIssue(repo: string, number: number): Promise<Issue>;
  searchAssignedIssues(limit: number): Promise<AssignedItem[]>;
}

export interface TrelloCardGateway {
  fetchCard(cardId: string): Promise<Issue>;
  fetchAssignedCards(limit: number): Promise<AssignedItem[]>;
}
