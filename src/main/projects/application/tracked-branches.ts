import path from 'node:path';
import { AGENT_EVENT_FILE, AGENT_LOCATION_FILE, isMainAgentEvent, parseAgentEvent } from '#main/agents/domain/agent-event.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository, findRepositoryById } from '#main/settings/domain/repositories.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { DevaimEvents, DevaimFileChange, Project, Repository, TrackedBranch } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, type TranslatableText, rawText, text } from '#shared/i18n/text.ts';
import {
  BRANCHES_FILE,
  markActiveWorktree,
  mergeTrackedBranches,
  normalizePath,
  parseBranchesFile,
  removeBranchFromFileContent,
} from '../domain/tracked-branches.ts';
import type { DevaimFileStore, ProjectRepository, WorktreeGateway } from './ports.ts';
import { type WorktreeSafetyGateway, evaluateWorktreeSafety } from './worktree-safety.ts';

export interface TrackedBranchesDependencies {
  settings: SettingsStore;
  projects: ProjectRepository;
  devaimFiles: DevaimFileStore;
  worktrees: WorktreeGateway;
  system?: Pick<SystemGateway, 'fileExists' | 'realPath'>;
  notify<Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]): void;
}

export type ExtraBranchCleanupWorktreeGateway = Pick<WorktreeGateway, 'deleteWorktree' | 'deleteBranch' | 'inspectWorktree'> &
  Partial<WorktreeSafetyGateway>;

export async function handleDevaimFileTrackedBranches(dependencies: TrackedBranchesDependencies, change: DevaimFileChange): Promise<void> {
  if (!dependencies.projects.has(change.projectId)) return;
  if (change.fileName === BRANCHES_FILE) {
    await syncTrackedBranchesFromFile(dependencies, change.projectId, change.content);
    return;
  }
  if (change.fileName === AGENT_LOCATION_FILE || change.fileName === AGENT_EVENT_FILE) {
    const project = dependencies.projects.fetch(change.projectId);
    const event = parseAgentEvent(change.content);
    if (event?.type === 'moved' && event.directory && isMainAgentEvent(event, project.agentSessionId)) {
      await handleAgentSessionMoved(dependencies, change.projectId, event.directory);
    }
  }
}

export async function syncTrackedBranchesFromFile(
  dependencies: TrackedBranchesDependencies,
  projectId: string,
  content: string | null,
): Promise<Project | null> {
  if (!dependencies.projects.has(projectId)) return null;
  const initialProject = dependencies.projects.fetch(projectId);
  const parsed = parseBranchesFile(content, initialProject.worktreePath);
  if (parsed.length === 0) return initialProject;
  const settings = dependencies.settings.fetch();
  const fallbackRepoId = findProjectRepository(settings, initialProject).id;

  const incoming: TrackedBranch[] = [];
  for (const entry of parsed) {
    let repoPath = entry.repositoryPath ?? null;
    if (!repoPath) {
      const inspected = await dependencies.worktrees.inspectWorktree?.(entry.worktreePath);
      repoPath = inspected?.repoPath ?? null;
    }
    const matchedRepo = repoPath ? findMatchingRepository(settings.repositories, repoPath, dependencies.system) : undefined;
    incoming.push({
      branch: entry.branch,
      worktreePath: entry.worktreePath,
      repositoryId: matchedRepo?.id ?? fallbackRepoId,
    });
  }

  if (!dependencies.projects.has(projectId)) return null;
  const latestProject = dependencies.projects.fetch(projectId);
  const nextBranches = mergeTrackedBranches(latestProject.branches ?? [], incoming, latestProject.worktreePath);
  const updated = dependencies.projects.update(latestProject.id, { branches: nextBranches });
  dependencies.notify('projectUpdated', updated);
  return updated;
}

export async function handleAgentSessionMoved(
  dependencies: TrackedBranchesDependencies,
  projectId: string,
  directory: string,
): Promise<Project | null> {
  if (!dependencies.projects.has(projectId)) return null;
  const inspected = await dependencies.worktrees.inspectWorktree?.(directory);
  if (!inspected) return null;
  if (!dependencies.projects.has(projectId)) return null;
  const latestProject = dependencies.projects.fetch(projectId);
  const settings = dependencies.settings.fetch();
  const matchedRepo = findMatchingRepository(settings.repositories, inspected.repoPath, dependencies.system);
  const repositoryId = matchedRepo?.id ?? findProjectRepository(settings, latestProject).id;
  const nextBranches = markActiveWorktree(
    latestProject.branches ?? [],
    { branch: inspected.branch, worktreePath: directory, repositoryId, isAgentActive: true },
    latestProject.worktreePath,
  );
  const updated = dependencies.projects.update(latestProject.id, { branches: nextBranches });
  dependencies.notify('projectUpdated', updated);
  return updated;
}

