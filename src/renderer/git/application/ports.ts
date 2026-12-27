import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';
import type { ChangesViewId } from '../domain/changes-views.ts';
import type { ReviewComment } from '../domain/review-comments.ts';

export const GIT_METHODS = ['fetchChanges', 'fetchDiff', 'fetchPullRequests', 'fetchGitTree'] as const;

export type GitGateway = Pick<DevaimApi, (typeof GIT_METHODS)[number]>;

export const GIT_GATEWAY: InjectionKey<GitGateway> = Symbol('GitGateway');

// Keeps on this computer the view of the changes that the user chose for a project.
export interface ChangesViewStore {
  read(projectId: string): ChangesViewId | null;
  write(projectId: string, view: ChangesViewId): void;
  // Forgets the view of a project, once it is deleted.
  forgetProject(projectId: string): void;
}

export const CHANGES_VIEW_STORE: InjectionKey<ChangesViewStore> = Symbol('ChangesViewStore');

// Keeps on this computer the comments of a project for its agent, the ones being written included.
export interface ReviewCommentStore {
  read(projectId: string): readonly ReviewComment[];
  write(projectId: string, comments: readonly ReviewComment[]): void;
  // Forgets the comments of a project, once it is deleted.
  forgetProject(projectId: string): void;
}

export const REVIEW_COMMENT_STORE: InjectionKey<ReviewCommentStore> = Symbol('ReviewCommentStore');
