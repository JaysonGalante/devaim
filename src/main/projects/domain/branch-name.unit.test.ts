import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildBranchName, buildWorktreeName } from './branch-name.ts';

const LONG_TITLE = '[Import] The row limit is ignored when importing users from CSV';

describe('buildBranchName', () => {
  itParam(
    'names the ${value.projectType} branch of "${value.issue.title}" ${value.expected}',
    [
      { projectType: 'feature', issue: { number: 4242, title: LONG_TITLE }, expected: 'dev-4242-row-limit-ignored-importing-users' },
      { projectType: 'bug', issue: { number: 4242, title: LONG_TITLE }, expected: 'dev-4242-fix-row-limit-ignored-importing-users' },
      { projectType: 'bug', issue: { number: 1, title: 'Fix the crash' }, expected: 'dev-1-fix-crash' },
      { projectType: 'dri', issue: { number: null, title: 'Améliorer le résumé' }, expected: 'dev-ameliorer-le-resume' },
      { projectType: 'free', issue: { number: 4242, title: LONG_TITLE }, expected: 'dev-4242-row-limit-ignored-importing-users' },
    ] as const,
    ({ projectType, issue, expected }) => {
      const branch = buildBranchName({ baseBranch: 'dev', issue, projectType });

      assert.equal(branch, expected);
    },
  );
});

describe('buildWorktreeName', () => {
  itParam(
    'names the worktree of ${value.branch} ${value.expected}',
    [
      { branch: 'dev-4242-row-limit', expected: '4242-row-limit' },
      { branch: 'feature/new-thing', expected: 'feature-new-thing' },
    ],
    ({ branch, expected }) => {
      const worktreeName = buildWorktreeName(branch, 'dev');

      assert.equal(worktreeName, expected);
    },
  );
});
