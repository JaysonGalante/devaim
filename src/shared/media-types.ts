import type { MediaKind } from './contract/index.ts';

interface MediaType {
  kind: MediaKind;
  mimeType: string;
  // The other names that some tools give it.
  aliases?: readonly string[];
  // The ends of the names of its files.
  extensions: readonly string[];
}

// What the window can show or play. A file of another type stays a name.
const MEDIA_TYPES: readonly MediaType[] = [
  { kind: 'image', mimeType: 'image/png', extensions: ['png'] },
  { kind: 'image', mimeType: 'image/jpeg', aliases: ['image/jpg'], extensions: ['jpg', 'jpeg'] },
  { kind: 'image', mimeType: 'image/gif', extensions: ['gif'] },
  { kind: 'image', mimeType: 'image/webp', extensions: ['webp'] },
  { kind: 'image', mimeType: 'image/avif', extensions: ['avif'] },
  { kind: 'image', mimeType: 'image/bmp', extensions: ['bmp'] },
  { kind: 'image', mimeType: 'image/svg+xml', extensions: ['svg'] },
  { kind: 'video', mimeType: 'video/mp4', extensions: ['mp4', 'm4v'] },
  { kind: 'video', mimeType: 'video/webm', extensions: ['webm'] },
  { kind: 'video', mimeType: 'video/quicktime', extensions: ['mov'] },
  { kind: 'audio', mimeType: 'audio/mpeg', aliases: ['audio/mp3'], extensions: ['mp3'] },
  { kind: 'audio', mimeType: 'audio/wav', aliases: ['audio/x-wav', 'audio/wave'], extensions: ['wav'] },
  { kind: 'audio', mimeType: 'audio/ogg', extensions: ['ogg', 'oga', 'opus'] },
  { kind: 'audio', mimeType: 'audio/mp4', aliases: ['audio/x-m4a'], extensions: ['m4a'] },
  { kind: 'audio', mimeType: 'audio/aac', extensions: ['aac'] },
  { kind: 'audio', mimeType: 'audio/flac', aliases: ['audio/x-flac'], extensions: ['flac'] },
];

export function findMediaKind(mimeType: string): MediaKind | null {
  return MEDIA_TYPES.find((type) => type.mimeType === mimeType || type.aliases?.includes(mimeType))?.kind ?? null;
}

// The type of a file by its name, or of an address by its path.
export function findMediaTypeByName(name: string): Pick<MediaType, 'kind' | 'mimeType'> | null {
  const extension = /\.([a-z\d]+)$/i.exec(name)?.[1]?.toLowerCase();
  return MEDIA_TYPES.find(({ extensions }) => extension !== undefined && extensions.includes(extension)) ?? null;
}
