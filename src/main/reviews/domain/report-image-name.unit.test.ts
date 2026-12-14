import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildReportImageName, buildReportImagePath, isImageContent } from './report-image-name.ts';

describe('buildReportImageName', () => {
  itParam(
    'names ${value.fileName} ${value.expectedName}',
    [
      { fileName: 'new-button.png', expectedName: 'new-button.png' },
      { fileName: 'Screen Shot 2026-12-14 at 10.00.PNG', expectedName: 'Screen-Shot-2026-12-14-at-10.00.png' },
      { fileName: '../../secret/photo.jpeg', expectedName: 'photo.jpeg' },
      { fileName: '.hidden.gif', expectedName: 'hidden.gif' },
      { fileName: '日本.webp', expectedName: 'image.webp' },
    ],
    ({ fileName, expectedName }) => {
      const imageName = buildReportImageName(fileName);

      assert.equal(imageName, expectedName);
    },
  );

  itParam('refuses ${value}, which is not an image', ['notes.md', 'diagram.svg', 'archive.png.zip', 'png'], (fileName) => {
    const imageName = buildReportImageName(fileName);

    assert.equal(imageName, null);
  });
});

describe('buildReportImagePath', () => {
  itParam(
    'files copy ${value.copyNumber} of new-button.png as ${value.expectedPath}',
    [
      { copyNumber: 1, expectedPath: 'functional-review/new-button.png' },
      { copyNumber: 2, expectedPath: 'functional-review/new-button-2.png' },
    ],
    ({ copyNumber, expectedPath }) => {
      const imagePath = buildReportImagePath('new-button.png', copyNumber);

      assert.equal(imagePath, expectedPath);
    },
  );
});

describe('isImageContent', () => {
  itParam(
    'recognizes a ${value.label} file',
    [
      { label: 'PNG', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00] },
      { label: 'JPEG', bytes: [0xff, 0xd8, 0xff, 0xe0] },
      { label: 'GIF', bytes: [...Buffer.from('GIF89a')] },
      { label: 'WebP', bytes: [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')] },
    ],
    ({ bytes }) => {
      const isImage = isImageContent(Uint8Array.from(bytes));

      assert.equal(isImage, true);
    },
  );

  itParam(
    'refuses ${value.label}',
    [
      { label: 'text', bytes: [...Buffer.from('# Report')] },
      { label: 'a RIFF file that is not WebP', bytes: [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WAVE')] },
      { label: 'an empty file', bytes: [] },
    ],
    ({ bytes }) => {
      const isImage = isImageContent(Uint8Array.from(bytes));

      assert.equal(isImage, false);
    },
  );
});
