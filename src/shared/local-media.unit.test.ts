import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { resolveLocalImagePath, resolveLocalImageUrl } from './local-media.ts';

describe('resolveLocalImageUrl', () => {
  itParam(
    'gives ${value.expectedUrl} for ${value.reference}: ${value.reason}',
    [
      {
        reference: 'shots/row limit.png#top',
        expectedUrl: 'file:///work/a%20b/.devaim/shots/row%20limit.png',
        reason: 'a file of the folder',
      },
      { reference: 'https://example.com/a.png?v=2', expectedUrl: 'https://example.com/a.png?v=2', reason: 'an image of the web' },
      { reference: 'data:image/png;base64,AAAA', expectedUrl: 'data:image/png;base64,AAAA', reason: 'an image in the document' },
      { reference: '../secret.png', expectedUrl: null, reason: 'a file out of the folder' },
      { reference: 'blob:file:///1234', expectedUrl: null, reason: 'an image that the window no longer holds' },
    ],
    ({ reference, expectedUrl }) => {
      assert.equal(resolveLocalImageUrl('/work/a b/.devaim/', reference), expectedUrl);
    },
  );
});

describe('resolveLocalImagePath', () => {
  itParam(
    'resolves ${value.reference} under base "${value.baseSubpath}" to ${value.expectedPath}',
    [
      { reference: 'issue-media/shot.png', baseSubpath: '', expectedPath: 'issue-media/shot.png' },
      { reference: './issue-media/diagram.svg', baseSubpath: '', expectedPath: 'issue-media/diagram.svg' },
      {
        reference: '../media/100/screen%201.webp?v=2#top',
        baseSubpath: 'confluence/pages',
        expectedPath: 'confluence/media/100/screen 1.webp',
      },
      { reference: '<issue-media/card photo.avif>', baseSubpath: '', expectedPath: 'issue-media/card photo.avif' },
    ],
    ({ reference, baseSubpath, expectedPath }) => {
      assert.equal(resolveLocalImagePath(reference, { baseSubpath }), expectedPath);
    },
  );

  itParam(
    'rejects ${value.reference} under base "${value.baseSubpath}": ${value.reason}',
    [
      { reference: '../outside.png', baseSubpath: '', reason: 'escapes root' },
      { reference: '../../../outside.png', baseSubpath: 'confluence/pages', reason: 'escapes root from nested base' },
      { reference: '/etc/shot.png', baseSubpath: '', reason: 'absolute path' },
      { reference: 'https://example.com/shot.png', baseSubpath: '', reason: 'web URL' },
      { reference: 'file:///tmp/shot.png', baseSubpath: '', reason: 'file URL' },
      { reference: '..%5Cshot.png', baseSubpath: '', reason: 'contains backslash' },
      { reference: 'issue-media/notes.md', baseSubpath: '', reason: 'not an image' },
      { reference: 'issue-media/bad%E0%A4%A.png', baseSubpath: '', reason: 'invalid percent encoding' },
    ],
    ({ reference, baseSubpath }) => {
      assert.equal(resolveLocalImagePath(reference, { baseSubpath }), null);
    },
  );
});
