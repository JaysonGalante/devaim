import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildRunArgs, buildTaskView, describeStopCause, findDueRun } from './scheduled-task.ts';

describe('findDueRun', () => {
  const mondayNoonTask = generateScheduledTask({
    schedule: { kind: 'weekly', days: [1], time: '12:00' },
    createdAt: new Date(2026, 11, 13).toISOString(),
  });

  itParam(
    'treats a run checked ${value.label} as missed: ${value.isMissed}',
    [
      { label: '5 minutes late', now: new Date(2026, 11, 14, 12, 5), isMissed: false },
      { label: '3 hours late', now: new Date(2026, 11, 14, 15, 0), isMissed: true },
    ],
    ({ now, isMissed }) => {
      const dueRun = findDueRun(mondayNoonTask, now);

      assert.deepEqual(dueRun, { dueRunAt: new Date(2026, 11, 14, 12, 0), isMissed });
    },
  );

  it('never runs a paused task', () => {
    const pausedTask = { ...mondayNoonTask, isEnabled: false };

    const dueRun = findDueRun(pausedTask, new Date(2026, 11, 14, 12, 5));

    assert.equal(dueRun, null);
  });
});

describe('buildTaskView', () => {
  it('shows no next run for a paused task', () => {
    const pausedTask = generateScheduledTask({ isEnabled: false });

    const view = buildTaskView(pausedTask, new Date());

    assert.equal(view.nextRunAt, null);
  });
});

describe('buildRunArgs', () => {
  itParam(
    'passes ${value.label} to opencode run, on a private server',
    [
      { label: 'only the title and the prompt by default', overrides: {}, expectedOptions: [] },
      {
        label: 'the model with its effort, and auto-approval when set',
        overrides: { model: 'anthropic/claude-opus-5-5', variant: 'high', isAutoApproved: true },
        expectedOptions: ['--model', 'anthropic/claude-opus-5-5#high', '--auto'],
      },
    ],
    ({ overrides, expectedOptions }) => {
      const task = generateScheduledTask({ name: 'Monday release', prompt: 'Flip the release flags.', ...overrides });

      const args = buildRunArgs(task);

      assert.deepEqual(args, [
        'run',
        '--title',
        'Scheduled: Monday release',
        ...expectedOptions,
        'Flip the release flags.',
        '--standalone',
      ]);
    },
  );
});

describe('describeStopCause', () => {
  itParam(
    'gives the reason of a run stopped by ${value.cause}',
    [
      { cause: 'quit', key: 'scheduling.log.stoppedByQuit' },
      { cause: 'project-move', key: 'scheduling.log.stoppedByMove' },
      { cause: 'project-deletion', key: 'scheduling.log.stoppedByDeletion' },
      { cause: 'task-deletion', key: 'scheduling.log.stoppedByTaskDeletion' },
    ] as const,
    ({ cause, key }) => {
      const reason = describeStopCause(cause);

      assert.equal(reason.key, key);
    },
  );
});
