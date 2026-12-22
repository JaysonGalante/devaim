import type { Project, ScheduledTask, TaskRunStatus } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

export type RunTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export const RUN_STATUS_TONES: Readonly<Record<TaskRunStatus, RunTone>> = {
  running: 'accent',
  succeeded: 'success',
  failed: 'danger',
  missed: 'warning',
  interrupted: 'warning',
  stopped: 'neutral',
};

export function describeRunStatus(status: TaskRunStatus): Text {
  switch (status) {
    case 'running':
      return text('common.running');
    case 'succeeded':
      return text('scheduling.tasks.succeeded');
    case 'failed':
      return text('scheduling.tasks.failed');
    case 'missed':
      return text('scheduling.tasks.missed');
    case 'interrupted':
      return text('scheduling.tasks.interrupted');
    case 'stopped':
      return text('scheduling.tasks.stopped');
    default:
      throw new UnreachableCaseError(status);
  }
}

// Where a task runs, and with what: its model and effort, and whether it approves the permissions of the tools.
export function describeSetup(task: ScheduledTask, projects: readonly Project[]): Text {
  return joinTexts(
    [
      describeLocation(task, projects),
      ...(task.model ? [describeModel(task.model, task.variant)] : []),
      ...(task.isAutoApproved ? [text('scheduling.tasks.autoApproves')] : []),
    ],
    ' · ',
  );
}

function describeLocation({ projectId }: ScheduledTask, projects: readonly Project[]): Text {
  if (!projectId) return text('scheduling.tasks.runsInRepository');
  const project = projects.find(({ id }) => id === projectId);
  return project ? text('scheduling.tasks.runsInProject', { title: project.issue.title }) : text('scheduling.tasks.runsInDeletedProject');
}

function describeModel(model: string, variant: string | null): Text | string {
  return variant ? joinTexts([model, ' (', text('scheduling.tasks.effort', { variant }), ')'], '') : model;
}

// The task that takes the focus once the one at that index is deleted, from the tasks left: the one that takes its
// place, else the last one. None once the list is empty.
export function chooseTaskAfterDeletion(index: number, tasks: readonly ScheduledTask[]): ScheduledTask | null {
  return tasks[Math.min(index, tasks.length - 1)] ?? null;
}
