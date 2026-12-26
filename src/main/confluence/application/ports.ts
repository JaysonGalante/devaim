import type { ConfluenceTree, Project } from '#shared/contract';
import type { PageImage } from '../domain/page-image.ts';

export interface ConfluencePage {
  id: string;
  title: string;
  url: string;
  version: number;
  storageBody: string;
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
  // Adds an attachment to a page, or updates the one of this id.
  uploadAttachment(upload: { pageId: string; attachmentId: string | null; title: string; content: Buffer }): Promise<void>;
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
  // The images copied from Confluence. A page with local changes has none: it keeps those that are there.
  images?: PageImageFile[];
}

export interface PageImageFile extends PageImage {
  content: Buffer;
}

export interface ConfluenceMirror {
  readTree(project: Project): ConfluenceTree | null;
  // The pages that have a copy, sorted: the editor or the agent can write one that the tree does not list.
  listPageIds(project: Project): string[];
  readPage(project: Project, pageId: string): string | null;
  readSyncedPage(project: Project, pageId: string): string | null;
  writePage(project: Project, pageId: string, content: string): void;
  writeSyncedPage(project: Project, pageId: string, content: string): void;
  writeTree(project: Project, tree: ConfluenceTree): void;
  // Null when there is no such image.
  readImage(project: Project, image: PageImage): Buffer | null;
  hashImage(project: Project, image: PageImage): string | null;
  deleteImage(project: Project, image: PageImage): void;
  replaceMirror(project: Project, mirror: { tree: ConfluenceTree; index: string; pages: MirrorPage[] }): void;
}
