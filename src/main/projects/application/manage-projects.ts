import crypto from 'node:crypto';
import path from 'node:path';
import { parseConfluencePageId } from '#main/confluence/domain/confluence-page-id.ts';
import { fetchIssue } from '#main/issues/application/fetch-issue.ts';
import type { GithubIssueGateway, TrelloCardGateway } from '#main/issues/application/ports.ts';
import { buildTitleOnlyIssue } from '#main/issues/domain/title-only-issue.ts';
import { createPromptDelivery } from '#main/quick-prompts/domain/prompt-handoff.ts';
import { stopTasksOnProjectDeletion } from '#main/scheduling/application/scheduled-tasks.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import {
  findProjectRepository,
  findRepository,
  findRepositoryById,
  resolveProjectRepositoryId,
} from '#main/settings/domain/repositories.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { SkillFinderDependencies } from '#main/skills/application/find-core-skills.ts';
import { stopProjectPrograms } from '#main/terminals/application/project-terminals.ts';
import type {
  DevaimEvents,
  Issue,
  IssuePreview,
  Project,
  ProjectChanges,
  ProjectDraft,
  ProjectPromptHandoff,
  ProjectType,
} from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import { readIssueReference } from '#shared/issue-reference.ts';
import { buildBranchName, buildWorktreeName } from '../domain/branch-name.ts';
import { assertProjectChanges, buildProject } from '../domain/project.ts';
import { PROJECT_TYPES, PROJECT_TYPE_NAMES, isProjectType } from '../domain/project-types.ts';
import { deleteStoppedProject } from './delete-stopped-project.ts';
import { writeIssueContext, writeProjectBrief, writeProjectContext } from './project-context.ts';
import { assertFolderExists } from './manage-folders.ts';
import { offerExtraBranchesCleanup } from './tracked-branches.ts';
import type {
  DevaimFileStore,
  DevaimFileWatcher,
  FolderRepository,
  ProjectRepository,
  ProjectTaskProcesses,
  ProjectTasks,
  ProjectConversations,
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
  openConversations: ProjectConversations;
  tasks: ProjectTasks;
  taskProcesses: ProjectTaskProcesses;
}

interface RefreshDependencies extends ProjectDependencies {
  notify<Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]): void;
}

export function listProjects({ projects }: Pick<ProjectDependencies, 'projects'>): Project[] {
  return projects.fetchAll();
}

export async function fetchIssuePreview(
  dependencies: ProjectDependencies,
  reference: string,
  repositoryId?: string,
): Promise<IssuePreview> {
  const issue = await fetchIssue(dependencies, reference, repositoryId);
  const settings = dependencies.settings.fetch();
  const selectedRepository = findRepository(settings, repositoryId);
  const githubRepo = hasExplicitGithubRepo(reference) ? extractGithubRepo(issue) : null;
  if (!githubRepo) {
    return buildIssuePreview(issue, selectedRepository.baseBranch, { matchedRepositoryId: null, unmatchedGithubRepo: null });
  }
  const orderedRepositories = [
    selectedRepository,
    ...settings.repositories.filter((repository) => repository.id !== selectedRepository.id),
  ];
  const repoNames = await Promise.all(
    orderedRepositories.map(async (repository) => ({
      repository,
      name: await dependencies.github.fetchRepoName(repository.path).catch(() => null),
    })),
  );
  const matched = repoNames.find(({ name }) => name?.toLowerCase() === githubRepo.toLowerCase())?.repository ?? null;
  const effectiveRepository = matched ?? selectedRepository;
  return buildIssuePreview(issue, effectiveRepository.baseBranch, {
    matchedRepositoryId: matched?.id ?? null,
    unmatchedGithubRepo: matched ? null : githubRepo,
  });
}

