import path from 'node:path';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository, findRepositoryById, resolveProjectRepositoryId } from '#main/settings/domain/repositories.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import { stopProjectPrograms } from '#main/terminals/application/project-terminals.ts';
import type { MoveProjectDraft, MoveProjectResult, OldWorktreeCleanup, Project } from '#shared/contract';
import { UserFacingError, describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { buildWorktreeName } from '../domain/branch-name.ts';
import { PROJECT_TYPES } from '../domain/project-types.ts';
import { BRANCHES_FILE, normalizePath, removeBranchFromFileContent } from '../domain/tracked-branches.ts';
import type {
  DevaimFileStore,
  DevaimFileWatcher,
  ProjectRepository,
  ProjectConversations,
  ProjectTerminals,
  WorktreeGateway,
} from './ports.ts';
import { offerExtraBranchesCleanup } from './tracked-branches.ts';
import { type WorktreeSafetyGateway, evaluateWorktreeSafety } from './worktree-safety.ts';

export type MoveWorktreeGateway = Required<
  Pick<WorktreeGateway, 'createWorktree' | 'excludeDevaimDirectory' | 'deleteWorktree' | 'branchExists' | 'deleteBranch'>
> &
  Pick<WorktreeGateway, 'inspectWorktree'> &
  WorktreeSafetyGateway;

export interface MoveProjectDependencies {
  settings: SettingsStore;
  projects: ProjectRepository;
  devaimFiles: DevaimFileStore;
  devaimWatcher: DevaimFileWatcher;
  worktrees: MoveWorktreeGateway;
  system: Pick<SystemGateway, 'fileExists'>;
  opencode: Pick<OpencodeGateway, 'moveSession' | 'listQueuedRequests'>;
  confirmation: Confirmation;
  terminals: ProjectTerminals;
  openConversations: ProjectConversations;
  runSetupCommand(request: { command: string; cwd: string }): Promise<void>;
  writeBrief(project: Project): void;
  stopRunningTasks(projectId: string): Promise<string[]>;
  restartTasks(taskIds: string[]): void;
}

// OpenCode keeps the original text of an unread request, including the path to the primary plan or brief.
async function checkQueuedPaths(opencode: MoveProjectDependencies['opencode'], project: Project): Promise<void> {
  if (!project.agentSessionId || (project.type !== 'feature' && !project.quickPromptHandoffs?.length)) return;
  const queued = await opencode.listQueuedRequests(project.agentSessionId);
  if (queued.includes('implement-plan')) throw new UserFacingError('errors.projects.movePlanQueued');
  if (queued.includes('quick-prompt')) throw new UserFacingError('errors.projects.movePromptQueued');
}

export async function moveProject(
  dependencies: MoveProjectDependencies,
  projectId: string,
  draft: MoveProjectDraft,
): Promise<MoveProjectResult> {
  const project = dependencies.projects.fetch(projectId);
  const settings = dependencies.settings.fetch();
  const targetRepository = findRepositoryById(settings, draft.repositoryId);
  if (!targetRepository) throw new Error(`Unknown repository ${draft.repositoryId}.`);
  const branch = draft.branch.trim();
  if (!branch || branch === targetRepository.baseBranch) {
    throw new UserFacingError('errors.projects.baseBranch', { branch: branch || targetRepository.baseBranch });
  }
  const newWorktreePath = path.join(targetRepository.worktreeDir, buildWorktreeName(branch, targetRepository.baseBranch));
  if (
    path.resolve(newWorktreePath) === path.resolve(project.worktreePath) ||
    (resolveProjectRepositoryId(project, settings) === targetRepository.id && branch === project.branch)
  ) {
    throw new UserFacingError('errors.projects.sameDestination');
  }
  const takenBy = dependencies.projects
    .fetchAll()
    .find(
      (candidate) =>
        candidate.id !== project.id &&
        (path.resolve(candidate.worktreePath) === path.resolve(newWorktreePath) ||
          (resolveProjectRepositoryId(candidate, settings) === targetRepository.id && candidate.branch === branch)),
    );
  if (takenBy) {
    throw new UserFacingError('errors.projects.branchTaken', {
      title: takenBy.issue.title,
      type: text(PROJECT_TYPES[takenBy.type].label),
      branch: takenBy.branch,
    });
  }
  if (dependencies.system.fileExists(newWorktreePath)) {
    const existingBranch = (await dependencies.worktrees.fetchWorktreeBranch(newWorktreePath)) ?? branch;
    throw new UserFacingError('errors.git.worktreeExists', { folder: newWorktreePath, branch: existingBranch });
  }

  const oldRepository = findProjectRepository(settings, project);
  await checkQueuedPaths(dependencies.opencode, project);
  const oldWorktreePath = project.worktreePath;
  const oldBranch = project.branch;
  const hadBranchBefore = await dependencies.worktrees.branchExists({ repoPath: targetRepository.path, branch });

  let worktreeCreated = false;
  let movedSessionId: string | null = null;
  let watcherUnwatched = false;
  let projectUpdated = false;
  let runningTaskIds: string[] = [];
  let updatedProject: Project;

  try {
    await dependencies.worktrees.createWorktree({
      repoPath: targetRepository.path,
      worktreePath: newWorktreePath,
      branch,
      baseBranch: targetRepository.baseBranch,
    });
    worktreeCreated = true;

    await dependencies.worktrees.excludeDevaimDirectory(newWorktreePath);
    if (targetRepository.setupCommand.trim() !== '') {
      await dependencies.runSetupCommand({ command: targetRepository.setupCommand, cwd: newWorktreePath });
    }
    dependencies.devaimFiles.copyDirectory(oldWorktreePath, newWorktreePath);
    const nextProject: Project = {
      ...project,
      repositoryId: targetRepository.id,
      branch,
      worktreePath: newWorktreePath,
      status: 'ready',
    };
    dependencies.writeBrief(nextProject);

    const [stoppedTasks] = await Promise.all([dependencies.stopRunningTasks(projectId), stopProjectPrograms(dependencies, [projectId])]);
    runningTaskIds = stoppedTasks;
    // Closing waits for an agent still starting. Its session and inbox can both be new since setup began.
    const current = dependencies.projects.fetch(projectId);
    if (current.agentSessionId) {
      await checkQueuedPaths(dependencies.opencode, current);
      await dependencies.opencode.moveSession(current.agentSessionId, newWorktreePath);
      movedSessionId = current.agentSessionId;
    }

    dependencies.devaimWatcher.unwatch(project.id);
    watcherUnwatched = true;
    updatedProject = dependencies.projects.update(project.id, {
      repositoryId: targetRepository.id,
      branch,
      worktreePath: newWorktreePath,
      status: 'ready',
    });
    projectUpdated = true;
    dependencies.devaimWatcher.watch(updatedProject);
    if (runningTaskIds.length > 0) dependencies.restartTasks(runningTaskIds);
  } catch (error) {
    if (projectUpdated) {
      dependencies.projects.update(project.id, {
        repositoryId: project.repositoryId,
        branch: project.branch,
        worktreePath: project.worktreePath,
        status: project.status,
      });
    }
    if (movedSessionId) {
      await dependencies.opencode.moveSession(movedSessionId, oldWorktreePath).catch(() => {});
    }
    if (watcherUnwatched) {
      dependencies.devaimWatcher.unwatch(project.id);
      dependencies.devaimWatcher.watch(project);
    }
    if (worktreeCreated) {
      await dependencies.worktrees
        .deleteWorktree({ repoPath: targetRepository.path, worktreePath: newWorktreePath, isForced: true })
        .catch(() => {});
      if (!hadBranchBefore) {
        await dependencies.worktrees.deleteBranch({ repoPath: targetRepository.path, branch }).catch(() => {});
      }
    }
    if (runningTaskIds.length > 0) dependencies.restartTasks(runningTaskIds);
    throw error;
  }

  const cleanup = await offerOldWorktreeCleanup(dependencies, {
    repoPath: oldRepository.path,
    worktreePath: oldWorktreePath,
    branch: oldBranch,
  });
  const extrasCleanup = await offerExtraBranchesCleanup(dependencies, updatedProject);
  const deletedSet = new Set(extrasCleanup.deletedPaths.map(normalizePath));
  const newPrimaryKey = normalizePath(updatedProject.worktreePath);
  const cleanedBranches = (updatedProject.branches ?? [])
    .filter((entry) => {
      const key = normalizePath(entry.worktreePath);
      return key !== newPrimaryKey && !deletedSet.has(key);
    })
    .map((entry) => ({ ...entry, isAgentActive: false }));
  if (extrasCleanup.deletedPaths.length > 0) {
    let branchesContent = dependencies.devaimFiles.read(updatedProject, BRANCHES_FILE);
    for (const deletedPath of extrasCleanup.deletedPaths) {
      const nextContent = removeBranchFromFileContent(branchesContent, deletedPath, updatedProject.worktreePath);
      if (nextContent !== null) branchesContent = nextContent;
    }
    if (branchesContent !== null) dependencies.devaimFiles.write(updatedProject, BRANCHES_FILE, branchesContent);
  }
  updatedProject = dependencies.projects.update(updatedProject.id, { branches: cleanedBranches });
  return {
    project: updatedProject,
    cleanup,
    ...(extrasCleanup.keptReasons.length > 0 && { keptExtraReasons: extrasCleanup.keptReasons }),
  };
}

async function offerOldWorktreeCleanup(
  dependencies: Pick<MoveProjectDependencies, 'worktrees' | 'confirmation'>,
  target: { repoPath: string; worktreePath: string; branch: string },
): Promise<OldWorktreeCleanup> {
  try {
    const safety = await evaluateWorktreeSafety(dependencies.worktrees, target);
    if (!safety.isSafe) {
      return { status: 'kept-unsafe', worktreePath: target.worktreePath, branch: target.branch, reason: safety.reason };
    }
    const isConfirmed = await dependencies.confirmation.confirm({
      message: text('projects.moveProject.deleteOldConfirm', { branch: target.branch }),
      details: [text('projects.moveProject.deleteOldDetails', { folder: target.worktreePath, branch: target.branch })],
      confirmLabel: text('projects.moveProject.deleteOld'),
    });
    if (!isConfirmed) {
      return { status: 'kept-by-user', worktreePath: target.worktreePath, branch: target.branch, reason: null };
    }
    await dependencies.worktrees.deleteWorktree({ repoPath: target.repoPath, worktreePath: target.worktreePath, isForced: false });
    await dependencies.worktrees.deleteBranch({ repoPath: target.repoPath, branch: target.branch });
    return { status: 'deleted', worktreePath: target.worktreePath, branch: target.branch, reason: null };
  } catch (error) {
    return {
      status: 'kept-unsafe',
      worktreePath: target.worktreePath,
      branch: target.branch,
      reason: text('projects.moveProject.keptDeleteFailed', { error: describeError(error) }),
    };
  }
}
