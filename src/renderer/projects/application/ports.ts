import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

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
  'readDevaimFile',
  'writeDevaimFile',
  'createInvestigationImage',
  'onProjectUpdated',
  'onDevaimFileChanged',
] as const;

export type ProjectGateway = Pick<DevaimApi, (typeof PROJECT_METHODS)[number]>;

export const PROJECT_GATEWAY: InjectionKey<ProjectGateway> = Symbol('ProjectGateway');
