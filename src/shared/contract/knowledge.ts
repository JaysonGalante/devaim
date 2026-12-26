// A page that left is no longer under the linked page. devaim keeps its copy until the user discards its local changes.
export type PageLocalState = 'synced' | 'changed' | 'conflict' | 'left';

export interface PageNode {
  id: string;
  title: string;
  // Empty when devaim no longer knows it, which only happens to a page that left.
  url: string;
  version: number;
  baseVersion: number;
  // How many elements of the page its copy lacks, such as macros.
  lossyElementCount: number;
  // The hash of each image as it was copied from Confluence, by the name of its file.
  imageHashes?: Record<string, string>;
  // Whether the last sync did not find the page under the linked one, and kept its copy for its local changes.
  hasLeft?: boolean;
  localState?: PageLocalState;
  children: PageNode[];
}

export interface ConfluenceTree {
  syncedAt: string;
  root: PageNode;
}

export type MemoryType = 'user' | 'feedback' | 'project' | 'reference';

export interface MemorySummary {
  fileName: string;
  name: string | null;
  description: string;
  type: string | null;
  modifiedAt: string;
}

export interface MemoryList {
  directory: string;
  memories: MemorySummary[];
}

export interface NewMemory {
  name: string;
  type: MemoryType;
  description: string;
  body: string;
}

export interface FigmaLink {
  fileKey: string;
  nodeId: string | null;
  url: string;
}

export interface FigmaFrame {
  id: string;
  name: string;
  pageName: string;
  width: number;
  height: number;
  imageUrl: string | null;
  url: string;
}

export interface FigmaMockups {
  fileName: string;
  frames: FigmaFrame[];
}
