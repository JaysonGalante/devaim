import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { findMediaKind, findMediaTypeByName } from './media-types.ts';

describe('findMediaTypeByName', () => {
  itParam(
    'finds ${value.expected} for ${value.name}',
    [
      { name: 'shots/home.png', expected: 'image/png' },
      { name: 'PHOTO.JPG', expected: 'image/jpeg' },
      { name: 'flow.svg', expected: 'image/svg+xml' },
      { name: 'demo.v2.mp4', expected: 'video/mp4' },
      { name: 'beep.wav', expected: 'audio/wav' },
      { name: 'count.ts', expected: undefined },
      { name: 'png', expected: undefined },
      { name: 'home.png.txt', expected: undefined },
    ],
    ({ name, expected }) => {
      const type = findMediaTypeByName(name);

      assert.equal(type?.mimeType, expected);
    },
  );
});

describe('findMediaKind', () => {
  itParam(
    'gives ${value.expected} for ${value.mimeType}',
    [
      { mimeType: 'image/png', expected: 'image' },
      { mimeType: 'video/webm', expected: 'video' },
      { mimeType: 'audio/mpeg', expected: 'audio' },
      { mimeType: 'image/jpg', expected: 'image' },
      { mimeType: 'audio/x-wav', expected: 'audio' },
      { mimeType: 'image/tiff', expected: null },
      { mimeType: 'text/html', expected: null },
    ],
    ({ mimeType, expected }) => {
      const kind = findMediaKind(mimeType);

      assert.equal(kind, expected);
    },
  );

  it('knows each type that a name can give', () => {
    const names = ['a.png', 'a.mov', 'a.flac', 'a.opus', 'a.avif'];

    const kinds = names.map((name) => findMediaKind(findMediaTypeByName(name)?.mimeType ?? ''));

    assert.deepEqual(kinds, ['image', 'video', 'audio', 'audio', 'image']);
  });
});
