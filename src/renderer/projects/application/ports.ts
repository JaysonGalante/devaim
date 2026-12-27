import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';
import type { UnsavedText } from '../domain/project-document.ts';

export const PROJECT_METHODS = [
  'loadApp',
  'listProjects',
  'listFolders',
  'fetchProjectTypes',
  'createProject',
  'moveProject',
  'updateProject',
  'refreshIssue',
  'deleteProject',
  'removeTrackedBranch',
  'createFolder',
  'updateFolder',
  'deleteFolder',
  'revealProject',
  'fetchProjectActivities',
  'readDevaimFile',
  'writeDevaimFile',
  'createInvestigationImage',
  'onProjectUpdated',
  'onProjectActivityChanged',
  'onDevaimFileChanged',
] as const;

export type ProjectGateway = Pick<DevaimApi, (typeof PROJECT_METHODS)[number]>;

export const PROJECT_GATEWAY: InjectionKey<ProjectGateway> = Symbol('ProjectGateway');

// Keeps on this computer what the user typed in a file of the .devaim folder of a project, until the file holds it. The
// text is still there once devaim quits.
export interface UnsavedTextStore {
  read(projectId: string, fileName: string): UnsavedText | null;
  write(projectId: string, fileName: string, unsaved: UnsavedText): void;
  forget(projectId: string, fileName: string): void;
  // Forgets the texts of every file of a project, once it is deleted.
  forgetProject(projectId: string): void;
}

export const UNSAVED_TEXT_STORE: InjectionKey<UnsavedTextStore> = Symbol('UnsavedTextStore');
