import assert from 'node:assert/strict';
import { describe } from 'node:test';
import type { UpdateCheck } from '#shared/contract';
import { generateRelease } from '#test-support/generators/release.ts';
import { itParam } from '#test-support/it-param.ts';
import { isUpdateCheckDue } from './update-schedule.ts';

const NOW = new Date('2026-12-14T09:00:00.000Z');

describe('isUpdateCheckDue', () => {
  itParam(
    'is due ${value.label}',
    [
      { label: 'when devaim never checked', lastCheck: null },
      {
        label: 'once the last answer is 24 hours old',
        lastCheck: { status: 'up-to-date', checkedAt: '2026-12-13T09:00:00.000Z' },
      },
      {
        label: 'an hour after a check that failed',
        lastCheck: { status: 'failed', errorMessage: 'offline', checkedAt: '2026-12-14T08:00:00.000Z' },
      },
      {
        label: 'an hour after a check that needed the GitHub CLI',
        lastCheck: { status: 'needs-github-cli', checkedAt: '2026-12-14T08:00:00.000Z' },
      },
    ] satisfies Array<{ label: string; lastCheck: UpdateCheck | null }>,
    ({ lastCheck }) => {
      const isDue = isUpdateCheckDue(lastCheck, NOW);

      assert.equal(isDue, true);
    },
  );

  itParam(
    'is not due ${value.label}',
    [
      {
        label: 'when devaim was up to date less than 24 hours ago',
        lastCheck: { status: 'up-to-date', checkedAt: '2026-12-13T09:00:01.000Z' },
      },
      {
        label: 'when a release was found less than 24 hours ago',
        lastCheck: { status: 'available', release: generateRelease(), installer: null, checkedAt: '2026-12-14T08:00:00.000Z' },
      },
    ] satisfies Array<{ label: string; lastCheck: UpdateCheck }>,
    ({ lastCheck }) => {
      const isDue = isUpdateCheckDue(lastCheck, NOW);

      assert.equal(isDue, false);
    },
  );
});
