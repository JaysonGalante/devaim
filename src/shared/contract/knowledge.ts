export type PageLocalState = 'synced' | 'changed' | 'conflict';

export interface PageNode {
  id: string;
  title: string;
  url: string;
  version: number;
  baseVersion: number;
  lossyElementCount: number;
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
