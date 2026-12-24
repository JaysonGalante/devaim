import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { listReportImagePaths, replaceReportImageLinks, resolveReportImagePath, resolveReportImageUrl } from './review-report.ts';

describe('resolveReportImagePath', () => {
  itParam(
    'reads ${value.reference} as ${value.expectedPath}, relative to the reviews folder',
    [
      { reference: 'functional-review/new-button.png', expectedPath: 'functional-review/new-button.png' },
      { reference: './new-button.png', expectedPath: 'new-button.png' },
      { reference: 'functional-review/../new-button.png', expectedPath: 'new-button.png' },
      { reference: '<functional-review/new button.png>', expectedPath: 'functional-review/new button.png' },
      { reference: 'functional-review/new%20button.png?raw=true#top', expectedPath: 'functional-review/new button.png' },
      { reference: 'functional-review/menu.JPEG', expectedPath: 'functional-review/menu.JPEG' },
    ],
    ({ reference, expectedPath }) => {
      const imagePath = resolveReportImagePath(reference);

      assert.equal(imagePath, expectedPath);
    },
  );

  itParam(
    'refuses ${value.reference}: ${value.reason}',
    [
      { reference: '../brief.png', reason: 'it leaves the reviews folder' },
      { reference: 'functional-review/../../brief.png', reason: 'it leaves the reviews folder' },
      { reference: 'functional-review%2F..%2F..%2Fbrief.png', reason: 'it leaves the reviews folder once decoded' },
      { reference: '..%5Cbrief.png', reason: 'it has a backslash' },
      { reference: '/Users/me/shot.png', reason: 'it is absolute' },
      { reference: 'https://example.com/shot.png', reason: 'it is a web address' },
      { reference: 'file:///etc/shot.png', reason: 'it is a file address' },
      { reference: 'functional-review/notes.md', reason: 'it is not an image' },
      { reference: 'shot%E0%A4%A.png', reason: 'its encoding is broken' },
    ],
    ({ reference }) => {
      const imagePath = resolveReportImagePath(reference);

      assert.equal(imagePath, null);
    },
  );
});

describe('resolveReportImageUrl', () => {
  itParam(
    'loads ${value.reference} from ${value.expectedUrl}',
    [
      { reference: 'functional-review/new button.png', expectedUrl: 'file:///work/one/.devaim/reviews/functional-review/new%20button.png' },
      { reference: 'https://example.com/shot.svg', expectedUrl: 'https://example.com/shot.svg' },
      { reference: '../brief.png', expectedUrl: null },
      { reference: 'functional-review/diagram.svg', expectedUrl: null },
    ],
    ({ reference, expectedUrl }) => {
      const url = resolveReportImageUrl('/work/one', reference);

      assert.equal(url, expectedUrl);
    },
  );
});

describe('listReportImagePaths', () => {
  it('lists each local image once, from Markdown and from HTML, in the order of the report', () => {
    const markdown = [
      '![The new button](functional-review/new-button.png)',
      '<img src="functional-review/menu.png" alt="The menu">',
      '![The new button again](./functional-review/new-button.png "Again")',
      '![A remote image](https://example.com/remote.png)',
      '![Outside](../outside.png)',
    ].join('\n\n');

    const imagePaths = listReportImagePaths(markdown);

    assert.deepEqual(imagePaths, ['functional-review/new-button.png', 'functional-review/menu.png']);
  });

  it('skips the images written as code', () => {
    const markdown = [
      '```md',
      '![In a block](functional-review/block.png)',
      '```',
      '',
      'Inline: `![Inline](functional-review/inline.png)`',
    ].join('\n');

    const imagePaths = listReportImagePaths(markdown);

    assert.deepEqual(imagePaths, []);
  });

  it('skips the images of an indented code block', () => {
    const markdown = ['The Markdown of the screenshot:', '', '    ![Indented](functional-review/indented.png)', ''].join('\n');

    const imagePaths = listReportImagePaths(markdown);

    assert.deepEqual(imagePaths, []);
  });
});

describe('replaceReportImageLinks', () => {
  it('points the local images to their URLs and keeps the rest of the report', () => {
    const markdown = [
      '# Functional review',
      '',
      '![The new button](<functional-review/new button.png> "The button")',
      '<img src="functional-review/menu.png" width="400">',
      '![A remote image](https://example.com/remote.png)',
      '![Not uploaded](functional-review/other.png)',
      '',
      '```md',
      '![In a block](functional-review/menu.png)',
      '```',
    ].join('\n');
    const urlsByImagePath = new Map([
      ['functional-review/new button.png', 'https://github.com/acme/demo/blob/devaim-reviews/a.png?raw=true'],
      ['functional-review/menu.png', 'https://github.com/acme/demo/blob/devaim-reviews/b.png?raw=true'],
    ]);

    const publishedMarkdown = replaceReportImageLinks(markdown, urlsByImagePath);

    assert.equal(
      publishedMarkdown,
      [
        '# Functional review',
        '',
        '![The new button](https://github.com/acme/demo/blob/devaim-reviews/a.png?raw=true "The button")',
        '<img src="https://github.com/acme/demo/blob/devaim-reviews/b.png?raw=true" width="400">',
        '![A remote image](https://example.com/remote.png)',
        '![Not uploaded](functional-review/other.png)',
        '',
        '```md',
        '![In a block](functional-review/menu.png)',
        '```',
      ].join('\n'),
    );
  });
});
