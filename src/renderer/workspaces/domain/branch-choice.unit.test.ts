import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateRepository } from '#test-support/generators/settings.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { chooseDestinationId, describeBranchProblem, findRepository, toIssue } from './branch-choice.ts';

const WEB = generateRepository({ id: 'web', baseBranch: 'dev' });
const API = generateRepository({ id: 'api' });
const DOCS = generateRepository({ id: 'docs' });

describe('findRepository', () => {
  it.each([
    { reason: 'the one chosen', repositoryId: 'docs', defaultRepositoryId: 'api', expected: DOCS },
    { reason: 'the default one when the one chosen is gone', repositoryId: 'gone', defaultRepositoryId: 'api', expected: API },
    { reason: 'the first one when the default one is gone too', repositoryId: 'gone', defaultRepositoryId: 'gone', expected: WEB },
  ])('gives $reason', ({ repositoryId, defaultRepositoryId, expected }) => {
    const repository = findRepository(repositoryId, { repositories: [WEB, API, DOCS], defaultRepositoryId });

    expect(repository).toBe(expected);
  });

  it('gives none when there is none', () => {
    expect(findRepository('web', { repositories: [], defaultRepositoryId: '' })).toBeUndefined();
  });
});

describe('chooseDestinationId', () => {
  it.each([
    { reason: 'the first other repository', repositoryId: 'web', repositories: [WEB, API, DOCS], expected: 'api' },
    { reason: 'the first one, when the project is in another', repositoryId: 'docs', repositories: [WEB, API, DOCS], expected: 'web' },
    {
      reason: 'another one than the default, for a project from before the repositories',
      repositoryId: undefined,
      repositories: [WEB, API],
      expected: 'api',
    },
    { reason: 'its own repository when there is no other', repositoryId: 'web', repositories: [WEB], expected: 'web' },
  ])('gives $reason', ({ repositoryId, repositories, expected }) => {
    const destinationId = chooseDestinationId({ repositoryId }, { repositories, defaultRepositoryId: 'web' });

    expect(destinationId).toBe(expected);
  });
});

describe('describeBranchProblem', () => {
  const problem = text('errors.projects.baseBranch', { branch: 'dev' });

  it.each([
    { branch: 'dev', expected: problem },
    { branch: '  dev ', expected: problem },
    { branch: 'dev-101-fix-csv', expected: null },
    { branch: 'main', expected: null },
    { branch: '', expected: null },
  ])('refuses the base branch only: "$branch"', ({ branch, expected }) => {
    expect(describeBranchProblem(branch, WEB)).toEqual(expected);
  });
});

describe('toIssue', () => {
  it('keeps what names the issue, with no text', () => {
    const { source, key, number, title, url } = generateIssue({ labels: ['bug'], body: 'Steps' });

    const issue = toIssue({ source, key, number, title, url });

    expect(issue).toEqual({ source, key, number, title, url, labels: [], body: '', comments: [] });
  });
});
