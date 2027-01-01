import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { createGitPromptFiles } from '#main/integrations/git-prompt-files.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import type { PromptOperation } from '../domain/prompt-tools.ts';
import { type PromptReads, type TurnReads, readPromptInformation } from './prompt-reads.ts';

itParam('reports incomplete ${value} results only when more files match', ['list', 'search'] as const, async (operation) => {
  const { directory, read } = setUpReads();
  const paths = Array.from({ length: 80 }, (_, i) => `report-${String(i).padStart(2, '0')}.ts`);
  for (const file of paths) fs.writeFileSync(path.join(directory, file), 'report');
  const complete = await read(operation, 'report');

  fs.writeFileSync(path.join(directory, 'report-80.ts'), 'report');
  const partial = await read(operation, 'report');

  assert.equal(complete, paths.join('\n'));
  assert.match(partial, /^Results truncated/);
  assert.deepEqual(partial.split('\n').slice(1), paths);
});

it('ends long file lists on a complete path', async () => {
  const { read, dependencies } = setUpReads();
  const paths = Array.from({ length: 80 }, (_, i) => `${'reports/'.repeat(60)}${i}.ts`);
  dependencies.files.list = async () => paths;

  const result = await read('list');

  const [notice, ...shown] = result.split('\n');
  assert.match(notice!, /truncated/);
  assert.ok(result.length <= 32_000 && shown.length > 0);
  assert.deepEqual(shown, paths.slice(0, shown.length));
});

it('omits unstaged deletions before limiting the worktree list but keeps them in the pinned snapshot', async () => {
  const { directory, read, turn } = setUpReads();
  const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
  fs.unlinkSync(path.join(directory, 'src/invite.ts'));
  for (let i = 0; i < 80; i++) fs.writeFileSync(path.join(directory, `src/invite-${i}.ts`), 'invite');

  const current = await read('list', 'invite');
  turn.context.files = { kind: 'commit', directory, commit };
  const pinned = await read('list', 'invite');

  assert.equal(current.split('\n').length, 80);
  assert.doesNotMatch(current, /truncated|src\/invite\.ts/);
  assert.equal(pinned, 'src/invite.ts');
});

it('distinguishes a complete ticket from one with an omitted correction in a comment', async () => {
  const { read, issue } = setUpReads();
  issue.body = 'a'.repeat(32_000 - issue.title.length - 2);
  const complete = await read('ticket', issue.url);

  issue.comments.push({ author: 'Sam', body: 'Correction: include archived items.', createdAt: '2026-12-27T10:00:00Z' });
  const partial = await read('ticket', issue.url);

  assert.equal(complete, `${issue.title}\n\n${issue.body}`);
  assert.match(partial, /^Result truncated/);
  assert.ok(partial.length <= 32_000);
});

it('marks long local ticket copies and Confluence pages as incomplete', async () => {
  const { directory, read, page } = setUpReads();
  const content = `Reports\n${'😀'.repeat(20_000)}`;
  page.storageBody = content;
  fs.mkdirSync(path.join(directory, '.devaim'));
  fs.writeFileSync(path.join(directory, '.devaim', 'issue.md'), content);

  const ticket = await read('ticket');
  const confluence = await read('confluence');

  for (const result of [ticket, confluence]) {
    assert.match(result, /^Result truncated/);
    assert.ok(result.includes('Reports') && result.length <= 32_000 && result.isWellFormed());
  }
});

it('reports when Git history extends beyond the thirty commits shown', async () => {
  const { directory, read } = setUpReads();
  for (let i = 1; i <= 29; i++) runGit(directory, 'commit', '--allow-empty', '-qm', `Change ${i}`);
  const complete = await read('history');

  runGit(directory, 'commit', '--allow-empty', '-qm', 'Newest change');
  const partial = await read('history');

  assert.equal(complete.split('\n').length, 30);
  assert.doesNotMatch(complete, /truncated/);
  assert.match(partial, /^Results truncated[^\n]*\n[^\n]*Newest change/);
  assert.deepEqual(partial.split('\n').slice(2), complete.split('\n').slice(0, 29));
});

function setUpReads() {
  const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
  const issue = generateIssue();
  const page = { id: '18', url: 'https://example.test/18', title: 'The report', version: 1, storageBody: '' };
  const project = generateProject({ worktreePath: directory, issue, confluencePageId: page.id });
  const dependencies: PromptReads = {
    files: createGitPromptFiles(),
    github: { fetchIssue: async () => issue },
    trello: { fetchCard: async () => assert.fail('Unexpected card read') },
    confluence: () => ({ fetchPage: async () => page }),
  };
  const turn: TurnReads = {
    context: { files: { kind: 'worktree', directory }, project, label: project.branch },
    pages: new Map(),
    linkedTickets: [],
  };
  return { directory, issue, page, turn, dependencies, read };

  function read(operation: PromptOperation, value = '') {
    return readPromptInformation(dependencies, turn, operation, value, () => assert.fail('Unexpected citation'));
  }
}
