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
      { status: 'succeeded', kind: 'scheduled-task', titleKey: 'notifications.taskDone.title' },
      { status: 'missed', kind: 'scheduled-task', titleKey: 'notifications.taskMissed.title' },
      { status: 'failed', kind: 'error', titleKey: 'notifications.taskFailed.title' },
      { status: 'interrupted', kind: 'error', titleKey: 'notifications.taskInterrupted.title' },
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

    assert.deepEqual(
      { kind: draft?.kind, titleKey: draft?.title.key },
      { kind: 'scheduled-task', titleKey: 'notifications.taskStopped.title' },
    );
  });

  it('does not notify a running run', () => {
    const task = generateScheduledTask({ lastRun: { status: 'running' satisfies TaskRunStatus } });

    const draft = buildScheduledRunNotificationDraft(task);

    assert.equal(draft, null);
  });

  it('does not notify a task that never ran', () => {
    const task = generateScheduledTask({ lastRun: null });

    const draft = buildScheduledRunNotificationDraft(task);

    assert.equal(draft, null);
  });

  it('fails on a run status that no case handles, naming it', () => {
    const task = generateScheduledTask({ lastRun: { status: 'paused' as TaskRunStatus } });

    assert.throws(() => buildScheduledRunNotificationDraft(task), { name: 'UnreachableCaseError', message: 'No case handles "paused".' });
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
      { type: 'idle', kind: 'agent-done', titleKey: 'notifications.agentDone.title' },
      { type: 'error', kind: 'error', titleKey: 'notifications.agentError.title' },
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