export function removeTrackedBranch(dependencies: TrackedBranchesDependencies, projectId: string, worktreePath: string): Project {
  const project = dependencies.projects.fetch(projectId);
  const targetKey = normalizePath(worktreePath);
  const nextBranches = (project.branches ?? []).filter((entry) => normalizePath(entry.worktreePath) !== targetKey);
  const currentFile = dependencies.devaimFiles.read(project, BRANCHES_FILE);
  const updatedFile = removeBranchFromFileContent(currentFile, worktreePath, project.worktreePath);
  if (updatedFile !== null) dependencies.devaimFiles.write(project, BRANCHES_FILE, updatedFile);
  const updated = dependencies.projects.update(project.id, { branches: nextBranches });
  dependencies.notify('projectUpdated', updated);
  return updated;
}

export async function offerExtraBranchesCleanup(
  dependencies: {
    settings: SettingsStore;
    projects?: Pick<ProjectRepository, 'fetchAll'>;
    worktrees: ExtraBranchCleanupWorktreeGateway;
    system: Pick<SystemGateway, 'fileExists' | 'realPath'>;
    confirmation: Confirmation;
  },
  project: Project,
): Promise<{ deletedPaths: string[]; keptReasons: TranslatableText[] }> {
  const settings = dependencies.settings.fetch();
  const primaryKey = canonicalPath(project.worktreePath, dependencies.system);
  const extras = (project.branches ?? []).filter(
    (entry) => canonicalPath(entry.worktreePath, dependencies.system) !== primaryKey && dependencies.system.fileExists(entry.worktreePath),
  );
  if (extras.length === 0) return { deletedPaths: [], keptReasons: [] };

  const repoRootPaths = new Set(settings.repositories.map((repository) => canonicalPath(repository.path, dependencies.system)));
  const otherProjectPaths = new Set(
    (dependencies.projects?.fetchAll() ?? [])
      .filter((candidate) => candidate.id !== project.id)
      .map((candidate) => canonicalPath(candidate.worktreePath, dependencies.system)),
  );

  const protectedPaths = [primaryKey, ...repoRootPaths, ...otherProjectPaths];

  const safeTargets: Array<{ repoPath: string; worktreePath: string; branch: string; isUntracked: false }> = [];
  const untrackedTargets: Array<{ repoPath: string; worktreePath: string; branch: string; isUntracked: true }> = [];
  const keptReasons: TranslatableText[] = [];

  for (const extra of extras) {
    const extraKey = canonicalPath(extra.worktreePath, dependencies.system);
    if (
      repoRootPaths.has(extraKey) ||
      otherProjectPaths.has(extraKey) ||
      protectedPaths.some((protectedPath) => isInsideDirectory(protectedPath, extraKey))
    ) {
      keptReasons.push(text('projects.branches.keptProtected', { branch: extra.branch }));
      continue;
    }
    const inspected = await dependencies.worktrees.inspectWorktree?.(extra.worktreePath).catch(() => null);
    if (!inspected) {
      const candidateRepo = findRepositoryById(settings, extra.repositoryId);
      if (!candidateRepo) {
        keptReasons.push(text('projects.branches.keptUnverified', { branch: extra.branch }));
        continue;
      }
      if (extra.branch === candidateRepo.baseBranch) {
        keptReasons.push(text('projects.branches.keptProtected', { branch: extra.branch }));
        continue;
      }
      const isInsideWorktreeDir = isInsideDirectory(extraKey, canonicalPath(candidateRepo.worktreeDir, dependencies.system));
      const state = isInsideWorktreeDir
        ? await dependencies.worktrees
            .fetchWorktreeState?.({ repoPath: candidateRepo.path, worktreePath: extra.worktreePath })
            .catch(() => null)
        : null;
      if (state?.kind === 'not-a-worktree') {
        untrackedTargets.push({
          repoPath: candidateRepo.path,
          worktreePath: extra.worktreePath,
          branch: extra.branch,
          isUntracked: true,
        });
      } else {
        keptReasons.push(text('projects.branches.keptUnverified', { branch: extra.branch }));
      }
      continue;
    }
    const matchedRepo = findMatchingRepository(settings.repositories, inspected.repoPath, dependencies.system);
    if (!matchedRepo || inspected.branch === matchedRepo.baseBranch || extra.branch === matchedRepo.baseBranch) {
      keptReasons.push(text('projects.branches.keptProtected', { branch: extra.branch }));
      continue;
    }
    if (
      !dependencies.worktrees.fetchUncommittedFiles ||
      !dependencies.worktrees.fetchWorktreeLock ||
      !dependencies.worktrees.countUnpushedCommits ||
      !dependencies.worktrees.fetchWorktreeBranch
    ) {
      keptReasons.push(text('projects.branches.keptUnverified', { branch: extra.branch }));
      continue;
    }
    const worktreeState = await dependencies.worktrees
      .fetchWorktreeState?.({ repoPath: matchedRepo.path, worktreePath: extra.worktreePath })
      .catch(() => null);
    if (
      worktreeState?.kind === 'not-a-worktree' &&
      isInsideDirectory(extraKey, canonicalPath(matchedRepo.worktreeDir, dependencies.system))
    ) {
      untrackedTargets.push({
        repoPath: matchedRepo.path,
        worktreePath: extra.worktreePath,
        branch: inspected.branch,
        isUntracked: true,
      });
      continue;
    }
    try {
      const safety = await evaluateWorktreeSafety(
        {
          fetchUncommittedFiles: dependencies.worktrees.fetchUncommittedFiles,
          fetchWorktreeLock: dependencies.worktrees.fetchWorktreeLock,
          countUnpushedCommits: dependencies.worktrees.countUnpushedCommits,
          fetchWorktreeBranch: dependencies.worktrees.fetchWorktreeBranch,
          fetchWorktreeState: dependencies.worktrees.fetchWorktreeState,
        },
        { repoPath: matchedRepo.path, worktreePath: extra.worktreePath, branch: inspected.branch },
      );
      if (safety.isSafe) {
        safeTargets.push({ repoPath: matchedRepo.path, worktreePath: extra.worktreePath, branch: inspected.branch, isUntracked: false });
      } else if (safety.cause) {
        keptReasons.push(text('projects.branches.keptWithReason', { branch: inspected.branch, reason: safety.cause }));
      }
    } catch {
      keptReasons.push(text('projects.branches.keptUnverified', { branch: extra.branch }));
    }
  }

  const allTargets = [...safeTargets, ...untrackedTargets];
  if (allTargets.length === 0) return { deletedPaths: [], keptReasons };

  const isConfirmed = await dependencies.confirmation.confirm(
    buildExtraBranchesConfirmation({ safeTargets, untrackedTargets, keptReasons }),
  );
  if (!isConfirmed) return { deletedPaths: [], keptReasons };

  const deletedPaths: string[] = [];
  for (const target of allTargets) {
    try {
      await dependencies.worktrees.deleteWorktree({
        repoPath: target.repoPath,
        worktreePath: target.worktreePath,
        isForced: target.isUntracked,
      });
      deletedPaths.push(target.worktreePath);
      if (!target.isUntracked) {
        await dependencies.worktrees.deleteBranch?.({ repoPath: target.repoPath, branch: target.branch });
      } else if (dependencies.worktrees.countUnpushedCommits) {
        const unpushed = await dependencies.worktrees.countUnpushedCommits({ repoPath: target.repoPath, branch: target.branch });
        if (unpushed === 0) await dependencies.worktrees.deleteBranch?.({ repoPath: target.repoPath, branch: target.branch });
      }
    } catch (error) {
      keptReasons.push(text('projects.branches.keptDeleteFailed', { branch: target.branch, error: describeError(error) }));
    }
  }
  return { deletedPaths, keptReasons };
}

