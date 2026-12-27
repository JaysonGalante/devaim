import type { TaskProcessRunner, TaskRepository } from '#main/scheduling/application/scheduled-tasks.ts';
import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import type { OpenConversations } from '#main/conversations/application/open-conversations.ts';
import type { TerminalSessions } from '#main/terminals/application/ports.ts';
import type { Project, ProjectFolder } from '#shared/contract';

export type ProjectRepository = Collection<Project>;

export type FolderRepository = Collection<ProjectFolder>;

export interface DevaimFileStore {
  buildPath(project: Project, relativePath: string): string;
  read(project: Project, relativePath: string): string | null;
  exists(project: Project, relativePath: string): boolean;
  write(project: Project, relativePath: string, content: string): void;
  writeBinary(project: Project, relativePath: string, content: Uint8Array): void;
  // Fails when something has this name already, even a link that leads elsewhere.
  createBinary(project: Project, relativePath: string, content: Uint8Array): void;
  delete(project: Project, relativePath: string): void;
  deleteDirectory(project: Project, relativePath: string): void;
  copyDirectory(fromWorktreePath: string, toWorktreePath: string): void;
}

export interface DevaimFileWatcher {
  watch(project: Project): void;
  unwatch(projectId: string): void;
  unwatchAll(): void;
}

export type WorktreeState = { kind: 'missing' } | { kind: 'worktree'; uncommittedFiles: string[] } | { kind: 'not-a-worktree' };

export interface WorktreeGateway {
  createWorktree(request: { repoPath: string; worktreePath: string; branch: string; baseBranch: string }): Promise<void>;
  excludeDevaimDirectory(worktreePath: string): Promise<void>;
  fetchUncommittedFiles(worktreePath: string): Promise<string[]>;
  fetchWorktreeState(request: { repoPath: string; worktreePath: string }): Promise<WorktreeState>;
  deleteWorktree(request: { repoPath: string; worktreePath: string; isForced: boolean }): Promise<void>;
  fetchWorktreeLock(request: { repoPath: string; worktreePath: string }): Promise<{ reason: string } | null>;
  branchExists?(request: { repoPath: string; branch: string }): Promise<boolean>;
  deleteBranch?(request: { repoPath: string; branch: string }): Promise<void>;
  countUnpushedCommits?(request: { repoPath: string; worktreePath?: string; branch: string }): Promise<number>;
  fetchWorktreeBranch?(worktreePath: string): Promise<string | null>;
  inspectWorktree?(worktreePath: string): Promise<{ branch: string; repoPath: string } | null>;
}

export type ProjectTerminals = Pick<TerminalSessions, 'stopWithPrefix'>;

export type ProjectConversations = Pick<OpenConversations, 'close'>;

export type ProjectTasks = Pick<TaskRepository, 'fetchAll'>;

export type ProjectTaskProcesses = Pick<TaskProcessRunner, 'stop'>;
