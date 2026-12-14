import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createGithubPublisher } from '#main/integrations/github-publisher.ts';
import { createDevaimFileStore } from '#main/projects/infrastructure/devaim-files.ts';
import type { IssueSummary, Project } from '#shared/contract';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { recordFakeGhCalls } from '#test-support/fake-gh-calls.ts';
import { useFakeGhVariables } from '#test-support/fake-release.ts';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createReportImageFiles } from '../infrastructure/report-image-files.ts';
import type { GithubPublisher } from './ports.ts';
import { fetchFunctionalReviewPublication, publishFunctionalReview } from './publish-functional-review.ts';

useFakeBinaries();

const GITHUB_ISSUE: IssueSummary = {
  source: 'github',
  key: 'acme/demo#103',
  number: 103,
  title: 'Bulk unlock of path steps',
  url: 'https://github.com/acme/demo/issues/103',
};
const TRELLO_CARD: IssueSummary = {
  source: 'trello',
  key: 'Rem1',
  number: null,
  title: 'Learner reminders by manager',
  url: 'https://trello.com/c/Rem1/1-learner-reminders',
};
const SCREENSHOT = Buffer.from('the bytes of the screenshot');
const REMOTE_SCREENSHOT_PATH = `reviews/103/${crypto.createHash('sha256').update(SCREENSHOT).digest('hex').slice(0, 12)}-new-button.png`;
const SCREENSHOT_URL = `https://github.com/acme/demo/blob/devaim-reviews/${REMOTE_SCREENSHOT_PATH}?raw=true`;
const REPORT = '# Functional review\n\n![The new button](functional-review/new-button.png)\n';
const COMMENT_URL = 'https://github.com/acme/demo/issues/103#issuecomment-1000001';
const FIRST_PUBLISHED_AT = '2026-12-14T10:00:00.000Z';
const SECOND_PUBLISHED_AT = '2026-12-14T11:00:00.000Z';

type GithubCall = [method: string, request: Record<string, unknown>];

function createFakeGithubPublisher({
  isInstalled = true,
  existingPaths = [],
  failingUploadPath = null,
}: { isInstalled?: boolean; existingPaths?: string[]; failingUploadPath?: string | null } = {}) {
  const calls: GithubCall[] = [];
  const state = { isCommentDeleted: false };
  const publisher: GithubPublisher = {
    isInstalled: () => isInstalled,
    async ensureBranch(request) {
      calls.push(['ensureBranch', request]);
    },
    async hasFile(request) {
      calls.push(['hasFile', request]);
      return existingPaths.includes(request.path);
    },
    async uploadFile({ content, ...request }) {
      calls.push(['uploadFile', { ...request, content: content.toString() }]);
      if (request.path === failingUploadPath) throw new Error('gh: Server Error (HTTP 502)');
    },
    async createIssueComment(request) {
      calls.push(['createIssueComment', request]);
      return { id: 1000001, url: COMMENT_URL };
    },
    async updateIssueComment(request) {
      calls.push(['updateIssueComment', request]);
      return state.isCommentDeleted ? 'not-found' : 'updated';
    },
  };
  return {
    calls,
    publisher,
    deleteComment() {
      state.isCommentDeleted = true;
    },
  };
}

function setUpPublishing({
  githubPublisher = createFakeGithubPublisher().publisher,
  issue = GITHUB_ISSUE,
  report = REPORT,
}: { githubPublisher?: GithubPublisher; issue?: IssueSummary; report?: string } = {}) {
  const root = createTemporaryDirectory();
  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({ issue, worktreePath: path.join(root, 'worktree') });
  projects.insert(project);
  const reviewsPath = path.join(project.worktreePath, '.devaim', 'reviews');
  fs.mkdirSync(path.join(reviewsPath, 'functional-review'), { recursive: true });
  fs.writeFileSync(path.join(reviewsPath, 'functional-review', 'new-button.png'), SCREENSHOT);
  fs.writeFileSync(path.join(reviewsPath, 'functional-review.md'), report);
  const clock = { time: new Date(FIRST_PUBLISHED_AT) };
  const devaimFiles = createDevaimFileStore();
  return {
    root,
    project,
    reviewsPath,
    clock,
    dependencies: { projects, devaimFiles, reportImages: createReportImageFiles(devaimFiles), githubPublisher, now: () => clock.time },
  };
}

