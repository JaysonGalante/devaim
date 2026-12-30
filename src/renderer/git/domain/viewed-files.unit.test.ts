import { describe, expect, it } from 'vitest';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { fingerprintDiff, reviewBranchKey, viewedFileKey, viewedScopePrefix } from './viewed-files.ts';

describe('viewed revisions', () => {
  it('distinguishes an edit with the same line counts but ignores the preview for coloring', async () => {
    const seen = generateDiffOfFile('@@ -1 +1 @@\n-before\n+after\n');
    const changed = generateDiffOfFile(seen.hunks.replace('+after', '+again'));
    const withoutColors = { ...seen, wholeFile: null };

    const [original, edit, noColors] = await Promise.all([fingerprintDiff(seen), fingerprintDiff(changed), fingerprintDiff(withoutColors)]);

    expect(edit).not.toBe(original);
    expect(noColors).toBe(original);
  });

  it('shares a mark only with the same file entry in the same scope and branch', () => {
    const branch = { key: '/worktrees/feature', name: 'feature' };
    const withRepository = { ...branch, repositoryId: 'default' };
    const place = reviewBranchKey(branch);
    const file = generateChangedFile({ path: 'src/thing.ts', status: 'D' });
    const uncommitted = { kind: 'uncommitted' } as const;
    const unchanged = { file: { ...file, lines: { added: 2, removed: 1 } }, scope: uncommitted };

    const key = viewedFileKey(place, { file, scope: uncommitted });
    const different = [
      viewedFileKey(place, { file, scope: { kind: 'committed' } }),
      viewedFileKey(place, { file, scope: { kind: 'commit', hash: 'abc' } }),
      viewedFileKey(place, { file, scope: { kind: 'commit', hash: 'def' } }),
      viewedFileKey(place, { file: { ...file, isUntracked: true }, scope: uncommitted }),
      viewedFileKey(place, { file: { ...file, status: '' }, scope: uncommitted }),
      viewedFileKey(place, { file: { ...file, previousPath: 'before.ts' }, scope: uncommitted }),
      viewedFileKey(reviewBranchKey({ ...branch, name: 'other' }), { file, scope: uncommitted }),
    ];

    expect(viewedFileKey(place, unchanged)).toBe(key);
    expect(reviewBranchKey(withRepository)).toBe(place);
    expect(new Set([key, ...different]).size).toBe(different.length + 1);
    expect([key, ...different].filter((value) => value.startsWith(viewedScopePrefix(place, uncommitted)))).toEqual([
      key,
      different[3],
      different[4],
      different[5],
    ]);
  });
});
