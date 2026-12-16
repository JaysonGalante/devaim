import type { ConfluenceTree, Project } from '#shared/contract';

export interface ConfluencePage {
  id: string;
  title: string;
  url: string;
  version: number;
  storageBody: string;
  lossyElementCount: number;
}

export interface ConfluenceAttachment {
  id: string;
  title: string;
  mediaType: string;
  downloadLink: string;
}

export interface ConfluenceGateway {
  fetchPage(pageId: string): Promise<ConfluencePage>;
  fetchChildPageIds(pageId: string): Promise<string[]>;
  fetchPageAttachments(pageId: string): Promise<ConfluenceAttachment[]>;
  downloadAttachment(downloadLink: string): Promise<Buffer>;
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

export interface MirrorMediaFile {
  pageId: string;
  fileName: string;
  content: Buffer;
}

export interface ConfluenceMirror {
  readTree(project: Project): ConfluenceTree | null;
  readPage(project: Project, pageId: string): string | null;
  readSyncedPage(project: Project, pageId: string): string | null;
  writePage(project: Project, pageId: string, content: string): void;
  writeSyncedPage(project: Project, pageId: string, content: string): void;
  writeTree(project: Project, tree: ConfluenceTree): void;
  replaceMirror(
    project: Project,
    mirror: {
      tree: ConfluenceTree;
      index: string;
      pages: MirrorPage[];
      media?: MirrorMediaFile[];
      preserveMediaPageIds?: string[];
    },
  ): void;
}