describe('publishFunctionalReview', () => {
  it('uploads the screenshots to the reviews branch, then posts the report with their GitHub links', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher });

    await publishFunctionalReview(dependencies, project.id);

    const branch = { repo: 'acme/demo', branch: 'devaim-reviews' };
    assert.deepEqual(github.calls, [
      ['ensureBranch', branch],
      ['hasFile', { ...branch, path: REMOTE_SCREENSHOT_PATH }],
      [
        'uploadFile',
        {
          ...branch,
          path: REMOTE_SCREENSHOT_PATH,
          message: 'docs: add the screenshot functional-review/new-button.png of the functional review of issue 103 [skip ci]',
          content: 'the bytes of the screenshot',
        },
      ],
      [
        'createIssueComment',
        { repo: 'acme/demo', issueNumber: 103, body: `# Functional review\n\n![The new button](${SCREENSHOT_URL})\n` },
      ],
    ]);
  });

  it('stores the published comment next to the report, so that it survives a restart', async () => {
    const { dependencies, project, reviewsPath } = setUpPublishing();

    const comment = await publishFunctionalReview(dependencies, project.id);

    const storedComment: unknown = JSON.parse(fs.readFileSync(path.join(reviewsPath, 'functional-review.published.json'), 'utf8'));
    assert.deepEqual(comment, { id: 1000001, url: COMMENT_URL, publishedAt: FIRST_PUBLISHED_AT });
    assert.deepEqual(storedComment, comment);
  });

  it('edits the stored comment when the report is published again', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project, reviewsPath, clock } = setUpPublishing({ githubPublisher: github.publisher, report: '# First\n' });
    await publishFunctionalReview(dependencies, project.id);
    fs.writeFileSync(path.join(reviewsPath, 'functional-review.md'), '# Second\n');
    clock.time = new Date(SECOND_PUBLISHED_AT);

    const comment = await publishFunctionalReview(dependencies, project.id);

    assert.deepEqual(github.calls.at(-1), ['updateIssueComment', { repo: 'acme/demo', commentId: 1000001, body: '# Second\n' }]);
    assert.deepEqual(comment, { id: 1000001, url: COMMENT_URL, publishedAt: SECOND_PUBLISHED_AT });
  });

  it('forgets a comment deleted on GitHub and asks to publish again', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project, reviewsPath } = setUpPublishing({ githubPublisher: github.publisher, report: '# Report\n' });
    await publishFunctionalReview(dependencies, project.id);
    github.deleteComment();

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: {
        key: 'The comment on {issue} no longer exists. Publish again to post a new one.',
        params: { issue: 'acme/demo#103' },
      },
    });
    assert.equal(fs.existsSync(path.join(reviewsPath, 'functional-review.published.json')), false);
    assert.equal(fetchFunctionalReviewPublication(dependencies, project)?.comment, null);
  });

  it('posts a new comment after the previous one was found deleted', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher, report: '# Report\n' });
    await publishFunctionalReview(dependencies, project.id);
    github.deleteComment();
    await publishFunctionalReview(dependencies, project.id).catch(() => {});

    await publishFunctionalReview(dependencies, project.id);

    assert.deepEqual(
      github.calls.map(([method]) => method),
      ['createIssueComment', 'updateIssueComment', 'createIssueComment'],
    );
  });

  it('posts nothing when a screenshot upload fails', async () => {
    const github = createFakeGithubPublisher({ failingUploadPath: REMOTE_SCREENSHOT_PATH });
    const { dependencies, project, reviewsPath } = setUpPublishing({ githubPublisher: github.publisher });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: {
        key: 'Could not upload the screenshot {file}, so nothing was posted: {error}',
        params: { file: 'functional-review/new-button.png', error: 'gh: Server Error (HTTP 502)' },
      },
    });
    assert.deepEqual(
      github.calls.map(([method]) => method),
      ['ensureBranch', 'hasFile', 'uploadFile'],
    );
    assert.equal(fs.existsSync(path.join(reviewsPath, 'functional-review.published.json')), false);
  });

  it('does not upload a screenshot again when the reviews branch already has it', async () => {
    const github = createFakeGithubPublisher({ existingPaths: [REMOTE_SCREENSHOT_PATH] });
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher });

    await publishFunctionalReview(dependencies, project.id);

    assert.deepEqual(
      github.calls.map(([method]) => method),
      ['ensureBranch', 'hasFile', 'createIssueComment'],
    );
  });

  it('posts a report without screenshots without touching the reviews branch', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher, report: '# Functional review\n\nAll good.\n' });

    await publishFunctionalReview(dependencies, project.id);

    assert.deepEqual(github.calls, [
      ['createIssueComment', { repo: 'acme/demo', issueNumber: 103, body: '# Functional review\n\nAll good.\n' }],
    ]);
  });

  it('stops before any upload when the report shows a screenshot that is not in the reviews folder', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({
      githubPublisher: github.publisher,
      report: `${REPORT}\n![Missing](functional-review/missing.png)\n`,
    });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: { key: 'The report shows {file}, which is not in .devaim/reviews/.', params: { file: 'functional-review/missing.png' } },
    });
    assert.deepEqual(github.calls, []);
  });

  it('posts nothing when the report shows an image that GitHub cannot show', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({
      githubPublisher: github.publisher,
      report: `${REPORT}\n![Outside](../outside.png)\n`,
    });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: {
        key: 'The report shows {image}, which GitHub cannot show. Save it in .devaim/reviews/ or link it from the web.',
        params: { image: '../outside.png' },
      },
    });
    assert.deepEqual(github.calls, []);
  });

  it('refuses a screenshot that links to a file outside the reviews folder', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project, reviewsPath, root } = setUpPublishing({
      githubPublisher: github.publisher,
      report: '![Secret](functional-review/secret.png)\n',
    });
    fs.writeFileSync(path.join(root, 'secret.png'), 'a file outside the reviews folder');
    fs.symlinkSync(path.join(root, 'secret.png'), path.join(reviewsPath, 'functional-review', 'secret.png'));

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: { key: 'The report shows {file}, which is not in .devaim/reviews/.', params: { file: 'functional-review/secret.png' } },
    });
    assert.deepEqual(github.calls, []);
  });

  it('refuses a project made from a Trello card', async () => {
    const github = createFakeGithubPublisher();
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher, issue: TRELLO_CARD });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, { text: { key: 'Only a project made from a GitHub issue can publish its review.', params: {} } });
    assert.deepEqual(github.calls, []);
  });

  it('asks for the GitHub CLI when it is not installed', async () => {
    const github = createFakeGithubPublisher({ isInstalled: false });
    const { dependencies, project } = setUpPublishing({ githubPublisher: github.publisher });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, { text: { key: 'Publishing needs the GitHub CLI, signed in. See Settings → Accounts.', params: {} } });
    assert.deepEqual(github.calls, []);
  });
});

