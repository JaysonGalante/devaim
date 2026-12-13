import type { Project, ProjectFolder } from '../../../shared/contract/projects.ts';
import type { Collection } from '../../shared/infrastructure/json-collection.ts';
import type { TerminalSessions } from '../../terminals/application/ports.ts';

export type ProjectRepository = Collection<Project>;

export type FolderRepository = Collection<ProjectFolder>;

export interface DevaimFileStore {
  buildPath(project: Project, relativePath: string): string;
  read(project: Project, relativePath: string): string | null;
  write(project: Project, relativePath: string, content: string): void;
}

export interface DevaimFileWatcher {
  watch(project: Project): void;
  unwatch(projectId: string): void;
  unwatchAll(): void;
}

export interface WorktreeGateway {
  createWorktree(request: { repoPath: string; worktreePath: string; branch: string; baseBranch: string }): Promise<void>;
  excludeDevaimDirectory(worktreePath: string): Promise<void>;
  fetchUncommittedFiles(worktreePath: string): Promise<string[]>;
  deleteWorktree(request: { repoPath: string; worktreePath: string; isForced: boolean }): Promise<void>;
}

export type ProjectTerminals = Pick<TerminalSessions, 'stopWithPrefix'>;
