import type { ProjectType } from './projects.ts';
import type { TranslatableText } from '../i18n/text.ts';

export type IssueSource = 'github' | 'trello' | 'none';

export interface IssueComment {
  author: string;
  createdAt: string;
  body: string;
}

export interface IssueAttachment {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  isImage: boolean;
}

export interface Issue {
  source: IssueSource;
  key: string;
  number: number | null;
  title: string;
  url: string;
  labels: string[];
  body: string;
  comments: IssueComment[];
  attachments?: IssueAttachment[];
}

export interface IssuePreview {
  issue: Issue;
  branchSuggestions: Record<ProjectType, string>;
  matchedRepositoryId: string | null;
  unmatchedGithubRepo: string | null;
}

export interface AssignedItem {
  reference: string;
  title: string;
  context: string;
  updatedAt: string;
}

export interface AssignedSource {
  items: AssignedItem[];
  error: TranslatableText | null;
}

export interface AssignedIssues {
  github: AssignedSource;
  trello: AssignedSource;
}
