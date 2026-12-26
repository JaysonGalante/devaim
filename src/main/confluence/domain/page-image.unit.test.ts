import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { addHashToName, buildAttachmentFileName, buildPageImageLink, buildPageImagePath, findPageImage } from './page-image.ts';

describe('buildPageImageLink', () => {
  it('writes no character that ends a link of Markdown', () => {
    const link = buildPageImageLink({ pageId: '100', fileName: 'flow (1).png' });

    assert.equal(link, '../media/100/flow%20%281%29.png');
  });
});

describe('findPageImage', () => {
  it('finds the image of the link that a sync writes, whatever its name', () => {
    const images = ['flow diagram.png', 'a & b (1).png', '100%.png', 'été #1?.png', 'without-extension'].map((fileName) => ({
      pageId: '100',
      fileName,
    }));

    const found = images.map((image) => findPageImage(buildPageImageLink(image)));

    assert.deepEqual(found, images);
  });

  itParam(
    'finds no image of a page in ${value}',
    [
      'https://x.test/media/100/a.png',
      '../../media/100/a.png',
      '../media/100/',
      '../media/100/a/b.png',
      '../media/abc/a.png',
      '../media/100/%2e%2e/%2e%2e/tree.json',
      '../media/100/%zz.png',
      '/confluence/media/100/a.png',
      '',
    ],
    (source) => {
      const image = findPageImage(source);

      assert.equal(image, null);
    },
  );
});

describe('buildPageImagePath', () => {
  itParam(
    'refuses ${value}, which leads elsewhere',
    [
      { pageId: '../pages', fileName: 'a.png' },
      { pageId: '100', fileName: '..' },
      { pageId: '100', fileName: '.' },
      { pageId: '100', fileName: '../a.png' },
      { pageId: '100', fileName: '..\\a.png' },
      { pageId: '100', fileName: '' },
    ],
    (image) => {
      const act = () => buildPageImagePath(image);

      assert.throws(act, /Invalid Confluence/);
    },
  );
});

describe('buildAttachmentFileName', () => {
  itParam(
    'names the copy of ${value.name} ${value.expected}',
    [
      { name: 'flow diagram.png', expected: 'flow diagram.png' },
      { name: 'a/b\\c.png', expected: 'a-b-c.png' },
      { name: '..hidden.png', expected: 'hidden.png' },
      { name: '..', expected: '' },
      { name: `${'é'.repeat(130)}.png`, expected: '' },
    ],
    ({ name, expected }) => {
      const fileName = buildAttachmentFileName(name);

      assert.equal(fileName, expected);
    },
  );
});

describe('addHashToName', () => {
  it('names two images apart by their content, before the extension', () => {
    const [one, two] = ['one', 'two'].map((content) => addHashToName('Row limit.v2.png', Buffer.from(content)));

    assert.match(one ?? '', /^Row limit\.v2-[0-9a-f]{8}\.png$/);
    assert.notEqual(one, two);
    assert.equal(addHashToName('Row limit.v2.png', Buffer.from('one')), one);
  });
});
