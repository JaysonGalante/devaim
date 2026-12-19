import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IssueFacts } from '#shared/contract';
import { generateIssue, generateRelatedIssue, generateRelations, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildIssueMarkdown, collectIssueImages, createIssueMediaNamer, localizeIssueMedia } from './issue-markdown.ts';

const NEEDS_NEWER_GH =
  '_devaim needs gh 2.94 or later to read the type, the parent, the sub-issues and the blocked-by and blocking issues._';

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

  it('writes the source and the labels of a GitHub issue as a list, one fact per item', () => {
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
      '# CSV invite ignores the new users limit\n\n- Source: https://github.com/acme/demo/issues/101\n- Labels: bug, s:paths\n\nInviting 600 users passes the 500 limit.\n',
    );
  });

  itParam(
    'ends the list of facts before a description that starts with ${value.label}',
    [
      { label: 'a "- " list', body: '- [ ] Import the CSV\n- [ ] Count the users', isEnded: true },
      { label: 'a bare "-" item', body: '-\nNothing yet.', isEnded: true },
      { label: 'a "* " list, which Markdown already keeps apart', body: '* Import the CSV', isEnded: false },
      { label: 'a hyphenated word', body: '-5 users over the limit.', isEnded: false },
    ],
    ({ body, isEnded }) => {
      const issue = generateIssue({ url: 'https://github.com/acme/demo/issues/101', body });

      const markdown = buildIssueMarkdown(issue);

      const separator = isEnded ? '\n\n<!-- -->' : '';
      assert.equal(markdown, `# ${issue.title}\n\n- Source: https://github.com/acme/demo/issues/101${separator}\n\n${body}\n`);
    },
  );

  it('writes no comment after the title of an issue that has no facts', () => {
    const markdown = buildIssueMarkdown(generateTitleOnlyIssue({ title: 'Spike', body: '- Measure the cache' }));

    assert.equal(markdown, '# Spike\n\n- Measure the cache\n');
  });

  it('writes every fact of the issue, in a fixed order, before its body', () => {
    const issue = generateIssue({
      url: 'https://github.com/acme/demo/issues/101',
      labels: ['bug', 's:paths'],
      body: 'Inviting 600 users passes the 500 limit.',
      facts: {
        updatedAt: '2026-12-10T09:00:00Z',
        createdAt: '2026-12-09T15:30:00Z',
        milestone: 'December release',
        assignees: ['alex', 'kim'],
        author: 'sam',
        state: 'open',
        type: 'Bug',
      },
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(
      markdown.split('\n\n')[1],
      [
        '- Source: https://github.com/acme/demo/issues/101',
        '- Type: Bug',
        '- State: Open',
        '- Author: sam',
        '- Assignees: alex, kim',
        '- Milestone: December release',
        '- Labels: bug, s:paths',
        '- Created: 2026-12-09T15:30:00Z',
        '- Updated: 2026-12-10T09:00:00Z',
      ].join('\n'),
    );
  });

  it('writes the list, the members and the due date of a Trello card, in the same order', () => {
    const issue = generateIssue({
      source: 'trello',
      key: 'trello:Rem1',
      number: null,
      url: 'https://trello.com/c/Rem1/1-learner-reminders',
      labels: ['DRI'],
      facts: { due: { at: '2026-12-20T17:00:00.000Z', isDone: false }, members: ['Al', 'Bea'], list: 'In progress' },
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(
      markdown.split('\n\n')[1],
      [
        '- Source: https://trello.com/c/Rem1/1-learner-reminders',
        '- List: In progress',
        '- Members: Al, Bea',
        '- Due: 2026-12-20T17:00:00.000Z',
        '- Labels: DRI',
      ].join('\n'),
    );
  });

  it('says that a due date is done', () => {
    const markdown = buildIssueMarkdown(generateIssue({ facts: { due: { at: '2026-12-01T09:00:00.000Z', isDone: true } } }));

    assert.match(markdown, /^- Due: 2026-12-01T09:00:00\.000Z \(done\)$/m);
  });

  itParam(
    'writes the state of ${value.label}',
    [
      { label: 'an open issue', facts: { state: 'open' }, expected: '- State: Open' },
      {
        label: 'a closed issue, with why',
        facts: { state: 'closed', closedReason: 'not planned' },
        expected: '- State: Closed (not planned)',
      },
      { label: 'a closed issue that says not why', facts: { state: 'closed' }, expected: '- State: Closed' },
    ] satisfies Array<{ label: string; facts: IssueFacts; expected: string }>,
    ({ facts, expected }) => {
      const markdown = buildIssueMarkdown(generateIssue({ facts }));

      assert.deepEqual(
        markdown.split('\n').filter((line) => line.startsWith('- State:')),
        [expected],
      );
    },
  );

  it('leaves out the facts the issue does not have', () => {
    const issue = generateIssue({
      url: 'https://github.com/acme/demo/issues/104',
      facts: { assignees: [], author: 'kim' },
      body: 'Duplicate.',
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(markdown, `# ${issue.title}\n\n- Source: https://github.com/acme/demo/issues/104\n- Author: kim\n\nDuplicate.\n`);
  });

  it('writes the relations of the issue after its body, before its comments', () => {
    const issue = generateIssue({
      title: 'CSV invite ignores the new users limit',
      url: 'https://github.com/acme/demo/issues/101',
      body: 'Inviting 600 users passes the 500 limit.',
      comments: [{ author: 'alex', createdAt: '2026-12-10', body: 'Seen twice.' }],
      relations: generateRelations({
        parent: { number: 90, title: 'Invite users from a CSV file', state: 'open', url: 'https://github.com/acme/demo/issues/90' },
        subIssues: {
          issues: [
            { number: 105, title: 'Count the users first', state: 'closed', url: 'https://github.com/acme/demo/issues/105' },
            { number: 106, title: 'Show the limit', state: 'open', url: 'https://github.com/acme/demo/issues/106' },
            { number: 108, title: 'Explain the limit', state: 'closed', url: 'https://github.com/acme/demo/issues/108' },
          ],
          totalCount: 3,
        },
        blockedBy: {
          issues: [{ number: 88, title: 'Read the user limit', state: 'open', url: 'https://github.com/acme/demo/issues/88' }],
          totalCount: 1,
        },
        blocking: {
          issues: [{ number: 107, title: 'Invite 10,000 users', state: 'open', url: 'https://github.com/acme/other/issues/107' }],
          totalCount: 1,
        },
        pullRequests: [{ reference: 'acme/demo#120', url: 'https://github.com/acme/demo/pull/120' }],
      }),
    });

    const markdown = buildIssueMarkdown(issue);

    assert.equal(
      markdown,
      [
        '# CSV invite ignores the new users limit',
        '',
        '- Source: https://github.com/acme/demo/issues/101',
        '',
        'Inviting 600 users passes the 500 limit.',
        '',
        '## Relations',
        '',
        '- Parent: [#90 Invite users from a CSV file](https://github.com/acme/demo/issues/90) (open)',
        '',
        '### Sub-issues (2 of 3 closed)',
        '',
        '- [#105 Count the users first](https://github.com/acme/demo/issues/105) (closed)',
        '- [#106 Show the limit](https://github.com/acme/demo/issues/106) (open)',
        '- [#108 Explain the limit](https://github.com/acme/demo/issues/108) (closed)',
        '',
        '### Blocked by',
        '',
        '- [#88 Read the user limit](https://github.com/acme/demo/issues/88) (open)',
        '',
        '### Blocking',
        '',
        '- [#107 Invite 10,000 users](https://github.com/acme/other/issues/107) (open)',
        '',
        '### Linked pull requests',
        '',
        '- [acme/demo#120](https://github.com/acme/demo/pull/120)',
        '',
        '## Comments',
        '',
        '**alex**, 2026-12-10:',
        '',
        'Seen twice.',
        '',
      ].join('\n'),
    );
  });

  it('keeps the link of a related issue whose title has brackets', () => {
    const parent = generateRelatedIssue({ number: 90, title: 'Import [beta] users \\ groups' });
    const issue = generateIssue({ relations: generateRelations({ parent }) });

    const markdown = buildIssueMarkdown(issue);

    assert.match(
      markdown,
      /^- Parent: \[#90 Import \\\[beta\\\] users \\\\ groups\]\(https:\/\/github\.com\/acme\/demo\/issues\/90\) \(open\)$/m,
    );
  });

  it('says how many issues a list shows of how many, when the source cut it', () => {
    const subIssue = generateRelatedIssue({ state: 'closed' });
    const blocker = generateRelatedIssue();
    const issue = generateIssue({
      relations: generateRelations({
        subIssues: { issues: [subIssue], totalCount: 130 },
        blockedBy: { issues: [blocker], totalCount: 60 },
        blocking: { issues: [blocker], totalCount: 51 },
      }),
    });

    const markdown = buildIssueMarkdown(issue);

    assert.deepEqual(
      markdown.split('\n').filter((line) => line.startsWith('###')),
      ['### Sub-issues (showing 1 of 130)', '### Blocked by (showing 1 of 60)', '### Blocking (showing 1 of 51)'],
    );
  });

  itParam(
    'says that gh 2.94 is needed to read the relations, ${value.label}',
    [
      { label: 'alone', pullRequests: [], expected: ['## Relations', '', NEEDS_NEWER_GH, ''] },
      {
        label: 'above the linked pull requests that an older gh reads',
        pullRequests: [{ reference: 'acme/demo#120', url: 'https://github.com/acme/demo/pull/120' }],
        expected: [
          '## Relations',
          '',
          NEEDS_NEWER_GH,
          '',
          '### Linked pull requests',
          '',
          '- [acme/demo#120](https://github.com/acme/demo/pull/120)',
          '',
        ],
      },
    ],
    ({ pullRequests, expected }) => {
      const issue = generateIssue({ body: 'Body.', relations: generateRelations({ needsNewerGh: true, pullRequests }) });

      const markdown = buildIssueMarkdown(issue);

      assert.deepEqual(markdown.split('\n').slice(markdown.split('\n').indexOf('## Relations')), expected);
    },
  );

  it('says what gh answered when it could not read the facts and the relations', () => {
    const readError = 'GraphQL: Resource not accessible by personal access token (repository.issue.closedByPullRequestsReferences)';
    const issue = generateIssue({ body: 'Body.', relations: generateRelations({ readError }) });

    const markdown = buildIssueMarkdown(issue);

    assert.deepEqual(markdown.split('\n').slice(markdown.split('\n').indexOf('## Relations')), [
      '## Relations',
      '',
      `_gh could not read the facts and the relations of the issue. It answered:_ \`${readError}\``,
      '',
    ]);
  });

  itParam(
    'writes no Relations section for ${value.label}',
    [
      { label: 'a GitHub issue without relations', issue: generateIssue({ relations: generateRelations() }) },
      { label: 'a Trello card', issue: generateIssue({ source: 'trello', key: 'trello:Rem1', number: null }) },
      { label: 'a project without an issue', issue: generateTitleOnlyIssue() },
    ],
    ({ issue }) => {
      const markdown = buildIssueMarkdown(issue);

      assert.doesNotMatch(markdown, /Relations/);
    },
  );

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

describe('collectIssueImages, createIssueMediaNamer & localizeIssueMedia', () => {
  it('collects Trello attachment and inline image URLs, names them uniquely and rewrites them to local paths', () => {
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

    const images = collectIssueImages(issue);
    const files = images.map(createIssueMediaNamer());

    assert.deepEqual(images, [
      { url: inlineUrl, name: 'shot.png', mimeType: 'image/png' },
      { url: extraUrl, name: 'shot.png', mimeType: 'image/png' },
    ]);
    assert.deepEqual(files, [
      { fileName: 'shot.png', relativePath: 'issue-media/shot.png' },
      { fileName: 'shot-2.png', relativePath: 'issue-media/shot-2.png' },
    ]);
    const localized = localizeIssueMedia(issue, new Map(images.map((image, index) => [image.url, files[index]?.relativePath ?? ''])));
    assert.equal(localized.body, 'See ![First](issue-media/shot.png)');
    assert.equal(localized.comments[0]?.body, 'Again ![Second](issue-media/shot-2.png)');
    assert.equal(localized.attachments?.[1]?.url, 'issue-media/shot-2.png');
  });

  it('collects the inline images that GitHub hosts, in the body and the comments, once each', () => {
    const attachment = 'https://github.com/user-attachments/assets/b27c3e45-6cd8-43e3-b115-bb19ecb810a5';
    const repositoryAsset = 'https://github.com/acme/demo/assets/1234/0d9f3c1a-5e7b-4c2d-9a8f-1b2c3d4e5f60';
    const privateImage = 'https://private-user-images.githubusercontent.com/1234/shot.png?jwt=abc';
    const publicImage = 'https://user-images.githubusercontent.com/1234/old.png';
    const issue = generateIssue({
      body: [
        `![Dialog](${attachment})`,
        `<img width="1440" alt="Asset" src="${repositoryAsset}" />`,
        `![Elsewhere](https://i.imgur.com/shot.png) ![Page](https://github.com/acme/demo/blob/main/shot.png)`,
        `![Plain](http://github.com/user-attachments/assets/plain) [Not an image](${publicImage})`,
        '![Lookalike](https://evilgithubusercontent.com/x.png) ![Suffix](https://githubusercontent.com.evil.example/x.png)',
        '![Port](https://github.com:8443/user-attachments/assets/b27c3e45)',
      ].join('\n'),
      comments: [
        { author: 'alex', createdAt: '2026-12-10', body: `![Again](${attachment}) ![Private](${privateImage})` },
        { author: 'kim', createdAt: '2026-12-11', body: `![Old](${publicImage})` },
      ],
    });

    const images = collectIssueImages(issue);

    assert.deepEqual(images, [
      { url: attachment, name: 'b27c3e45-6cd8-43e3-b115-bb19ecb810a5', mimeType: '' },
      { url: repositoryAsset, name: '0d9f3c1a-5e7b-4c2d-9a8f-1b2c3d4e5f60', mimeType: '' },
      { url: privateImage, name: 'shot.png', mimeType: '' },
      { url: publicImage, name: 'old.png', mimeType: '' },
    ]);
  });

  itParam(
    'names an image after the type its download answered, ${value.label}',
    [
      { label: 'when its URL has no extension', name: 'b27c3e45', mimeType: 'image/jpeg', expected: 'b27c3e45.jpg' },
      { label: 'keeping the extension of its URL', name: 'shot.png', mimeType: 'image/png', expected: 'shot.png' },
      { label: 'or as a PNG when nothing tells', name: 'b27c3e45', mimeType: '', expected: 'b27c3e45.png' },
    ],
    ({ name, mimeType, expected }) => {
      const nameImage = createIssueMediaNamer();

      const file = nameImage({ url: `https://github.com/user-attachments/assets/${name}`, name, mimeType });

      assert.equal(file.fileName, expected);
    },
  );

  it('collects nothing from a project without an issue', () => {
    const issue = generateTitleOnlyIssue({ body: '![Shot](https://github.com/user-attachments/assets/b27c3e45)' });

    assert.deepEqual(collectIssueImages(issue), []);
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

    const files = collectIssueImages(issue).map(createIssueMediaNamer());

    assert.equal(files[0]?.fileName.includes('/'), false);
    assert.equal(files[0]?.fileName.includes('..'), false);
    assert.equal(files[1]?.relativePath, 'issue-media/Flow%20%281%29.png');
  });
});
