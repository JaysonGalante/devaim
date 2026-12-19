import type { AssignedItem, Issue } from '#shared/contract';

export interface DownloadedImage {
  content: Buffer;
  mimeType: string;
}

export interface GithubIssueGateway {
  fetchRepoName(repoPath: string): Promise<string | null>;
  fetchIssue(repo: string, number: number): Promise<Issue>;
  searchAssignedIssues(limit: number): Promise<AssignedItem[]>;
  downloadImage?(url: string): Promise<DownloadedImage>;
}

export interface TrelloCardGateway {
  fetchCard(cardId: string): Promise<Issue>;
  fetchAssignedCards(limit: number): Promise<AssignedItem[]>;
  downloadAttachment?(url: string): Promise<Buffer>;
}
