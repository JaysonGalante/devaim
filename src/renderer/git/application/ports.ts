import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';
import type { ChangesViewId } from '../domain/changes-views.ts';

export const GIT_METHODS = ['fetchChanges', 'fetchDiff', 'fetchGitTree'] as const;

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
