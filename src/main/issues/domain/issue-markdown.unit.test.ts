import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { buildIssueMarkdown, collectTrelloImageDownloads, localizeIssueMedia } from './issue-markdown.ts';

describe('buildIssueMarkdown', () => {
  it('writes the issue with its comments in Markdown', () => {
    const issue = generateIssue({
      title: 'CSV invite ignores the new users limit',
      comments: [{ author: 'alex', createdAt: '2026-12-10', body: 'Seen twice.' }],
    });

    const markdown = buildIssueMarkdown(issue);

    assert.match(markdown, /^# CSV invite ignores the new users limit/);
    assert.match(markdown, /## Comments\n\n\*\*alex\*\*, 2026-12-10:\n\nSeen twice\./);
  });

  it('writes the source and the labels of a GitHub issue', () => {
    const issue = generateIssue({
      number: 101,
      title: 'CSV invite ignores the new users limit',
      url: 'https://github.com/acme/demo/issues/101',
      labels: ['bug', 's:paths'],
      body: 'Inviting 600 users passes the 500 limit.',
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(
      markdown,
      '# CSV invite ignores the new users limit\n\nSource: https://github.com/acme/demo/issues/101\nLabels: bug, s:paths\n\nInviting 600 users passes the 500 limit.\n',
    );
  });

  it('writes only the title of an issue that has no source', () => {
    const issue = generateTitleOnlyIssue({ title: 'Spike on the cache layer' });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(markdown, '# Spike on the cache layer\n\n_No description._\n');
  });

  it('appends unembedded image and file attachments without duplicating images already in the body', () => {
    const issue = generateIssue({
      source: 'trello',
      key: 'trello:Rem1',
      number: null,
      title: 'Card with attachments',
      url: 'https://trello.com/c/Rem1',
      labels: [],
      body: 'Inline image:\n\n![Inline](issue-media/inline.png)',
      comments: [],
      attachments: [
        { id: '1', name: 'inline.png', url: 'issue-media/inline.png', mimeType: 'image/png', isImage: true },
        { id: '2', name: 'extra shot.png', url: 'issue-media/extra%20shot.png', mimeType: 'image/png', isImage: true },
        { id: '3', name: 'spec.pdf', url: 'https://trello.com/spec.pdf', mimeType: 'application/pdf', isImage: false },
      ],
    });

    const markdown = buildIssueMarkdown(issue);

    assert.match(markdown, /!\[Inline\]\(issue-media\/inline\.png\)/);
    assert.match(
      markdown,
      /## Attachments\n\n!\[extra shot\.png\]\(issue-media\/extra%20shot\.png\)\n\n- \[spec\.pdf\]\(https:\/\/trello\.com\/spec\.pdf\)/,
    );
    assert.equal(markdown.match(/inline\.png/g)?.length, 1);
  });
});

describe('collectTrelloImageDownloads & localizeIssueMedia', () => {
  it('collects Trello attachment and inline image URLs with unique filenames and rewrites them to local paths', () => {
    const inlineUrl = 'https://trello.com/1/cards/Rem1/attachments/a1/download/shot.png';
    const extraUrl = 'https://trello.com/1/cards/Rem1/attachments/a2/download/shot.png';
    const issue = generateIssue({
      source: 'trello',
      key: 'trello:Rem1',
      number: null,
      body: `See ![First](${inlineUrl})`,
      comments: [{ author: 'Al', createdAt: '2026-12-10', body: `Again ![Second](${extraUrl})` }],
      attachments: [
        { id: 'a1', name: 'shot.png', url: inlineUrl, mimeType: 'image/png', isImage: true },
        { id: 'a2', name: 'shot.png', url: extraUrl, mimeType: 'image/png', isImage: true },
      ],
    });

    const downloads = collectTrelloImageDownloads(issue);

    assert.deepEqual(downloads, [
      { url: inlineUrl, fileName: 'shot.png', relativePath: 'issue-media/shot.png' },
      { url: extraUrl, fileName: 'shot-2.png', relativePath: 'issue-media/shot-2.png' },
    ]);

    const localized = localizeIssueMedia(issue, new Map(downloads.map((item) => [item.url, item.relativePath])));
    assert.equal(localized.body, 'See ![First](issue-media/shot.png)');
    assert.equal(localized.comments[0]?.body, 'Again ![Second](issue-media/shot-2.png)');
    assert.equal(localized.attachments?.[1]?.url, 'issue-media/shot-2.png');
  });

  it('ignores non-Trello issues so GitHub issues keep rendering as today', () => {
    const issue = generateIssue({
      source: 'github',
      body: '![Shot](https://user-images.githubusercontent.com/1/shot.png)',
    });

    assert.deepEqual(collectTrelloImageDownloads(issue), []);
  });

  it('sanitizes traversal URL fallbacks and percent-encodes parentheses in generated paths', () => {
    const issue = generateIssue({
      source: 'trello',
      key: 'trello:Rem1',
      number: null,
      attachments: [
        {
          id: 'a1',
          name: '...',
          url: 'https://trello.com/1/cards/Rem1/attachments/a1/download/..%2F..%2Foutside.png',
          mimeType: 'image/png',
          isImage: true,
        },
        {
          id: 'a2',
          name: 'Flow (1).png',
          url: 'https://trello.com/1/cards/Rem1/attachments/a2/download/Flow%20(1).png',
          mimeType: 'image/png',
          isImage: true,
        },
      ],
    });

    const downloads = collectTrelloImageDownloads(issue);

    assert.equal(downloads[0]?.fileName.includes('/'), false);
    assert.equal(downloads[0]?.fileName.includes('..'), false);
    assert.equal(downloads[1]?.relativePath, 'issue-media/Flow%20%281%29.png');
  });
});
