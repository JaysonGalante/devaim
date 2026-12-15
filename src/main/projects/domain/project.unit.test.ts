import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ProjectDraft } from '#shared/contract';
import { generateIssue } from '#test-support/generators/issue.ts';
import { itParam } from '#test-support/it-param.ts';
import { assertProjectChanges, buildProject } from './project.ts';

describe('buildProject', () => {
  it('keeps a summary of the issue and the auto mode it is given', () => {
    const issue = generateIssue({ labels: ['bug'], body: 'Steps to reproduce.' });
    const draft: ProjectDraft = { issue, type: 'bug', branch: 'dev-fix', model: null, variant: null };

    const project = buildProject(draft, {
      id: 'p1',
      repositoryId: 'default',
      worktreePath: '/w/fix',
      confluencePageId: null,
      hasSetup: false,
      isAutoMode: true,
      createdAt: '2026-12-13T10:00:00.000Z',
    });

    assert.deepEqual(project.issue, { source: issue.source, key: issue.key, number: issue.number, title: issue.title, url: issue.url });
    assert.equal(project.isAutoMode, true);
  });

  itParam(
    'starts ${value.expected} when the setup command is set: ${value.hasSetup}',
    [
      { hasSetup: true, expected: 'setting-up' },
      { hasSetup: false, expected: 'ready' },
    ],
    ({ hasSetup, expected }) => {
      const draft: ProjectDraft = { issue: generateIssue(), type: 'feature', branch: 'dev-feature', model: null, variant: null };

      const project = buildProject(draft, {
        id: 'p1',
        repositoryId: 'default',
        worktreePath: '/w/feature',
        confluencePageId: null,
        hasSetup,
        isAutoMode: false,
        createdAt: '',
      });

      assert.equal(project.status, expected);
    },
  );
});

describe('buildProject', () => {
  itParam(
    'places the project ${value.label}',
    [
      { label: 'in the chosen folder', folderId: 'folder-1', expected: 'folder-1' },
      { label: 'at the top level without a folder', folderId: undefined, expected: null },
    ],
    ({ folderId, expected }) => {
      const draft: ProjectDraft = { issue: generateIssue(), type: 'feature', branch: 'dev-feature', model: null, variant: null, folderId };

      const project = buildProject(draft, {
        id: 'p1',
        repositoryId: 'default',
        worktreePath: '/w/feature',
        confluencePageId: null,
        hasSetup: false,
        isAutoMode: false,
        createdAt: '',
      });

      assert.equal(project.folderId, expected);
    },
  );
});

describe('assertProjectChanges', () => {
  it('lets the user change the model, the auto mode and the folder, and mark the project as ready', () => {
    const act = () => assertProjectChanges({ model: null, isAutoMode: true, status: 'ready', folderId: 'folder-1' });

    assert.doesNotThrow(act);
  });

  itParam(
    'refuses the change ${value.changes}',
    [
      { changes: { status: 'setting-up' }, error: /only mark a project as ready/ },
      { changes: { branch: 'other' }, error: /cannot change branch/ },
    ],
    ({ changes, error }) => {
      const act = () => assertProjectChanges(changes as never);

      assert.throws(act, error);
    },
  );
});
