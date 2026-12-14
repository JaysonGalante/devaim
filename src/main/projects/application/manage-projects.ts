import crypto from 'node:crypto';
import path from 'node:path';
import { parseConfluencePageId } from '#main/confluence/domain/confluence-page-id.ts';
import { fetchIssue } from '#main/issues/application/fetch-issue.ts';
import type { GithubIssueGateway, TrelloCardGateway } from '#main/issues/application/ports.ts';
import { buildTitleOnlyIssue } from '#main/issues/domain/title-only-issue.ts';
import { stopTasksOnProjectDeletion } from '#main/scheduling/application/scheduled-tasks.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { SkillFinderDependencies } from '#main/skills/application/find-core-skills.ts';
import { stopProjectTerminals } from '#main/terminals/application/project-terminals.ts';
import type { Issue, IssuePreview, Project, ProjectChanges, ProjectDraft } from '#shared/contract';
import { UserFacingError, text } from '#shared/errors.ts';
import { translate } from '#shared/i18n/translate.ts';
import { buildBranchName, buildWorktreeName } from '../domain/branch-name.ts';
import { assertProjectChanges, buildProject } from '../domain/project.ts';
import { PROJECT_TYPES, PROJECT_TYPE_NAMES, isProjectType } from '../domain/project-types.ts';
import { deleteStoppedProject } from './delete-stopped-project.ts';
import { writeIssueContext, writeProjectBrief, writeProjectContext } from './project-context.ts';
import { assertFolderExists } from './manage-folders.ts';
import type {
  DevaimFileStore,
  DevaimFileWatcher,
  FolderRepository,
  ProjectRepository,
  ProjectTaskProcesses,
  ProjectTasks,
  ProjectTerminals,
  WorktreeGateway,
} from './ports.ts';

const MAX_LISTED_FILES = 10;

interface ProjectDependencies extends SkillFinderDependencies {
  settings: SettingsStore;
  projects: ProjectRepository;
  folders: FolderRepository;
  devaimFiles: DevaimFileStore;
  devaimWatcher: DevaimFileWatcher;
  worktrees: WorktreeGateway;
  system: SystemGateway;
  github: GithubIssueGateway;
  trello: TrelloCardGateway;
  confirmation: Confirmation;
  terminals: ProjectTerminals;
  tasks: ProjectTasks;
  taskProcesses: ProjectTaskProcesses;
}

export async function fetchIssuePreview(dependencies: ProjectDependencies, reference: string): Promise<IssuePreview> {
  return buildIssuePreview(dependencies, await fetchIssue(dependencies, reference));
}

export function buildTitlePreview(dependencies: Pick<ProjectDependencies, 'settings'>, title: string): IssuePreview {
  return buildIssuePreview(dependencies, buildTitleOnlyIssue(title));
}

export async function createProject(dependencies: ProjectDependencies, draft: ProjectDraft): Promise<Project> {
  if (!isProjectType(draft.type)) throw new Error(`Unknown project type ${String(draft.type)}.`);
  if (draft.issue.source === 'none' && draft.type !== 'free') throw new Error('Only a free project can start from a title.');
  assertFolderExists(dependencies, draft.folderId);
  const confluencePageId = draft.type === 'dri' ? parseConfluencePageId(draft.confluencePageUrl) : null;
  const settings = dependencies.settings.fetch();
  if (draft.branch === settings.baseBranch) throw new UserFacingError('Pick a branch other than {branch}.', { branch: draft.branch });
  const worktreePath = path.join(settings.worktreeDir, buildWorktreeName(draft.branch, settings.baseBranch));
  const existingProject = dependencies.projects.fetchAll().find((project) => project.worktreePath === worktreePath);
  if (existingProject && existingProject.type !== draft.type) {
    throw new UserFacingError('The project "{title}" ({type}) already uses the branch {branch}. Pick another branch.', {
      title: existingProject.issue.title,
      type: translate(dependencies.settings.fetchAppLanguage(), PROJECT_TYPES[existingProject.type].label),
      branch: existingProject.branch,
    });
  }
  if (existingProject) return existingProject;

  await dependencies.worktrees.createWorktree({
    repoPath: settings.repoPath,
    worktreePath,
    branch: draft.branch,
    baseBranch: settings.baseBranch,
  });
  await dependencies.worktrees.excludeDevaimDirectory(worktreePath);
  const project = buildProject(draft, {
    id: crypto.randomUUID(),
    worktreePath,
    confluencePageId,
    hasSetup: settings.setupCommand.trim() !== '',
    isAutoMode: settings.defaultAutoMode,
    createdAt: new Date().toISOString(),
  });
  writeProjectContext(dependencies, project, draft.issue);
  dependencies.projects.insert(project);
  dependencies.devaimWatcher.watch(project);
  dependencies.settings.update({ defaultModel: project.model, defaultVariant: project.variant });
  return project;
}

export function updateProject(
  dependencies: ProjectDependencies,
  projectId: string,
  { confluencePageUrl, ...changes }: ProjectChanges,
): Project {
  assertProjectChanges(changes);
  assertFolderExists(dependencies, changes.folderId);
  const isConfluencePageChanged = confluencePageUrl !== undefined;
  const project = dependencies.projects.update(projectId, {
    ...changes,
    ...(isConfluencePageChanged && { confluencePageId: parseConfluencePageId(confluencePageUrl) }),
  });
  if (isConfluencePageChanged) writeProjectBrief(dependencies, project);
  return project;
}

export async function refreshIssueContext(dependencies: ProjectDependencies, projectId: string): Promise<void> {
  const project = dependencies.projects.fetch(projectId);
  if (project.issue.source === 'none') return;
  writeIssueContext(dependencies, project, await fetchIssue(dependencies, project.issue.url));
}

export async function deleteProject(dependencies: ProjectDependencies, projectId: string): Promise<boolean> {
  const project = dependencies.projects.fetch(projectId);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Delete the project "{title}"?', { title: project.issue.title }),
    details: [
      text('This deletes the worktree folder {folder}. The branch {branch} stays in the repository.', {
        folder: project.worktreePath,
        branch: project.branch,
      }),
    ],
    confirmLabel: text('Delete project'),
  });
  if (!isConfirmed) return false;

  const uncommittedFiles = await dependencies.worktrees.fetchUncommittedFiles(project.worktreePath);
  const isForced = uncommittedFiles.length > 0;
  if (isForced) {
    const isLossConfirmed = await dependencies.confirmation.confirm({
      message: text('The worktree has {count} uncommitted changes. Delete it anyway?', { count: uncommittedFiles.length }),
      details: [text('These changes will be lost:'), text(uncommittedFiles.slice(0, MAX_LISTED_FILES).join('\n'))],
      confirmLabel: text('Delete and lose the changes'),
    });
    if (!isLossConfirmed) return false;
  }

  await Promise.all([stopProjectTerminals(dependencies, [projectId]), stopTasksOnProjectDeletion(dependencies, [projectId])]);
  await deleteStoppedProject(dependencies, project, { isForced });
  return true;
}

function buildIssuePreview({ settings }: Pick<ProjectDependencies, 'settings'>, issue: Issue): IssuePreview {
  const { baseBranch } = settings.fetch();
  const branchSuggestions = Object.fromEntries(
    PROJECT_TYPE_NAMES.map((projectType) => [projectType, buildBranchName({ baseBranch, issue, projectType })]),
  ) as IssuePreview['branchSuggestions'];
  return { issue, branchSuggestions };
}
