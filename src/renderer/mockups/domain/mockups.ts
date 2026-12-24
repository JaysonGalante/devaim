import type { FigmaFrame, FigmaLink } from '#shared/contract';

// The frames of a page of a Figma file.
export interface MockupPage {
  readonly name: string;
  readonly frames: readonly FigmaFrame[];
}

// The name of a link, which no other link of the project has: Figma gives the name of a file only once it is read.
export function nameLink({ fileKey, nodeId }: FigmaLink): string {
  return nodeId ? `${fileKey} · ${nodeId}` : fileKey;
}

export function groupByPage(frames: readonly FigmaFrame[]): MockupPage[] {
  return [...Map.groupBy(frames, ({ pageName }) => pageName)].map(([name, pageFrames]) => ({ name, frames: pageFrames }));
}