export function buildTitlePreview(dependencies: Pick<ProjectDependencies, 'settings'>, title: string, repositoryId?: string): IssuePreview {
  const repository = findRepository(dependencies.settings.fetch(), repositoryId);
  return buildIssuePreview(buildTitleOnlyIssue(title), repository.baseBranch, { matchedRepositoryId: null, unmatchedGithubRepo: null });
}

export function suggestBranches(
  dependencies: Pick<ProjectDependencies, 'settings'>,
  issue: Issue,
  repositoryId?: string,
): Record<ProjectType, string> {
  const repository = findRepository(dependencies.settings.fetch(), repositoryId);
  return buildBranchSuggestions(issue, repository.baseBranch);
}

export async function createProject(
  dependencies: ProjectDependencies,
  draft: ProjectDraft,
  fromPrompt?: {
    previewId: string;
    handoff: ProjectPromptHandoff;
    isAutoMode: boolean;
    shareWithExisting(projectId: string, handoff: ProjectPromptHandoff): Promise<Project>;
  },
): Promise<Project> {
  if (!isProjectType(draft.type)) throw new Error(`Unknown project type ${String(draft.type)}.`);
  if (draft.issue.source === 'none' && draft.type !== 'free') throw new Error('Only a free project can start from a title.');
  assertFolderExists(dependencies, draft.folderId);
  const confluencePageId = draft.type === 'dri' ? parseConfluencePageId(draft.confluencePageUrl) : null;
  const settings = dependencies.settings.fetch();
  if (draft.repositoryId !== undefined && !findRepositoryById(settings, draft.repositoryId)) {
    throw new Error(`Unknown repository ${draft.repositoryId}.`);
  }
  const repository = findRepository(settings, draft.repositoryId);
  if (draft.branch === repository.baseBranch) throw new UserFacingError('errors.projects.baseBranch', { branch: draft.branch });
  const worktreePath = path.join(repository.worktreeDir, buildWorktreeName(draft.branch, repository.baseBranch));
  const existingProject = dependencies.projects.fetchAll().find((project) => project.worktreePath === worktreePath);
  if (
    existingProject &&
    (existingProject.type !== draft.type ||
      resolveProjectRepositoryId(existingProject, settings) !== repository.id ||
      (fromPrompt && (existingProject.branch !== draft.branch || existingProject.quickPromptCreationId !== fromPrompt.previewId)))
  ) {
    throw new UserFacingError('errors.projects.branchTaken', {
      title: existingProject.issue.title,
      type: text(PROJECT_TYPES[existingProject.type].label),
      branch: existingProject.branch,
    });
  }
  if (existingProject) return fromPrompt ? fromPrompt.shareWithExisting(existingProject.id, fromPrompt.handoff) : existingProject;

  await dependencies.worktrees.createWorktree({
    repoPath: repository.path,
    worktreePath,
    branch: draft.branch,
    baseBranch: repository.baseBranch,
  });
  await dependencies.worktrees.excludeDevaimDirectory(worktreePath);
  const project = buildProject(draft, {
    id: crypto.randomUUID(),
    repositoryId: repository.id,
    worktreePath,
    confluencePageId,
    hasSetup: repository.setupCommand.trim() !== '',
    isAutoMode: fromPrompt?.isAutoMode ?? settings.defaultAutoMode,
    createdAt: new Date().toISOString(),
  });
  if (fromPrompt) {
    project.quickPromptCreationId = fromPrompt.previewId;
    project.quickPromptHandoffs = [createPromptDelivery(fromPrompt.handoff)];
  }
  await writeProjectContext(dependencies, project, draft.issue);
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

// An issue renamed at its source renames the project and its brief. Its branch, its folder and its investigation keep
// their names, and an agent already running keeps the brief it read.
export async function refreshIssueContext(dependencies: RefreshDependencies, projectId: string): Promise<void> {
  const project = dependencies.projects.fetch(projectId);
  if (project.issue.source === 'none') return;
  const issue = await fetchIssue(dependencies, project.issue.url, project.repositoryId);
  await writeIssueContext(dependencies, project, issue);
  // The project may have been deleted or changed while devaim read the issue: rename it as it is saved now.
  if (!dependencies.projects.has(projectId)) return;
  const savedProject = dependencies.projects.fetch(projectId);
  if (issue.title === savedProject.issue.title) return;
  const renamedProject = dependencies.projects.update(projectId, { issue: { ...savedProject.issue, title: issue.title } });
  writeProjectBrief(dependencies, renamedProject);
  dependencies.notify('projectUpdated', renamedProject);
}

export async function deleteProject(dependencies: ProjectDependencies, projectId: string): Promise<boolean> {
  const project = dependencies.projects.fetch(projectId);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('projects.deleteProject.confirm', { title: project.issue.title }),
    details: [
      text('projects.deleteProject.details', {
        folder: project.worktreePath,
        branch: project.branch,
      }),
    ],
    confirmLabel: text('projects.deleteProject.delete'),
  });
  if (!isConfirmed) return false;

  const repoPath = findProjectRepository(dependencies.settings.fetch(), project).path;
  const worktreeState = await dependencies.worktrees.fetchWorktreeState({ repoPath, worktreePath: project.worktreePath });
  let isForced = false;
  if (worktreeState.kind === 'not-a-worktree') {
    const isUntrackedConfirmed = await dependencies.confirmation.confirm({
      message: text('projects.deleteProject.untrackedConfirm'),
      details: [text('projects.deleteProject.untrackedDetails', { folder: project.worktreePath })],
      confirmLabel: text('projects.deleteProject.deleteUntracked'),
    });
    if (!isUntrackedConfirmed) return false;
    isForced = true;
  } else if (worktreeState.kind === 'worktree' && worktreeState.uncommittedFiles.length > 0) {
    isForced = true;
    const isLossConfirmed = await dependencies.confirmation.confirm({
      message: text('projects.deleteProject.uncommittedConfirm', { count: worktreeState.uncommittedFiles.length }),
      details: [text('projects.deleteProject.lostChanges'), rawText(worktreeState.uncommittedFiles.slice(0, MAX_LISTED_FILES).join('\n'))],
      confirmLabel: text('projects.deleteProject.deleteAndLose'),
    });
    if (!isLossConfirmed) return false;
  }

  await Promise.all([stopProjectPrograms(dependencies, [projectId]), stopTasksOnProjectDeletion(dependencies, [projectId])]);
  await offerExtraBranchesCleanup(dependencies, project);
  await deleteStoppedProject(dependencies, project, { isForced });
  return true;
}

function buildIssuePreview(
  issue: Issue,
  baseBranch: string,
  { matchedRepositoryId, unmatchedGithubRepo }: { matchedRepositoryId: string | null; unmatchedGithubRepo: string | null },
): IssuePreview {
  return { issue, branchSuggestions: buildBranchSuggestions(issue, baseBranch), matchedRepositoryId, unmatchedGithubRepo };
}

function buildBranchSuggestions(issue: Issue, baseBranch: string): Record<ProjectType, string> {
  return Object.fromEntries(
    PROJECT_TYPE_NAMES.map((projectType) => [projectType, buildBranchName({ baseBranch, issue, projectType })]),
  ) as Record<ProjectType, string>;
}

function hasExplicitGithubRepo(value: string): boolean {
  const reference = readIssueReference(value);
  return reference?.source === 'github' && reference.repo !== null;
}

function extractGithubRepo(issue: Issue): string | null {
  if (issue.source !== 'github') return null;
  const match = /^([\w.-]+\/[\w.-]+)#\d+$/.exec(issue.key);
  if (match?.[1]) return match[1];
  const urlMatch = /github\.com\/([\w.-]+\/[\w.-]+)\/issues\/\d+/.exec(issue.url);
  return urlMatch?.[1] ?? null;
}
