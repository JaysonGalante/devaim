import path from 'node:path';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { DEFAULT_REPOSITORY_ID, findRepositoryById } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { Project, QuickPromptContext, QuickPromptContextChoice, Repository } from '#shared/contract';
import { UnreachableCaseError, UserFacingError } from '#shared/errors.ts';
import type { PromptFileSource } from '../domain/prompt-files.ts';

interface ContextDependencies {
  projects: Pick<ProjectRepository, 'has' | 'fetch'>;
  settings: Pick<SettingsStore, 'fetch'>;
  system: Pick<SystemGateway, 'fileExists'>;
  files: {
    resolveBase(repository: Repository, isFetching: boolean): Promise<string>;
    hasCommit(directory: string, commit: string): Promise<boolean>;
  };
}

export interface PromptTurnContext {
  files: PromptFileSource | null;
  project: Project | null;
  label: string | null;
}

// Keep the full path in the user's permission and citation, out of the label sent to the model.
export function describePromptSource(context: PromptTurnContext | undefined): string | null {
  return context?.files ? `${context.label} · ${context.files.directory}` : null;
}

export const NO_PROMPT_CONTEXT = { kind: 'none' } as const;

export async function choosePromptContext(
  dependencies: ContextDependencies,
  choice: QuickPromptContextChoice,
): Promise<QuickPromptContext> {
  switch (choice.kind) {
    case 'none':
      return NO_PROMPT_CONTEXT;
    case 'project':
      return chooseProjectContext(dependencies, choice.projectId);
    case 'repository': {
      const repository = requireRepository(dependencies, choice.repositoryId);
      const commit = await dependencies.files.resolveBase(repository, choice.fetch);
      return {
        kind: 'repository',
        repositoryId: repository.id,
        label: path.basename(repository.path),
        branch: repository.baseBranch,
        commit,
      };
    }
    default:
      throw new UnreachableCaseError(choice);
  }
}

export function chooseProjectContext(dependencies: ContextDependencies, projectId: string): QuickPromptContext {
  const project = requireProject(dependencies, projectId);
  return describeProjectContext(project);
}

export function describeProjectContext({ id, issue }: Project): QuickPromptContext {
  return { kind: 'project', projectId: id, label: issue.title };
}

export function isPromptContextAvailable(dependencies: ContextDependencies, context: QuickPromptContext): boolean {
  const { projects, system } = dependencies;
  switch (context.kind) {
    case 'none':
      return true;
    case 'project':
      return projects.has(context.projectId) && system.fileExists(projects.fetch(context.projectId).worktreePath);
    case 'repository': {
      const repository = findPromptRepository(dependencies, context);
      return !!repository && system.fileExists(repository.path);
    }
    default:
      throw new UnreachableCaseError(context);
  }
}

export async function openPromptContext(dependencies: ContextDependencies, context: QuickPromptContext): Promise<PromptTurnContext> {
  switch (context.kind) {
    case 'none':
      return { files: null, project: null, label: null };
    case 'project': {
      const project = requireProject(dependencies, context.projectId);
      return { files: { kind: 'worktree', directory: project.worktreePath }, project, label: project.branch };
    }
    case 'repository': {
      const repository = requireRepository(dependencies, context.repositoryId);
      if (!(await dependencies.files.hasCommit(repository.path, context.commit))) {
        throw new UserFacingError('errors.quickPrompts.contextUnavailable');
      }
      return {
        files: { kind: 'commit', directory: repository.path, commit: context.commit },
        project: null,
        label: `${context.label} · origin/${context.branch} · ${context.commit.slice(0, 7)}`,
      };
    }
    default:
      throw new UnreachableCaseError(context);
  }
}

export function findPromptRepository(
  { projects, settings }: Pick<ContextDependencies, 'projects' | 'settings'>,
  context: QuickPromptContext,
): Repository | undefined {
  const current = settings.fetch();
  if (context.kind === 'repository') return findRepositoryById(current, context.repositoryId);
  if (context.kind === 'project' && projects.has(context.projectId)) {
    const project = projects.fetch(context.projectId);
    return findRepositoryById(current, project.repositoryId ?? DEFAULT_REPOSITORY_ID);
  }
}

function requireProject({ projects, system }: ContextDependencies, id: string): Project {
  if (!projects.has(id)) throw new UserFacingError('errors.quickPrompts.contextUnavailable');
  const project = projects.fetch(id);
  if (!system.fileExists(project.worktreePath)) throw new UserFacingError('errors.quickPrompts.contextUnavailable');
  return project;
}

function requireRepository({ settings, system }: ContextDependencies, id: string): Repository {
  const repository = findRepositoryById(settings.fetch(), id);
  if (!repository || !system.fileExists(repository.path)) throw new UserFacingError('errors.quickPrompts.contextUnavailable');
  return repository;
}
