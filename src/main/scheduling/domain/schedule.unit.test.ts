import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { computeLatestDueRunAt, computeNextRunAt } from './schedule.ts';

const MONDAY_NOON = { kind: 'weekly' as const, days: [1], time: '12:00' };

describe('computeNextRunAt', () => {
  itParam(
    'runs a Monday-noon task ${value.label}',
    [
      { label: 'on the coming Monday when checked on Sunday', now: new Date(2026, 11, 13, 19, 0), expected: new Date(2026, 11, 14, 12, 0) },
      { label: 'the week after once Monday noon passed', now: new Date(2026, 11, 14, 12, 30), expected: new Date(2026, 11, 21, 12, 0) },
    ],
    ({ now, expected }) => {
      const nextRunAt = computeNextRunAt(MONDAY_NOON, now);

      assert.deepEqual(nextRunAt, expected);
    },
  );

  itParam(
    'runs a one-off task ${value.label}',
    [
      { label: 'at its date', now: new Date(2026, 11, 14), expected: new Date(2026, 11, 15, 9, 30) },
      { label: 'never once its date passed', now: new Date(2026, 11, 16), expected: null },
    ],
    ({ now, expected }) => {
      const nextRunAt = computeNextRunAt({ kind: 'once', at: '2026-12-15T09:30' }, now);

      assert.deepEqual(nextRunAt, expected);
    },
  );
});

describe('computeLatestDueRunAt', () => {
  itParam(
    'returns ${value.label}',
    [
      {
        label: 'only the latest slot missed since the last run',
        after: new Date(2026, 10, 30, 13),
        now: new Date(2026, 11, 15, 8),
        expected: new Date(2026, 11, 14, 12, 0),
      },
      {
        label: 'nothing when no slot passed since the last run',
        after: new Date(2026, 11, 14, 12),
        now: new Date(2026, 11, 20),
        expected: null,
      },
    ],
    ({ after, now, expected }) => {
      const latestDueRunAt = computeLatestDueRunAt(MONDAY_NOON, { after, now });

      assert.deepEqual(latestDueRunAt, expected);
    },
  );
});
