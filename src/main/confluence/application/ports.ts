import type { ConfluenceTree } from '../../../shared/contract/knowledge.ts';
import type { Project } from '../../../shared/contract/projects.ts';

export interface ConfluencePage {
  id: string;
  title: string;
  url: string;
  version: number;
  storageBody: string;
  lossyElementCount: number;
}

export interface ConfluenceGateway {
  fetchPage(pageId: string): Promise<ConfluencePage>;
  fetchChildPageIds(pageId: string): Promise<string[]>;
  updatePage(update: { pageId: string; title: string; storageBody: string; version: number }): Promise<void>;
}

export interface ConfluenceCredentials {
  siteUrl: string;
  email: string;
  apiToken: string | null;
}

export interface MirrorPage {
  id: string;
  content: string;
  syncedContent: string;
}

export interface ConfluenceMirror {
  readTree(project: Project): ConfluenceTree | null;
  readPage(project: Project, pageId: string): string | null;
  readSyncedPage(project: Project, pageId: string): string | null;
  writePage(project: Project, pageId: string, content: string): void;
  writeSyncedPage(project: Project, pageId: string, content: string): void;
  writeTree(project: Project, tree: ConfluenceTree): void;
  replaceMirror(project: Project, mirror: { tree: ConfluenceTree; index: string; pages: MirrorPage[] }): void;
}
