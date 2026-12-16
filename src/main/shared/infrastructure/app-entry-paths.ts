import path from 'node:path';

export type RendererEntry = { kind: 'url'; url: string } | { kind: 'file'; filePath: string };

export function buildPreloadPath(appPath: string): string {
  return path.join(appPath, 'out', 'preload', 'preload.cjs');
}

export function buildRendererEntry({
  appPath,
  isPackaged,
  rendererUrl,
}: {
  appPath: string;
  isPackaged: boolean;
  rendererUrl: string | undefined;
}): RendererEntry {
  if (!isPackaged && rendererUrl) return { kind: 'url', url: rendererUrl };
  return { kind: 'file', filePath: path.join(appPath, 'out', 'renderer', 'index.html') };
}
