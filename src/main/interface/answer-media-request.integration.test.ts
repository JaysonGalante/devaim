import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { FoundProjectMedia, MediaContent } from '#main/conversations/application/ports.ts';
import { buildProjectMediaUrl } from '#shared/media-address.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { answerMediaRequest } from './answer-media-request.ts';

const URL = buildProjectMediaUrl('project-1', { path: 'demo.mp4', version: 1 });
const TEXT = '0123456789';
const SOURCES = [
  { from: 'the conversation', open: (): MediaContent => ({ mimeType: 'video/mp4', content: Buffer.from(TEXT) }) },
  { from: 'the project', open: openFile },
];

describe('answerMediaRequest', () => {
  itParam('gives a whole file of ${value.from}, with its type', SOURCES, async ({ open }) => {
    const response = await answerMediaRequest(ask(), async () => open());

    assert.deepEqual(
      [response.status, response.headers.get('Content-Type'), response.headers.get('Content-Length'), await response.text()],
      [200, 'video/mp4', '10', TEXT],
    );
  });

  itParam(
    'gives the part ${value.range} of a file of ${value.from}',
    SOURCES.flatMap((source) => [
      { ...source, range: 'bytes=2-4', part: '234', place: 'bytes 2-4/10' },
      { ...source, range: 'bytes=7-', part: '789', place: 'bytes 7-9/10' },
      { ...source, range: 'bytes=-2', part: '89', place: 'bytes 8-9/10' },
      { ...source, range: 'bytes=8-99', part: '89', place: 'bytes 8-9/10' },
      { ...source, range: 'bytes=0-0', part: '0', place: 'bytes 0-0/10' },
    ]),
    async ({ open, range, part, place }) => {
      const response = await answerMediaRequest(ask(range), async () => open());

      assert.deepEqual(
        [response.status, response.headers.get('Content-Range'), response.headers.get('Content-Length'), await response.text()],
        [206, place, String(part.length), part],
      );
    },
  );

  itParam('refuses the part ${value}, which the file does not have', ['bytes=10-', 'bytes=5-2', 'bytes=-', 'lines=1-2'], async (range) => {
    const response = await answerMediaRequest(ask(range), async () => ({ mimeType: 'video/mp4', content: Buffer.from(TEXT) }));

    assert.deepEqual([response.status, response.headers.get('Content-Range')], [416, 'bytes */10']);
  });

  it('gives nothing for what is not there, nor for an address that is not one of devaim', async () => {
    const responses = await Promise.all([
      answerMediaRequest(ask(), async () => null),
      answerMediaRequest({ url: 'https://example.com/a.png', headers: new Headers() }, () => assert.fail('it opens nothing')),
    ]);

    assert.deepEqual(
      responses.map(({ status }) => status),
      [404, 404],
    );
  });

  it('gives an empty file', async () => {
    const response = await answerMediaRequest(ask(), async () => ({ mimeType: 'image/png', content: Buffer.alloc(0) }));

    assert.deepEqual([response.status, await response.text()], [200, '']);
  });

  it('lets a drawing run nothing', async () => {
    const response = await answerMediaRequest(ask(), async () => ({ mimeType: 'image/svg+xml', content: Buffer.from('<svg/>') }));

    assert.deepEqual(
      [response.headers.get('X-Content-Type-Options'), response.headers.get('Content-Security-Policy')],
      ['nosniff', "default-src 'none'; style-src 'unsafe-inline'; sandbox"],
    );
  });
});

function ask(range?: string): Pick<Request, 'url' | 'headers'> {
  return { url: URL, headers: new Headers(range === undefined ? {} : { Range: range }) };
}

function openFile(): FoundProjectMedia {
  const filePath = path.join(createTemporaryDirectory(), 'demo.mp4');
  fs.writeFileSync(filePath, TEXT);
  return { media: { kind: 'video', path: 'demo.mp4', version: 1 }, mimeType: 'video/mp4', filePath, size: TEXT.length };
}
