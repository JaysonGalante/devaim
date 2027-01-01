export { PROJECT_GATEWAY, type ProjectGateway } from './application/ports.ts';
export type { StoreImage } from './application/use-added-images.ts';
export { useAgentStatus } from './application/use-agent-status.ts';
export { type DialogSave, useDialogSave } from './application/use-dialog-save.ts';
export { useHasUnsavedText } from './application/use-document-editor.ts';
export { useDocumentMode } from './application/use-document-mode.ts';
export { useDocument, useDocumentImages } from './application/use-document.ts';
export { useRevealFolder } from './application/collapsed-folders.ts';
export { useProject, useProjectIds, useProjects } from './application/use-project.ts';
export { useProjectTypes } from './application/use-project-types.ts';
export {
  createProject,
  deleteProject,
  devaimFileQuery,
  findDevaimFile,
  foldersQuery,
  loadApp,
  markDevaimFilesStale,
  moveProject,
  projectActivitiesQuery,
  projectTypesQuery,
  projectsQuery,
  removeTrackedBranch,
  updateProject,
} from './application/queries.ts';
export { describeIssueReference } from './domain/issue-reference.ts';
export { listFolderOptions } from './domain/project-tree.ts';
export { default as AgentStatusMessages } from './ui/AgentStatusMessages.vue';
export { default as DecisionsView } from './ui/DecisionsView.vue';
export { default as DocumentEditorView } from './ui/DocumentEditorView.vue';
export { default as DocumentPage } from './ui/DocumentPage.vue';
export { default as InvestigationView } from './ui/InvestigationView.vue';
export { default as IssueView } from './ui/IssueView.vue';
export { default as ProjectSidebarView } from './ui/sidebar/ProjectSidebarView.vue';
export { default as ReadableDocument } from './ui/ReadableDocument.vue';
export type { DocumentEditorHandle } from './ui/handles.ts';
