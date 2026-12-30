import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';
import type { FileLayout } from '../domain/changed-file-tree.ts';
import type { ChangesViewId } from '../domain/changes-views.ts';
import type { ReviewComment } from '../domain/review-comments.ts';
import type { ViewedMark } from '../domain/viewed-files.ts';

export const GIT_METHODS = [
  'fetchBranches',
  'countUncommittedFiles',
  'fetchChanges',
  'fetchDiff',
  'fetchPullRequests',
  'fetchRepositoryPullRequests',
  'fetchGitTree',
] as const;

export type GitGateway = Pick<DevaimApi, (typeof GIT_METHODS)[number]>;

export const GIT_GATEWAY: InjectionKey<GitGateway> = Symbol('GitGateway');

// Keeps the view, file layout, and branch chosen for a project on this computer.
export interface ChangesChoiceStore {
  readView(projectId: string): ChangesViewId | null;
  writeView(projectId: string, view: ChangesViewId): void;
  readBranch(projectId: string): string | null;
  writeBranch(projectId: string, key: string): void;
  readLayout(projectId: string): FileLayout;
  writeLayout(projectId: string, layout: FileLayout): void;
  // Forgets what was chosen for a project, once it is deleted.
  forgetProject(projectId: string): void;
}

export const CHANGES_CHOICE_STORE: InjectionKey<ChangesChoiceStore> = Symbol('ChangesChoiceStore');

// Keeps on this computer the comments of a project for its agent, the ones being written included.
export interface ReviewCommentStore {
  read(projectId: string): readonly ReviewComment[];
  write(projectId: string, comments: readonly ReviewComment[]): void;
  // Forgets the comments of a project, once it is deleted.
  forgetProject(projectId: string): void;
}

export const REVIEW_COMMENT_STORE: InjectionKey<ReviewCommentStore> = Symbol('ReviewCommentStore');

export interface ViewedFileStore {
  read(projectId: string): ReadonlyMap<string, ViewedMark>;
  write(projectId: string, marks: ReadonlyMap<string, ViewedMark>): void;
  forgetProject(projectId: string): void;
}

export const VIEWED_FILE_STORE: InjectionKey<ViewedFileStore> = Symbol('ViewedFileStore');
