import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { FoundProjectMedia, MediaContent } from '#main/conversations/application/ports.ts';
import { type MediaAddress, parseMediaUrl } from '#shared/media-address.ts';

const RANGE = /^bytes=(\d*)-(\d*)$/;
const COMMON_HEADERS = {
  'Accept-Ranges': 'bytes',
  // The type is the one that devaim found, and a drawing runs nothing.
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
};

interface ByteRange {
  start: number;
  // The last byte, included.
  end: number;
}

// Answers the window that loads a picture, a video or a sound. A player asks for the parts of a file as the user moves in it.
export async function answerMediaRequest(
  { url, headers }: Pick<Request, 'url' | 'headers'>,
  openMedia: (address: MediaAddress) => Promise<MediaContent | FoundProjectMedia | null>,
): Promise<Response> {
  const address = parseMediaUrl(url);
  const media = address && (await openMedia(address));
  if (!media) return new Response(null, { status: 404 });
  const size = 'content' in media ? media.content.length : media.size;
  const asked = headers.get('Range');
  const range = asked === null ? { start: 0, end: size - 1 } : readRange(asked, size);
  if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(size === 0 ? null : readPart(media, range), {
    status: asked === null ? 200 : 206,
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': media.mimeType,
      'Content-Length': String(range.end - range.start + 1),
      ...(asked !== null && { 'Content-Range': `bytes ${range.start}-${range.end}/${size}` }),
    },
  });
}

function readPart(media: MediaContent | FoundProjectMedia, { start, end }: ByteRange): BodyInit {
  if ('content' in media) return new Uint8Array(media.content.subarray(start, end + 1));
  return Readable.toWeb(fs.createReadStream(media.filePath, { start, end })) as ReadableStream<Uint8Array<ArrayBuffer>>;
}

// Null for a part that the file does not have. "bytes=-500" is the last 500 ones.
function readRange(asked: string, size: number): ByteRange | null {
  const [, first = '', last = ''] = RANGE.exec(asked) ?? [];
  if (first === '' && last === '') return null;
  const start = first === '' ? Math.max(0, size - Number(last)) : Number(first);
  const end = first === '' || last === '' ? size - 1 : Math.min(Number(last), size - 1);
  return start <= end ? { start, end } : null;
}
