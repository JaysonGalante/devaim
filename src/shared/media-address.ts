import type { ProjectMedia } from './contract/index.ts';

// The scheme of the addresses that the main process answers with a picture, a video or a sound.
export const MEDIA_SCHEME = 'devaim-media';

export type MediaAddress =
  // A file that the conversation of the project holds.
  | { source: 'conversation'; projectId: string; mediaId: string }
  // A file of the folder of the project. Its path starts from there.
  | { source: 'project'; projectId: string; path: string };

export function buildConversationMediaUrl(projectId: string, mediaId: string): string {
  return buildUrl('conversation', projectId, mediaId);
}

// The version has the window load the file again once it changed.
export function buildProjectMediaUrl(projectId: string, { path, version }: Pick<ProjectMedia, 'path' | 'version'>): string {
  return `${buildUrl('project', projectId, path)}?version=${String(version)}`;
}

export function parseMediaUrl(url: string): MediaAddress | null {
  const { protocol, host, pathname } = URL.parse(url) ?? {};
  const [, projectId, rest] = /^\/([^/]+)\/(.+)$/.exec(pathname ?? '')?.map(decode) ?? [];
  if (protocol !== `${MEDIA_SCHEME}:` || !projectId || !rest) return null;
  if (host === 'conversation') return { source: 'conversation', projectId, mediaId: rest };
  return host === 'project' ? { source: 'project', projectId, path: rest } : null;
}

function buildUrl(source: MediaAddress['source'], projectId: string, rest: string): string {
  return `${MEDIA_SCHEME}://${source}/${[projectId, ...rest.split('/')].map(encodeURIComponent).join('/')}`;
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}