function buildExtraBranchesConfirmation({
  safeTargets,
  untrackedTargets,
  keptReasons,
}: {
  safeTargets: Array<{ worktreePath: string; branch: string }>;
  untrackedTargets: Array<{ worktreePath: string; branch: string }>;
  keptReasons: TranslatableText[];
}) {
  const formatList = (targets: Array<{ worktreePath: string; branch: string }>) =>
    targets.map((target) => `${target.branch} (${target.worktreePath})`).join('\n');
  const untrackedDetailsHeader =
    untrackedTargets.length === 1
      ? text('projects.branches.deleteUntrackedExtraDetails')
      : text('projects.branches.deleteUntrackedExtrasDetails');

  if (safeTargets.length === 0) {
    return {
      message:
        untrackedTargets.length === 1
          ? text('projects.branches.deleteUntrackedExtrasConfirmOne')
          : text('projects.branches.deleteUntrackedExtrasConfirmMany', { count: untrackedTargets.length }),
      details: [untrackedDetailsHeader, rawText(formatList(untrackedTargets)), ...keptReasons],
      confirmLabel:
        untrackedTargets.length === 1 ? text('projects.branches.deleteUntrackedExtra') : text('projects.branches.deleteUntrackedExtras'),
    };
  }

  const totalCount = safeTargets.length + untrackedTargets.length;
  const details: Text[] = [
    text('projects.branches.deleteExtrasDetails'),
    rawText(formatList(safeTargets)),
    ...(untrackedTargets.length > 0 ? [untrackedDetailsHeader, rawText(formatList(untrackedTargets))] : []),
    ...keptReasons,
  ];
  return {
    message:
      totalCount === 1
        ? text('projects.branches.deleteExtrasConfirmOne')
        : text('projects.branches.deleteExtrasConfirmMany', { count: totalCount }),
    details,
    confirmLabel: text('projects.branches.deleteExtras'),
  };
}

function isInsideDirectory(targetPath: string, directoryPath: string): boolean {
  const relative = path.relative(directoryPath, targetPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function canonicalPath(filePath: string, system?: Pick<SystemGateway, 'realPath'>): string {
  return system?.realPath ? system.realPath(filePath) : normalizePath(filePath);
}

function findMatchingRepository(
  repositories: Repository[],
  repoPath: string,
  system?: Pick<SystemGateway, 'realPath'>,
): Repository | undefined {
  const target = canonicalPath(repoPath, system);
  return repositories.find((repository) => canonicalPath(repository.path, system) === target);
}
