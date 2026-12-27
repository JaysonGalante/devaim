import { describe, expect, it } from 'vitest';
import type { OldWorktreeCleanup } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { describeKeptFolders } from './move-notice.ts';

const KEPT_WORDS = 'The old worktree and branch were kept: 1 uncommitted change.';
const render = createTextRenderer('en');
const DELETED: OldWorktreeCleanup = { status: 'deleted', worktreePath: '/worktrees/101', branch: 'dev-101', reason: null };
const EXTRA = (folder: string) => text('errors.projects.worktreeGone', { folder });
const KEPT: OldWorktreeCleanup = { ...DELETED, status: 'kept-unsafe', reason: text('projects.moveProject.keptUncommittedOne') };

describe('describeKeptFolders', () => {
  it.each([
    { result: { cleanup: KEPT }, expected: KEPT_WORDS },
    { result: { cleanup: DELETED, keptExtraReasons: [EXTRA('fix-2')] }, expected: 'The worktree fix-2 no longer exists on disk.' },
    {
      result: { cleanup: KEPT, keptExtraReasons: [EXTRA('fix-2'), EXTRA('fix-3')] },
      expected: `${KEPT_WORDS} The worktree fix-2 no longer exists on disk. The worktree fix-3 no longer exists on disk.`,
    },
  ])('says "$expected"', ({ result, expected }) => {
    const notice = describeKeptFolders(result);

    expect(notice && render(notice)).toBe(expected);
  });

  it.each([{ cleanup: DELETED }, { cleanup: DELETED, keptExtraReasons: [] }])('says nothing when devaim kept nothing', (result) => {
    expect(describeKeptFolders(result)).toBeNull();
  });
});
