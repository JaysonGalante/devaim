import { readDevaimFile } from '#renderer/projects/index.ts';
import { windowData } from './window-data.ts';

type FileListener = (content: string | null) => void;

const listenersByKey = new Map<string, Set<FileListener>>();

export function startDevaimFileFeed(): void {
  windowData().projects.onDevaimFileChanged(({ projectId, fileName, content }) => {
    for (const listener of listenersByKey.get(buildKey(projectId, fileName)) ?? []) listener(content);
  });
}

export function onDevaimFileChanged(projectId: string, fileName: string, listener: FileListener): () => void {
  const key = buildKey(projectId, fileName);
  const listeners = listenersByKey.get(key) ?? new Set<FileListener>();
  listeners.add(listener);
  listenersByKey.set(key, listeners);
  return () => listeners.delete(listener);
}

export function watchDevaimFile(projectId: string, fileName: string, listener: FileListener): () => void {
  readDevaimFile(windowData(), projectId, fileName).then(listener);
  return onDevaimFileChanged(projectId, fileName, listener);
}

function buildKey(projectId: string, fileName: string): string {
  return `${projectId}/${fileName}`;
}
