import type { Project } from '#shared/contract';

export interface GithubPublisher {
  isInstalled(): boolean;
  ensureBranch(request: { repo: string; branch: string }): Promise<void>;
  hasFile(request: { repo: string; branch: string; path: string }): Promise<boolean>;
  uploadFile(request: { repo: string; branch: string; path: string; content: Buffer; message: string }): Promise<void>;
  createIssueComment(request: { repo: string; issueNumber: number; body: string }): Promise<{ id: number; url: string }>;
  updateIssueComment(request: { repo: string; commentId: number; body: string }): Promise<'updated' | 'not-found'>;
}

export interface ReportImageFiles {
  read(project: Project, imagePath: string): Buffer | null;
  exists(project: Project, imagePath: string): boolean;
  write(project: Project, imagePath: string, content: Uint8Array): void;
}
