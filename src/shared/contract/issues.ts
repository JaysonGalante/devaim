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

export type IssueState = 'open' | 'closed';

// What the source says about the issue besides its text. A fact the source does not have, or leaves empty, is absent.
export interface IssueFacts {
  type?: string;
  state?: IssueState;
  closedReason?: string;
  list?: string;
  author?: string;
  assignees?: string[];
  members?: string[];
  milestone?: string;
  due?: IssueDue;
  createdAt?: string;
  updatedAt?: string;
}

export interface IssueDue {
  at: string;
  isDone: boolean;
}

export interface RelatedIssue {
  number: number;
  title: string;
  state: IssueState;
  url: string;
}

// The source gives the first issues of a long list, with how many there are.
export interface RelatedIssueList {
  issues: RelatedIssue[];
  totalCount: number;
}

export interface LinkedPullRequest {
  reference: string;
  url: string;
}

export interface IssueRelations {
  // A gh older than 2.94 cannot read the type, the parent, the sub-issues and the blocked-by and blocking issues.
  needsNewerGh: boolean;
  // What gh answered when it failed on the facts and the relations for another reason than its version: devaim then
  // read the issue as it did before them. null when gh read them.
  readError: string | null;
  parent: RelatedIssue | null;
  subIssues: RelatedIssueList;
  blockedBy: RelatedIssueList;
  blocking: RelatedIssueList;
  pullRequests: LinkedPullRequest[];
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
  facts?: IssueFacts;
  relations?: IssueRelations;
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
  labels: string[];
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
