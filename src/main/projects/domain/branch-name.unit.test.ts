import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildBranchName, buildWorktreeName } from './branch-name.ts';

const LONG_TITLE = '[Paths] The new users limit is ignored when inviting from CSV';

describe('buildBranchName', () => {
  itParam(
    'names the ${value.projectType} branch of "${value.issue.title}" ${value.expected}',
    [
      { projectType: 'feature', issue: { number: 92900, title: LONG_TITLE }, expected: 'dev-92900-new-users-limit-ignored-inviting' },
      { projectType: 'bug', issue: { number: 92900, title: LONG_TITLE }, expected: 'dev-92900-fix-new-users-limit-ignored-inviting' },
      { projectType: 'bug', issue: { number: 1, title: 'Fix the crash' }, expected: 'dev-1-fix-crash' },
      { projectType: 'dri', issue: { number: null, title: 'Améliorer le résumé' }, expected: 'dev-ameliorer-le-resume' },
      { projectType: 'free', issue: { number: 92900, title: LONG_TITLE }, expected: 'dev-92900-new-users-limit-ignored-inviting' },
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
      { branch: 'dev-92900-new-users-limit', expected: '92900-new-users-limit' },
      { branch: 'feature/new-thing', expected: 'feature-new-thing' },
    ],
    ({ branch, expected }) => {
      const worktreeName = buildWorktreeName(branch, 'dev');

      assert.equal(worktreeName, expected);
    },
  );
});