describe('fetchFunctionalReviewPublication', () => {
  it('names the issue, the branch, the number of screenshots and the published comment', async () => {
    const { dependencies, project } = setUpPublishing();
    await publishFunctionalReview(dependencies, project.id);

    const publication = fetchFunctionalReviewPublication(dependencies, project);

    assert.deepEqual(publication, {
      repo: 'acme/demo',
      issueNumber: 103,
      branch: 'devaim-reviews',
      imageCount: 1,
      comment: { id: 1000001, url: COMMENT_URL, publishedAt: FIRST_PUBLISHED_AT },
    });
  });

  it('offers no publication for a Trello card', () => {
    const { dependencies, project } = setUpPublishing({ issue: TRELLO_CARD });

    const publication = fetchFunctionalReviewPublication(dependencies, project);

    assert.equal(publication, null);
  });
});

describe('publishFunctionalReview with the GitHub CLI', () => {
  it('creates the reviews branch, uploads the screenshot, then comments on the issue', async () => {
    const listGhCalls = recordFakeGhCalls();
    const { dependencies, project } = setUpPublishing({ githubPublisher: createGithubPublisher() });

    const comment = await publishFunctionalReview(dependencies, project.id);

    const calls = listGhCalls();
    assert.deepEqual(
      calls.map(({ args }) => args.slice(0, -1)),
      [
        [
          'api',
          '-X',
          'POST',
          'repos/acme/demo/git/refs',
          '-f',
          'ref=refs/heads/devaim-reviews',
          '-f',
          'sha=5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b',
        ],
        ['api', '-X', 'PUT', `repos/acme/demo/contents/${REMOTE_SCREENSHOT_PATH}`, '--silent', '--input'],
        ['issue', 'comment', '103', '--repo', 'acme/demo', '--body-file'],
      ],
    );
    assert.deepEqual(JSON.parse(calls[1]?.body ?? ''), {
      message: 'docs: add the screenshot functional-review/new-button.png of the functional review of issue 103 [skip ci]',
      branch: 'devaim-reviews',
      content: SCREENSHOT.toString('base64'),
    });
    assert.equal(calls[2]?.body, `# Functional review\n\n![The new button](${SCREENSHOT_URL})\n`);
    assert.deepEqual(comment, { id: 1000001, url: COMMENT_URL, publishedAt: FIRST_PUBLISHED_AT });
  });

  it('edits the published comment', async () => {
    const listGhCalls = recordFakeGhCalls();
    const { dependencies, project } = setUpPublishing({ githubPublisher: createGithubPublisher(), report: '# Report\n' });
    await publishFunctionalReview(dependencies, project.id);

    await publishFunctionalReview(dependencies, project.id);

    const lastCall = listGhCalls().at(-1);
    assert.deepEqual(lastCall?.args.slice(0, -1), ['api', '-X', 'PATCH', 'repos/acme/demo/issues/comments/1000001', '--silent', '--input']);
    assert.deepEqual(JSON.parse(lastCall?.body ?? ''), { body: '# Report\n' });
  });

  it('says that a comment deleted on GitHub no longer exists, not that the account cannot write', async () => {
    const { dependencies, project } = setUpPublishing({ githubPublisher: createGithubPublisher(), report: '# Report\n' });
    await publishFunctionalReview(dependencies, project.id);
    useFakeGhVariables({ DEVAIM_FAKE_GH_DELETED_COMMENT: '1' });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, {
      text: {
        key: 'The comment on {issue} no longer exists. Publish again to post a new one.',
        params: { issue: 'acme/demo#103' },
      },
    });
  });

  it('asks to sign in when gh is signed out', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_SIGNED_OUT: '1' });
    const { dependencies, project } = setUpPublishing({ githubPublisher: createGithubPublisher() });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, { text: { key: 'Publishing needs the GitHub CLI, signed in. See Settings → Accounts.', params: {} } });
  });

  it('says that the account cannot write to the repository', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_NO_ACCESS: '1' });
    const { dependencies, project } = setUpPublishing({ githubPublisher: createGithubPublisher() });

    const act = publishFunctionalReview(dependencies, project.id);

    await assert.rejects(act, { text: { key: 'Your GitHub account cannot write to {repo}.', params: { repo: 'acme/demo' } } });
  });
});
