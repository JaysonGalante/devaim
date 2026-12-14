import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import {
  buildImageCommitMessage,
  buildIssueTarget,
  buildRawImageUrl,
  buildRemoteImagePath,
  listUnpublishableImages,
  parsePublishedComment,
} from './review-publication.ts';

describe('buildIssueTarget', () => {
  it('targets the repository and the number of a GitHub issue', () => {
    const { source, key, number, title, url } = generateIssue({ number: 103 });
    const project = generateProject({ issue: { source, key, number, title, url } });

    const target = buildIssueTarget(project);

    assert.deepEqual(target, { repo: 'acme/demo', issueNumber: 103 });
  });

  itParam(
    'has no target for ${value.label}',
    [
      { label: 'a Trello card', issue: { source: 'trello', key: 'Rem1', number: null, title: 'Card', url: 'https://trello.com/c/Rem1' } },
      { label: 'a project without an issue', issue: generateTitleOnlyIssue() },
    ] as const,
    ({ issue }) => {
      const project = generateProject({
        issue: { source: issue.source, key: issue.key, number: issue.number, title: issue.title, url: issue.url },
      });

      const target = buildIssueTarget(project);

      assert.equal(target, null);
    },
  );
});

describe('buildRemoteImagePath', () => {
  it('files the screenshot under its issue, named after its content and its file name', () => {
    const remotePath = buildRemoteImagePath({
      issueNumber: 103,
      imagePath: 'functional-review/new button (mobile).png',
      contentHash: '3f2a9c1b7d4e5f60718293a4b5c6d7e8',
    });

    assert.equal(remotePath, 'reviews/103/3f2a9c1b7d4e-new-button-mobile-.png');
  });
});

describe('buildImageCommitMessage', () => {
  it('names the issue without a # link, so that GitHub adds nothing to its timeline, and skips CI', () => {
    const message = buildImageCommitMessage({ issueNumber: 103, imagePath: 'functional-review/new-button.png' });

    assert.equal(message, 'docs: add the screenshot functional-review/new-button.png of the functional review of issue 103 [skip ci]');
  });
});

describe('buildRawImageUrl', () => {
  it('links the file of the reviews branch, served raw so that GitHub shows it as an image', () => {
    const url = buildRawImageUrl('acme/demo', 'reviews/103/3f2a9c1b7d4e-shot.png');

    assert.equal(url, 'https://github.com/acme/demo/blob/devaim-reviews/reviews/103/3f2a9c1b7d4e-shot.png?raw=true');
  });
});

describe('listUnpublishableImages', () => {
  it('lists the images that are not on the web, from Markdown and from HTML, once each', () => {
    const markdown = [
      '![Uploaded](https://github.com/acme/demo/blob/devaim-reviews/reviews/103/a.png?raw=true)',
      '![Remote](http://example.com/b.png)',
      '![Outside](../outside.png)',
      '<img src="functional-review/c.svg">',
      '![Inline](data:image/png;base64,AAAA)',
      '![Outside again](../outside.png)',
      '',
      '    ![Indented code](functional-review/d.png)',
    ].join('\n\n');

    const images = listUnpublishableImages(markdown);

    assert.deepEqual(images, ['../outside.png', 'functional-review/c.svg', 'data:image/png;base64,AAAA']);
  });
});

describe('parsePublishedComment', () => {
  const target = { repo: 'acme/demo', issueNumber: 103 };

  it('reads the stored comment of the issue', () => {
    const content = JSON.stringify({
      id: 1000001,
      url: 'https://github.com/acme/demo/issues/103#issuecomment-1000001',
      publishedAt: '2026-12-14T10:00:00.000Z',
    });

    const comment = parsePublishedComment(content, target);

    assert.deepEqual(comment, {
      id: 1000001,
      url: 'https://github.com/acme/demo/issues/103#issuecomment-1000001',
      publishedAt: '2026-12-14T10:00:00.000Z',
    });
  });

  itParam(
    'reads no comment from ${value.label}',
    [
      { label: 'a missing file', content: null },
      { label: 'broken JSON', content: '{"id": 1' },
      { label: 'JSON null', content: 'null' },
      {
        label: 'a comment without an id',
        content: '{"url":"https://github.com/acme/demo/issues/103#issuecomment-1","publishedAt":"2026-12-14"}',
      },
      { label: 'a link outside GitHub', content: '{"id":1,"url":"https://example.com/comment","publishedAt":"2026-12-14"}' },
      {
        label: 'a comment of another issue',
        content: '{"id":1,"url":"https://github.com/acme/demo/issues/104#issuecomment-1","publishedAt":"2026-12-14"}',
      },
      {
        label: 'a comment of another repository',
        content: '{"id":1,"url":"https://github.com/acme/other/issues/103#issuecomment-1","publishedAt":"2026-12-14"}',
      },
      {
        label: 'a link to another comment than its id',
        content: '{"id":1,"url":"https://github.com/acme/demo/issues/103#issuecomment-2","publishedAt":"2026-12-14"}',
      },
      {
        label: 'a link with more after the comment',
        content: '{"id":1,"url":"https://github.com/acme/demo/issues/103#issuecomment-1?x=1","publishedAt":"2026-12-14"}',
      },
    ],
    ({ content }) => {
      const comment = parsePublishedComment(content, target);

      assert.equal(comment, null);
    },
  );
});
