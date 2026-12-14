import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TaskRunStatus } from '#shared/contract';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildAgentEventNotificationDraft, buildScheduledRunNotificationDraft } from './notification.ts';

describe('buildScheduledRunNotificationDraft', () => {
  itParam(
    'notifies a ${value.status} run as ${value.kind}',
    [
      { status: 'succeeded', kind: 'scheduled-task', titleKey: 'Scheduled task done' },
      { status: 'missed', kind: 'scheduled-task', titleKey: 'Scheduled task missed' },
      { status: 'failed', kind: 'error', titleKey: 'Scheduled task failed' },
      { status: 'interrupted', kind: 'error', titleKey: 'Scheduled task interrupted' },
    ] as const,
    ({ status, kind, titleKey }) => {
      const task = generateScheduledTask({ lastRun: { status } });

      const draft = buildScheduledRunNotificationDraft(task);

      assert.deepEqual({ kind: draft?.kind, titleKey: draft?.title.key }, { kind, titleKey });
    },
  );

  it('notifies a run stopped by the quit as a scheduled task, not as an error', () => {
    const task = generateScheduledTask({ lastRun: { status: 'stopped', stopCause: 'quit' } });

    const draft = buildScheduledRunNotificationDraft(task);

    assert.deepEqual({ kind: draft?.kind, titleKey: draft?.title.key }, { kind: 'scheduled-task', titleKey: 'Scheduled task stopped' });
  });

  it('does not notify a running run', () => {
    const task = generateScheduledTask({ lastRun: { status: 'running' satisfies TaskRunStatus } });

    const draft = buildScheduledRunNotificationDraft(task);

    assert.equal(draft, null);
  });

  it('targets the scheduled tasks, not a project', () => {
    const task = generateScheduledTask({ lastRun: { status: 'succeeded' } });

    const draft = buildScheduledRunNotificationDraft(task);

    assert.deepEqual(draft?.target, { kind: 'scheduled-tasks', taskId: task.id });
  });
});

describe('buildAgentEventNotificationDraft', () => {
  itParam(
    'notifies an agent ${value.type} event as ${value.kind}',
    [
      { type: 'idle', kind: 'agent-done', titleKey: 'Agent finished' },
      { type: 'error', kind: 'error', titleKey: 'Agent stopped on an error' },
    ] as const,
    ({ type, kind, titleKey }) => {
      const project = generateProject();

      const draft = buildAgentEventNotificationDraft(project, {
        type,
        at: '2026-12-13T10:00:00.000Z',
        sessionId: null,
        message: 'Rate limited',
      });

      assert.deepEqual(
        { kind: draft.kind, titleKey: draft.title.key, target: draft.target },
        { kind, titleKey, target: { kind: 'project', projectId: project.id } },
      );
    },
  );
});
