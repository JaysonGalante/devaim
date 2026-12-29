import type { ConversationMedia, MediaKind, ProjectMedia } from '#shared/contract';
import { buildConversationMediaUrl, buildProjectMediaUrl } from '#shared/media-address.ts';
import { findMediaTypeByName } from '#shared/media-types.ts';

// A picture, a video or a sound as the window shows it.
export interface ShownMedia {
  readonly id: string;
  readonly kind: MediaKind;
  // Null when nothing names it.
  readonly name: string | null;
  readonly url: string;
  // The site that it comes from, which hears of the user once they ask for it. Null for what is on this computer.
  readonly host: string | null;
}

export function showConversationMedia(projectId: string, { id, kind, name }: ConversationMedia): ShownMedia {
  return { id, kind, name, url: buildConversationMediaUrl(projectId, id), host: null };
}

export function showProjectMedia(projectId: string, media: ProjectMedia): ShownMedia {
  const { kind, path } = media;
  return { id: path, kind, name: path, url: buildProjectMediaUrl(projectId, media), host: null };
}

// The address is as the browser writes it, so all of it shows.
export function showWebMedia(url: string): ShownMedia {
  const { host = url, pathname = '' } = URL.parse(url) ?? {};
  // An address that tells no type is that of an image: the agent wrote it as one.
  return { id: url, kind: findMediaTypeByName(pathname)?.kind ?? 'image', name: url, url, host };
}
